package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class GroupService {
    private static final Set<String> SORTS = Set.of("updated_at", "group_name", "group_id");

    private final JdbcTemplate jdbc;
    private final AuditService audits;
    private final SessionService sessions;

    public GroupService(JdbcTemplate jdbc, AuditService audits, SessionService sessions) {
        this.jdbc = jdbc;
        this.audits = audits;
        this.sessions = sessions;
    }

    public Map<String, Object> list(
            Integer page, Integer pageSize, String keyword, String sort, boolean adminView) {
        int pageNo = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec sortSpec = PageSupport.parseSort(sort, SORTS, "updated_at", "desc");
        String orderExpr = switch (sortSpec.field()) {
            case "group_name" -> "g.group_name";
            case "group_id" -> "g.group_id";
            default -> "g.updated_at";
        };

        StringBuilder where = new StringBuilder(" WHERE g.deleted = false ");
        List<Object> args = new ArrayList<>();
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        if (!kw.isEmpty()) {
            where.append(" AND lower(g.group_name) LIKE ? ");
            args.add("%" + kw + "%");
        }

        Integer total = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.sys_group g" + where, Integer.class, args.toArray());
        int safeTotal = total == null ? 0 : total;
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((pageNo - 1) * size);
        List<Map<String, Object>> items = jdbc.query(
                """
                SELECT g.group_id, g.group_name, g.row_version, g.updated_at,
                       (SELECT COUNT(*) FROM ops.sys_group_member m
                        WHERE m.group_id = g.group_id AND m.deleted = false) AS member_count
                FROM ops.sys_group g
                """
                        + where
                        + " ORDER BY "
                        + orderExpr
                        + " "
                        + sortSpec.dir()
                        + " LIMIT ? OFFSET ?",
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("group_id", rs.getString("group_id"));
                    row.put("group_name", rs.getString("group_name"));
                    if (adminView) {
                        row.put("member_count", rs.getInt("member_count"));
                        row.put("row_version", rs.getInt("row_version"));
                    }
                    return row;
                },
                pageArgs.toArray());
        return PageSupport.pageData(items, safeTotal, pageNo, size);
    }

    public Map<String, Object> get(String groupId) {
        List<Map<String, Object>> rows = jdbc.query(
                """
                SELECT group_id, group_name, row_version
                FROM ops.sys_group
                WHERE group_id = ? AND deleted = false
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("group_id", rs.getString("group_id"));
                    row.put("group_name", rs.getString("group_name"));
                    row.put("row_version", rs.getInt("row_version"));
                    return row;
                },
                groupId);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> data = rows.getFirst();
        List<String> members = jdbc.query(
                """
                SELECT user_id FROM ops.sys_group_member
                WHERE group_id = ? AND deleted = false
                ORDER BY user_id
                """,
                (rs, i) -> rs.getString("user_id"),
                groupId);
        data.put("members", members);
        return data;
    }

    @Transactional
    public Map<String, Object> create(String groupName, UserPrincipal operator, HttpServletRequest request) {
        String name = normalizeName(groupName);
        assertUniqueName(name, null);
        String groupId = "GRP-" + UUID.randomUUID();
        int epoch = sessions.currentResetEpoch();
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.sys_group (
                    group_id, group_name, reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                groupId, name, epoch, operator.userId(), operator.userId(), now, now);
        audits.success(operator, "SYS_GROUP", groupId, "CREATE", Map.of("group_name", name), request);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("group_id", groupId);
        data.put("row_version", 1);
        return data;
    }

    @Transactional
    public Map<String, Object> rename(
            String groupId, Integer rowVersion, String groupName, UserPrincipal operator, HttpServletRequest request) {
        if (rowVersion == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String name = normalizeName(groupName);
        Map<String, Object> current = lockGroup(groupId);
        assertRowVersion(current, rowVersion);
        assertUniqueName(name, groupId);
        OffsetDateTime now = DateTimes.now();
        int updated = jdbc.update(
                """
                UPDATE ops.sys_group
                SET group_name = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE group_id = ? AND row_version = ? AND deleted = false
                """,
                name, now, operator.userId(), groupId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        audits.success(operator, "SYS_GROUP", groupId, "UPDATE", Map.of("group_name", name), request);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", groupId);
        data.put("status", "ACTIVE");
        data.put("row_version", rowVersion + 1);
        return data;
    }

    @Transactional
    public Map<String, Object> delete(
            String groupId, Integer rowVersion, UserPrincipal operator, HttpServletRequest request) {
        if (rowVersion == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Map<String, Object> current = lockGroup(groupId);
        assertRowVersion(current, rowVersion);
        OffsetDateTime now = DateTimes.now();
        int updated = jdbc.update(
                """
                UPDATE ops.sys_group
                SET deleted = true, deleted_at = ?, updated_at = ?, updated_by = ?,
                    row_version = row_version + 1
                WHERE group_id = ? AND row_version = ? AND deleted = false
                """,
                now, now, operator.userId(), groupId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        audits.success(operator, "SYS_GROUP", groupId, "DELETE", Map.of(), request);
        return Map.of("deleted", true);
    }

    private Map<String, Object> lockGroup(String groupId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT group_id, group_name, row_version FROM ops.sys_group WHERE group_id = ? AND deleted = false FOR UPDATE",
                groupId);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private void assertRowVersion(Map<String, Object> current, int expected) {
        if (((Number) current.get("row_version")).intValue() != expected) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
    }

    private void assertUniqueName(String name, String excludeGroupId) {
        Integer count;
        if (excludeGroupId == null) {
            count = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.sys_group WHERE deleted = false AND group_name = ?",
                    Integer.class,
                    name);
        } else {
            count = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.sys_group WHERE deleted = false AND group_name = ? AND group_id <> ?",
                    Integer.class,
                    name,
                    excludeGroupId);
        }
        if (count != null && count > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
    }

    static String normalizeName(String groupName) {
        if (groupName == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String name = groupName.trim();
        if (name.length() < 1 || name.length() > 50) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return name;
    }
}
