package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AuditQueryService {
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);
    private static final Set<String> SORT_FIELDS = Set.of("occurred_at", "updated_at", "created_at", "audit_id");

    private final JdbcTemplate jdbc;
    private final SessionService sessions;
    private final ObjectMapper mapper;

    public AuditQueryService(JdbcTemplate jdbc, SessionService sessions, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.sessions = sessions;
        this.mapper = mapper;
    }

    public Map<String, Object> listAudits(
            Integer page,
            Integer pageSize,
            String keyword,
            String sort,
            String resetEpoch,
            String operatorId,
            String objectType,
            String objectId,
            String result,
            String from,
            String to) {
        int pageNo = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec sortSpec = PageSupport.parseSort(sort, SORT_FIELDS, "occurred_at", "desc");

        StringBuilder where = new StringBuilder(" WHERE a.deleted = false ");
        List<Object> args = new ArrayList<>();
        String epochFilter = resetEpoch == null || resetEpoch.isBlank() ? "CURRENT" : resetEpoch.trim();
        if (!"ALL".equalsIgnoreCase(epochFilter)) {
            int epoch = "CURRENT".equalsIgnoreCase(epochFilter)
                    ? sessions.currentResetEpoch()
                    : parseEpoch(epochFilter);
            where.append(" AND a.reset_epoch = ? ");
            args.add(epoch);
        }
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        if (!kw.isEmpty()) {
            where.append(
                    """
                     AND (
                        lower(a.operator_id) LIKE ? OR lower(coalesce(a.object_id, '')) LIKE ?
                        OR lower(a.action) LIKE ? OR lower(a.object_type) LIKE ?
                     )
                    """);
            args.add("%" + kw + "%");
            args.add("%" + kw + "%");
            args.add("%" + kw + "%");
            args.add("%" + kw + "%");
        }
        if (operatorId != null && !operatorId.isBlank()) {
            where.append(" AND a.operator_id = ? ");
            args.add(operatorId);
        }
        if (objectType != null && !objectType.isBlank()) {
            where.append(" AND a.object_type = ? ");
            args.add(objectType);
        }
        if (objectId != null && !objectId.isBlank()) {
            where.append(" AND a.object_id = ? ");
            args.add(objectId);
        }
        if (result != null && !result.isBlank()) {
            where.append(" AND a.result = ? ");
            args.add(result);
        }
        if (from != null && !from.isBlank()) {
            where.append(" AND a.occurred_at >= ?::timestamptz ");
            args.add(from);
        }
        if (to != null && !to.isBlank()) {
            where.append(" AND a.occurred_at <= ?::timestamptz ");
            args.add(to);
        }

        String orderExpr = switch (sortSpec.field()) {
            case "audit_id" -> "a.audit_id";
            case "updated_at" -> "a.updated_at";
            case "created_at" -> "a.created_at";
            default -> "a.occurred_at";
        };
        String orderBy = " ORDER BY " + orderExpr + " " + sortSpec.dir() + ", a.audit_id ASC ";

        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM audit.sys_audit a " + where, Integer.class, args.toArray());
        int safeTotal = total == null ? 0 : total;
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((pageNo - 1) * size);
        List<Map<String, Object>> items = jdbc.query(
                """
                SELECT a.audit_id, a.operator_id, a.operator_role, a.object_type, a.object_id, a.action,
                       a.occurred_at, a.result, a.client_ip, a.request_id, a.reset_epoch, a.detail, a.created_at
                FROM audit.sys_audit a
                """
                        + where + orderBy + " LIMIT ? OFFSET ?",
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("audit_id", rs.getString("audit_id"));
                    row.put("operator_id", rs.getString("operator_id"));
                    row.put("operator_role", rs.getString("operator_role"));
                    row.put("object_type", rs.getString("object_type"));
                    row.put("object_id", rs.getString("object_id"));
                    row.put("action", rs.getString("action"));
                    row.put("occurred_at", toOffset(rs.getObject("occurred_at")));
                    row.put("result", rs.getString("result"));
                    row.put("client_ip", rs.getString("client_ip"));
                    row.put("request_id", rs.getString("request_id"));
                    row.put("reset_epoch", rs.getInt("reset_epoch"));
                    row.put("detail", parseDetail(rs.getString("detail")));
                    row.put("created_at", toOffset(rs.getObject("created_at")));
                    return row;
                },
                pageArgs.toArray());
        return PageSupport.pageData(items, safeTotal, pageNo, size);
    }

    public List<Map<String, Object>> systemAuditView() {
        return jdbc.query(
                """
                SELECT a.audit_id, a.occurred_at, a.operator_id, a.object_type, a.action, a.object_id,
                       a.result, a.client_ip, p.name
                FROM audit.sys_audit a
                LEFT JOIN ops.sys_user u ON u.user_id = a.operator_id AND u.deleted = false
                LEFT JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                WHERE a.deleted = false AND a.reset_epoch = ?
                ORDER BY a.occurred_at DESC, a.audit_id DESC
                LIMIT 100
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    OffsetDateTime occurred = toOffset(rs.getObject("occurred_at"));
                    String result = rs.getString("result");
                    row.put("id", rs.getString("audit_id"));
                    row.put("time", occurred == null ? null : occurred.toLocalDateTime().toString().replace('T', ' '));
                    String name = rs.getString("name");
                    row.put("operator", name == null ? rs.getString("operator_id") : name);
                    row.put("module", moduleLabel(rs.getString("object_type")));
                    row.put("action", actionLabel(rs.getString("action")));
                    row.put("object", rs.getString("object_id"));
                    row.put("result", "SUCCESS".equals(result) ? "成功" : "DENIED".equals(result) ? "拒绝" : "失败");
                    row.put("address", rs.getString("client_ip"));
                    return row;
                },
                sessions.currentResetEpoch());
    }

    private static int parseEpoch(String value) {
        try {
            int epoch = Integer.parseInt(value);
            if (epoch < 0) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED);
            }
            return epoch;
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
    }

    private Map<String, Object> parseDetail(String raw) {
        if (raw == null || raw.isBlank()) {
            return Map.of();
        }
        try {
            return mapper.readValue(raw, new TypeReference<>() {});
        } catch (Exception ex) {
            return Map.of();
        }
    }

    private static OffsetDateTime toOffset(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof OffsetDateTime odt) {
            return odt;
        }
        if (value instanceof Timestamp ts) {
            return ts.toInstant().atOffset(TZ);
        }
        if (value instanceof java.time.LocalDateTime ldt) {
            return ldt.atOffset(TZ);
        }
        return null;
    }

    private static String moduleLabel(String objectType) {
        if (objectType == null) {
            return "平台管理";
        }
        return switch (objectType) {
            case "USER", "ROLE", "MENU" -> "平台管理";
            case "CI", "BIZ", "RELATION", "NETDEV" -> "资产中心";
            default -> objectType;
        };
    }

    private static String actionLabel(String action) {
        if (action == null) {
            return "";
        }
        return switch (action) {
            case "CREATE" -> "创建";
            case "UPDATE" -> "更新";
            case "DELETE" -> "删除";
            case "DISABLE" -> "停用";
            case "ENABLE" -> "启用";
            case "SET_ROLES" -> "变更角色";
            case "OFFLINE" -> "下线";
            default -> action;
        };
    }
}
