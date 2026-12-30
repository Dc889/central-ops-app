package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class FlowService {
    private static final Set<String> SORT = Set.of("flow_id", "flow_name", "updated_at");
    private final JdbcTemplate jdbc;
    private final P3Json json;
    private final SeqSupport seq;

    public FlowService(JdbcTemplate jdbc, P3Json json, SeqSupport seq) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
    }

    public Map<String, Object> list(
            Integer page, Integer pageSize, String keyword, String status, String flowType, String entryType, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "flow_id", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND lower(flow_name) LIKE ? ");
            args.add("%" + keyword.trim().toLowerCase() + "%");
        }
        if (status != null && !status.isBlank()) {
            where.append(" AND status = ? ");
            args.add(status);
        }
        if (flowType != null && !flowType.isBlank()) {
            where.append(" AND flow_type = ? ");
            args.add(flowType);
        }
        if (entryType != null && !entryType.isBlank()) {
            where.append(" AND entry_type = ? ");
            args.add(entryType);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.flow_def" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.flow_def" + where + " ORDER BY " + ss.field() + " " + ss.dir() + ", flow_id LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String id) {
        return out(require(id));
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        String name = P3Values.text(body.get("flow_name"));
        if (name == null || name.length() < 2 || name.length() > 50) {
            P3Values.invalid("flow_name", "流程名称须为 2–50 字");
        }
        String flowType = P3Values.text(body.get("flow_type"));
        if (!Set.of("ENTRY", "INCIDENT", "REQUEST").contains(flowType)) {
            P3Values.invalid("flow_type", "流程类型须为 ENTRY、INCIDENT 或 REQUEST");
        }
        String entryType = null;
        if ("ENTRY".equals(flowType)) {
            entryType = P3Values.text(body.get("entry_type"));
            if (!Set.of("RESIDENT", "TEMP", "URGENT").contains(entryType)) {
                P3Values.invalid("entry_type", "入场流程须选择入场类型");
            }
        }
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.flow_def WHERE flow_name = ? AND deleted = false", Integer.class, name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        List<Map<String, Object>> stages;
        if (body.get("stages") instanceof List<?> list && !list.isEmpty()) {
            stages = P3Values.copyMaps(list);
        } else {
            stages = P3Values.copyMaps("ENTRY".equals(flowType) ? P3Values.ENTRY_STAGES : P3Values.REQUEST_STAGES);
        }
        List<Map<String, Object>> materials;
        if (body.get("materials") instanceof List<?> list) {
            materials = P3Values.copyMaps(list);
        } else {
            materials = "ENTRY".equals(flowType) ? P3Values.copyMaps(P3Values.ENTRY_MATERIALS) : List.of();
        }
        String id = seq.nextId("FL", "flow", 6);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.flow_def (
                    flow_id, flow_name, flow_type, entry_type, current_flow_version, is_builtin, status,
                    draft_version, stages_json, materials_json, reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,0,false,'DRAFT',1,?::jsonb,?::jsonb,?,?,?,?,?)
                """,
                id, name, flowType, entryType, json.write(stages), json.write(materials),
                user.resetEpoch(), user.userId(), user.userId(), now, now);
        return get(id);
    }

    @Transactional
    public Map<String, Object> updateDraft(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> f = require(id);
        Object name = f.get("flow_name");
        if (body.get("flow_name") != null) {
            String n = P3Values.text(body.get("flow_name"));
            if (n == null || n.length() < 2 || n.length() > 50) {
                P3Values.invalid("flow_name", "流程名称须为 2–50 字");
            }
            Integer dup = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.flow_def WHERE flow_name = ? AND flow_id <> ? AND deleted = false",
                    Integer.class, n, id);
            if (dup != null && dup > 0) {
                throw new ApiException(ErrorCode.DUPLICATE_NAME);
            }
            name = n;
        }
        Object stages = body.get("stages") instanceof List<?> list ? list : json.mapList(f.get("stages_json"));
        Object materials = body.get("materials") instanceof List<?> list ? list : json.mapList(f.get("materials_json"));
        Integer draft = f.get("draft_version") == null
                ? ((Number) f.get("current_flow_version")).intValue() + 1
                : ((Number) f.get("draft_version")).intValue();
        jdbc.update(
                """
                UPDATE ops.flow_def
                SET flow_name = ?, draft_version = ?, stages_json = ?::jsonb, materials_json = ?::jsonb,
                    updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE flow_id = ? AND deleted = false
                """,
                name, draft, json.write(stages), json.write(materials), user.userId(), DateTimes.now(), id);
        return get(id);
    }

    @Transactional
    public Map<String, Object> copy(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> f = require(id);
        String name = P3Values.text(body.get("flow_name"));
        if (name == null || name.isBlank()) {
            name = f.get("flow_name") + " 副本";
        }
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.flow_def WHERE flow_name = ? AND deleted = false", Integer.class, name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        String nid = seq.nextId("FL", "flow", 6);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.flow_def (
                    flow_id, flow_name, flow_type, entry_type, current_flow_version, is_builtin, status,
                    draft_version, stages_json, materials_json, reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,0,false,'DRAFT',1,?,?,?,?,?,?,?)
                """,
                nid, name, f.get("flow_type"), f.get("entry_type"), f.get("stages_json"), f.get("materials_json"),
                user.resetEpoch(), user.userId(), user.userId(), now, now);
        return get(nid);
    }

    public Map<String, Object> validate(String id) {
        Map<String, Object> f = require(id);
        List<Map<String, Object>> stages = json.mapList(f.get("stages_json"));
        List<Map<String, Object>> errors = new ArrayList<>();
        if ("ENTRY".equals(f.get("flow_type"))) {
            String kinds = stages.stream()
                    .filter(s -> !"EXTRA".equals(s.get("stage_kind")))
                    .map(s -> String.valueOf(s.get("stage_kind")))
                    .reduce((a, b) -> a + "," + b)
                    .orElse("");
            if (!"BG_CHECK,INTERVIEW,TRAINING,ENTRY_CHECK".equals(kinds)) {
                errors.add(Map.of("stage", "流程阶段", "msg", "入场流程须依次包含背景核查、面试、安全培训、入场四个阶段"));
            }
            stages.stream()
                    .filter(s -> "TRAINING".equals(s.get("stage_kind")))
                    .findFirst()
                    .ifPresent(training -> {
                        if (training.get("handler_ref") == null || String.valueOf(training.get("handler_ref")).isBlank()) {
                            errors.add(Map.of("stage", "安全培训", "msg", "安全培训须指定培训负责人"));
                        }
                    });
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("pass", errors.isEmpty());
        out.put("errors", errors);
        return out;
    }

    @Transactional
    public Map<String, Object> publish(String id, Map<String, Object> body, UserPrincipal user) {
        return transition(id, body, user, "publish");
    }

    @Transactional
    public Map<String, Object> republish(String id, Map<String, Object> body, UserPrincipal user) {
        return transition(id, body, user, "republish");
    }

    @Transactional
    public Map<String, Object> disable(String id, Map<String, Object> body, UserPrincipal user) {
        return transition(id, body, user, "disable");
    }

    public Map<String, Object> disableImpact(String id) {
        require(id);
        List<Map<String, Object>> catalogs = jdbc.queryForList(
                "SELECT catalog_id, name FROM ops.svc_catalog WHERE flow_id = ? AND deleted = false", id);
        return Map.of("inflight_count", inflightCount(id), "catalogs", catalogs);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        Map<String, Object> f = require(id);
        if (Boolean.TRUE.equals(f.get("is_builtin"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "预置流程不能删除");
        }
        if ("PUBLISHED".equals(f.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "已发布流程须先停用再删除");
        }
        if (inflightCount(id) > 0) {
            throw new ApiException(ErrorCode.IN_USE);
        }
        jdbc.update(
                "UPDATE ops.flow_def SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE flow_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    private Map<String, Object> transition(String id, Map<String, Object> body, UserPrincipal user, String act) {
        Map<String, Object> f = require(id);
        if (!P3Values.isInt(body.get("row_version"))) {
            P3Values.invalid("row_version", "须携带并发版本");
        }
        if (P3Values.asInt(body.get("row_version")) != ((Number) f.get("row_version")).intValue()) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        String status = (String) f.get("status");
        int version = ((Number) f.get("current_flow_version")).intValue();
        Integer draft = f.get("draft_version") == null ? null : ((Number) f.get("draft_version")).intValue();
        if ("disable".equals(act)) {
            if (!"PUBLISHED".equals(status)) {
                throw new ApiException(ErrorCode.STATE_CONFLICT, "仅已发布流程可停用");
            }
            status = "DISABLED";
        } else if ("publish".equals(act)) {
            if (!"DRAFT".equals(status) && draft == null) {
                throw new ApiException(ErrorCode.STATE_CONFLICT, "没有待发布的草稿");
            }
            status = "PUBLISHED";
            version = draft != null ? draft : Math.max(1, version);
            draft = null;
        } else {
            if (!"DISABLED".equals(status)) {
                throw new ApiException(ErrorCode.STATE_CONFLICT, "仅已停用流程可重新发布");
            }
            status = "PUBLISHED";
            version = draft != null ? draft : Math.max(1, version);
            draft = null;
        }
        int rv = ((Number) f.get("row_version")).intValue();
        int updated = jdbc.update(
                """
                UPDATE ops.flow_def
                SET status = ?, current_flow_version = ?, draft_version = ?, updated_by = ?, updated_at = ?,
                    row_version = row_version + 1
                WHERE flow_id = ? AND row_version = ? AND deleted = false
                """,
                status, version, draft, user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return Map.of("id", id, "status", status, "row_version", rv + 1);
    }

    int inflightCount(String flowId) {
        Integer n = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.ticket
                WHERE flow_id = ? AND deleted = false
                  AND status NOT IN ('CLOSED', 'WITHDRAWN', 'TERMINATED')
                """,
                Integer.class, flowId);
        return n == null ? 0 : n;
    }

    Map<String, Object> require(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.flow_def WHERE flow_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> out(Map<String, Object> row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("flow_id", row.get("flow_id"));
        m.put("flow_name", row.get("flow_name"));
        m.put("flow_type", row.get("flow_type"));
        m.put("entry_type", row.get("entry_type"));
        m.put("current_flow_version", row.get("current_flow_version"));
        m.put("is_builtin", row.get("is_builtin"));
        m.put("status", row.get("status"));
        m.put("row_version", row.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(row.get("updated_at")));
        m.put("draft_version", row.get("draft_version"));
        m.put("stages", json.mapList(row.get("stages_json")));
        m.put("materials", json.mapList(row.get("materials_json")));
        m.put("inflight_count", inflightCount((String) row.get("flow_id")));
        return m;
    }
}
