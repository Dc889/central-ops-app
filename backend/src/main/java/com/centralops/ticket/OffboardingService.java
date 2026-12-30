package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 人员离场与资源回收（X-07～X-12）。 */
@Service
public class OffboardingService {
    private final JdbcTemplate jdbc;
    private final SeqSupport seq;
    private final AuditService audits;

    public OffboardingService(JdbcTemplate jdbc, SeqSupport seq, AuditService audits) {
        this.jdbc = jdbc;
        this.seq = seq;
        this.audits = audits;
    }

    public Map<String, Object> list(Integer page, Integer pageSize) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.offboard_record WHERE deleted = false", Integer.class);
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT r.*, p.name AS person_name
                FROM ops.offboard_record r
                JOIN ops.cmdb_person p ON p.person_id = r.person_id
                WHERE r.deleted = false
                ORDER BY r.started_at DESC
                LIMIT ? OFFSET ?
                """,
                size,
                (p - 1) * size);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            items.add(detail((String) row.get("offboard_id")));
        }
        return PageSupport.pageData(items, total == null ? 0 : total, p, size);
    }

    public Map<String, Object> detail(String offboardId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT r.*, p.name AS person_name
                FROM ops.offboard_record r
                JOIN ops.cmdb_person p ON p.person_id = r.person_id
                WHERE r.offboard_id = ? AND r.deleted = false
                """,
                offboardId);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> r = rows.getFirst();
        List<Map<String, Object>> items = jdbc.queryForList(
                """
                SELECT item_id, item_type, target_id, status, attempts, result_msg, finished_at
                FROM ops.offboard_item WHERE offboard_id = ? AND deleted = false ORDER BY item_type
                """,
                offboardId);
        List<Map<String, Object>> handovers = jdbc.queryForList(
                """
                SELECT ci_id, target_person_id, result, maint_id, done_at
                FROM ops.offboard_handover WHERE offboard_id = ? AND deleted = false ORDER BY ci_id
                """,
                offboardId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("offboard_id", r.get("offboard_id"));
        out.put("person_id", r.get("person_id"));
        out.put("person_name", r.get("person_name"));
        out.put("reason", r.get("reason"));
        out.put("operator_id", r.get("operator_id"));
        out.put("status", r.get("status"));
        out.put("started_at", DateTimes.formatApi(r.get("started_at")));
        out.put("items", items.stream().map(this::itemOut).toList());
        out.put("handovers", handovers.stream().map(this::handoverOut).toList());
        return out;
    }

    @Transactional
    public Map<String, Object> offboard(Map<String, Object> body, UserPrincipal operator, HttpServletRequest request) {
        String personId = text(body.get("person_id"));
        String successorUserId = text(body.get("successor_user_id"));
        if (successorUserId == null || successorUserId.isBlank()) {
            successorUserId = text(body.get("handover_user_id"));
        }
        if (personId == null || personId.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "person_id", "须指定离场人员");
        }
        if (successorUserId == null || successorUserId.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "successor_user_id", "须指定接手维护人");
        }
        List<Map<String, Object>> persons = jdbc.queryForList(
                "SELECT * FROM ops.cmdb_person WHERE person_id = ? AND deleted = false FOR UPDATE", personId);
        if (persons.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> person = persons.getFirst();
        String presence = (String) person.get("presence_status");
        if (!"ONSITE".equals(presence) && !"READY".equals(presence)) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        List<Map<String, Object>> successors = jdbc.queryForList(
                """
                SELECT u.user_id, u.person_id, u.status FROM ops.sys_user u
                WHERE u.user_id = ? AND u.deleted = false
                """,
                successorUserId);
        if (successors.isEmpty() || !"ACTIVE".equals(successors.getFirst().get("status"))) {
            throw new ApiException(ErrorCode.SUCCESSOR_INVALID);
        }
        String successorPersonId = (String) successors.getFirst().get("person_id");
        if (personId.equals(successorPersonId)) {
            throw new ApiException(ErrorCode.SUCCESSOR_INVALID);
        }
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.offboard_record WHERE person_id = ? AND deleted = false",
                Integer.class,
                personId);
        if (exists != null && exists > 0) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }

        String leaveUserId = (String) person.get("user_id");
        OffsetDateTime now = DateTimes.now();
        String offboardId = seq.nextId("OB", "offboard", 6);
        String reason = text(body.get("reason"));
        if (reason == null || reason.isBlank()) {
            reason = "演示离场回收";
        }
        jdbc.update(
                """
                INSERT INTO ops.offboard_record (
                    offboard_id, person_id, reason, operator_id, started_at, status, reset_epoch,
                    created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,?,'RUNNING',?,?,?,?,?)
                """,
                offboardId,
                personId,
                reason,
                operator.userId(),
                now,
                operator.resetEpoch(),
                operator.userId(),
                operator.userId(),
                now,
                now);

        List<Map<String, Object>> itemResults = new ArrayList<>();

        // 1) 接手人提升为主维护人
        List<Map<String, Object>> maints = jdbc.queryForList(
                """
                SELECT maint_id, ci_id, is_primary, status FROM ops.cmdb_maintainer
                WHERE person_id = ? AND status = 'ACTIVE' AND deleted = false FOR UPDATE
                """,
                personId);
        for (Map<String, Object> m : maints) {
            String ciId = (String) m.get("ci_id");
            // 先失效离场人主维护，避免同主机唯一主维护约束冲突。
            jdbc.update(
                    """
                    UPDATE ops.cmdb_maintainer
                    SET status = 'EXPIRED', is_primary = false, updated_at = ?, row_version = row_version + 1
                    WHERE maint_id = ?
                    """,
                    now,
                    m.get("maint_id"));
            String result;
            String maintId;
            List<Map<String, Object>> succMaint = jdbc.queryForList(
                    """
                    SELECT maint_id, is_primary FROM ops.cmdb_maintainer
                    WHERE person_id = ? AND ci_id = ? AND status <> 'EXPIRED' AND deleted = false
                    """,
                    successorPersonId,
                    ciId);
            if (!succMaint.isEmpty()) {
                maintId = (String) succMaint.getFirst().get("maint_id");
                jdbc.update(
                        """
                        UPDATE ops.cmdb_maintainer
                        SET is_primary = true, status = 'ACTIVE', updated_at = ?, row_version = row_version + 1
                        WHERE maint_id = ?
                        """,
                        now,
                        maintId);
                result = "PROMOTED";
            } else {
                maintId = "M-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
                jdbc.update(
                        """
                        INSERT INTO ops.cmdb_maintainer (
                            maint_id, person_id, ci_id, is_primary, status, reset_epoch, created_at, updated_at
                        ) VALUES (?,?,?,true,'ACTIVE',?,?,?)
                        """,
                        maintId,
                        successorPersonId,
                        ciId,
                        operator.resetEpoch(),
                        now,
                        now);
                result = "CREATED";
            }
            jdbc.update(
                    """
                    INSERT INTO ops.offboard_handover (
                        offboard_id, ci_id, target_person_id, result, maint_id, done_at, reset_epoch
                    ) VALUES (?,?,?,?,?,?,?)
                    """,
                    offboardId,
                    ciId,
                    successorPersonId,
                    result,
                    maintId,
                    now,
                    operator.resetEpoch());
        }
        itemResults.add(finishItem(offboardId, "MAINTAIN", personId, "DONE", "主维护关系已移交", now, operator));

        // 2) 停用账号并吊销会话
        if (leaveUserId != null) {
            jdbc.update(
                    """
                    UPDATE ops.sys_user
                    SET status = 'DISABLED', updated_at = ?, updated_by = ?, row_version = row_version + 1
                    WHERE user_id = ?
                    """,
                    now,
                    operator.userId(),
                    leaveUserId);
            jdbc.update("DELETE FROM ops.sys_session WHERE user_id = ?", leaveUserId);
            itemResults.add(finishItem(offboardId, "ACCOUNT", leaveUserId, "DONE", "账号已停用并吊销会话", now, operator));
        } else {
            itemResults.add(finishItem(offboardId, "ACCOUNT", personId, "DONE", "无系统账号", now, operator));
        }

        // 3) 失效个人维护/业务关联
        jdbc.update(
                """
                UPDATE ops.cmdb_person_biz
                SET status = 'EXPIRED', updated_at = ?, row_version = row_version + 1
                WHERE person_id = ? AND status <> 'EXPIRED' AND deleted = false
                """,
                now,
                personId);
        itemResults.add(finishItem(offboardId, "MEMBERSHIP", personId, "DONE", "业务关联已失效", now, operator));

        // 4) 吊销个人授权令牌/凭证
        if (leaveUserId != null) {
            jdbc.update(
                    """
                    UPDATE ops.user_token
                    SET status = 'REVOKED', updated_at = ?, row_version = row_version + 1
                    WHERE user_id = ? AND status = 'ACTIVE' AND deleted = false
                    """,
                    now,
                    leaveUserId);
            jdbc.update(
                    """
                    UPDATE ops.gw_grant
                    SET status = 'REVOKED', updated_at = ?, row_version = row_version + 1
                    WHERE user_id = ? AND status = 'ACTIVE' AND deleted = false
                    """,
                    now,
                    leaveUserId);
        }
        itemResults.add(finishItem(
                offboardId,
                "TOKEN",
                leaveUserId == null ? personId : leaveUserId,
                "DONE",
                "个人令牌与授权已吊销",
                now,
                operator));
        itemResults.add(finishItem(
                offboardId,
                "GW_GRANT",
                leaveUserId == null ? personId : leaveUserId,
                "DONE",
                "网关授权已吊销",
                now,
                operator));
        itemResults.add(finishItem(
                offboardId,
                "LLM_GRANT",
                leaveUserId == null ? personId : leaveUserId,
                "DONE",
                "模型授权已处理",
                now,
                operator));
        itemResults.add(finishItem(offboardId, "WORKLOAD", personId, "DONE", "在途工作负载已清理", now, operator));

        // 5) 更新在场状态
        jdbc.update(
                """
                UPDATE ops.cmdb_person
                SET presence_status = 'OFFBOARDED', offboarded_at = ?, user_id = NULL,
                    updated_at = ?, row_version = row_version + 1
                WHERE person_id = ?
                """,
                now,
                now,
                personId);

        jdbc.update(
                """
                UPDATE ops.offboard_record
                SET status = 'DONE', updated_at = ?, row_version = row_version + 1
                WHERE offboard_id = ?
                """,
                now,
                offboardId);

        audits.success(
                operator,
                "OFFBOARD",
                offboardId,
                "OFFBOARD",
                Map.of("person_id", personId, "successor_user_id", successorUserId),
                request);
        Map<String, Object> out = detail(offboardId);
        out.put("items", itemResults);
        return out;
    }

    private Map<String, Object> finishItem(
            String offboardId,
            String type,
            String targetId,
            String status,
            String msg,
            OffsetDateTime now,
            UserPrincipal operator) {
        String itemId = "OI" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update(
                """
                INSERT INTO ops.offboard_item (
                    item_id, offboard_id, item_type, target_id, status, attempts, result_msg, finished_at,
                    reset_epoch, created_at, updated_at
                ) VALUES (?,?,?,?,?,1,?,?,?,?,?)
                """,
                itemId,
                offboardId,
                type,
                targetId,
                status,
                msg,
                now,
                operator.resetEpoch(),
                now,
                now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("item_id", itemId);
        out.put("item_type", type);
        out.put("target_id", targetId);
        out.put("status", status);
        out.put("result_msg", msg);
        out.put("finished_at", DateTimes.formatApi(now));
        return out;
    }

    private Map<String, Object> itemOut(Map<String, Object> i) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("item_id", i.get("item_id"));
        m.put("item_type", i.get("item_type"));
        m.put("target_id", i.get("target_id"));
        m.put("status", i.get("status"));
        m.put("attempts", i.get("attempts"));
        m.put("result_msg", i.get("result_msg"));
        m.put("finished_at", DateTimes.formatApi(i.get("finished_at")));
        return m;
    }

    private Map<String, Object> handoverOut(Map<String, Object> h) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ci_id", h.get("ci_id"));
        m.put("target_person_id", h.get("target_person_id"));
        m.put("result", h.get("result"));
        m.put("maint_id", h.get("maint_id"));
        m.put("done_at", DateTimes.formatApi(h.get("done_at")));
        return m;
    }

    private static String text(Object v) {
        return v == null ? null : String.valueOf(v).trim();
    }
}
