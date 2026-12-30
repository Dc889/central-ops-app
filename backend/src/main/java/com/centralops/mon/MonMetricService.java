package com.centralops.mon;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.PageSupport;
import com.centralops.common.UserPrincipal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MonMetricService {
    private static final Set<String> SORT = Set.of("metric_code", "metric_name", "updated_at");

    private final JdbcTemplate jdbc;
    private final JsonSupport json;

    public MonMetricService(JdbcTemplate jdbc, JsonSupport json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public List<Map<String, Object>> objectModels() {
        return List.of(
                Map.of("obj_model", "HOST", "name", "算力服务器"),
                Map.of("obj_model", "CARD", "name", "算力卡"));
    }

    public Map<String, Object> series(String metricCode, String ciId, Integer slotNo, String cardId) {
        requireMetric(metricCode);
        if (slotNo != null && slotNo < 1) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String cardFilter = blankToNull(cardId);
        boolean cardScoped = slotNo != null || cardFilter != null;

        List<Map<String, Object>> points = new ArrayList<>();
        if (!cardScoped) {
            String code = metricCode;
            double base = code.contains("temp") ? 60 : 45;
            for (int i = 0; i < 30; i++) {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("ts", DateTimes.formatApi(DateTimes.now().minusSeconds((29L - i) * 120)));
                p.put("value", Math.round((base + Math.sin(i / 3.0) * 6 + (i % 5)) * 10.0) / 10.0);
                points.add(p);
            }
        }

        StringBuilder sql = new StringBuilder(
                """
                SELECT collected_at, value FROM ops.metric_point
                WHERE metric_code = ? AND (?::text IS NULL OR ci_id = ?) AND deleted = false AND quality = 'GOOD'
                """);
        List<Object> args = new ArrayList<>();
        args.add(metricCode);
        args.add(ciId);
        args.add(ciId);
        if (slotNo != null) {
            sql.append(" AND slot_no = ? ");
            args.add(slotNo);
        }
        if (cardFilter != null) {
            sql.append(" AND card_id = ? ");
            args.add(cardFilter);
        }
        sql.append(" ORDER BY collected_at DESC LIMIT 30");
        List<Map<String, Object>> stored = jdbc.queryForList(sql.toString(), args.toArray());
        if (!stored.isEmpty() || cardScoped) {
            points = new ArrayList<>();
            for (int i = stored.size() - 1; i >= 0; i--) {
                Map<String, Object> row = stored.get(i);
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("ts", DateTimes.formatApi(row.get("collected_at")));
                p.put("value", row.get("value"));
                points.add(p);
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("metric_code", metricCode);
        out.put("ci_id", ciId);
        out.put("slot_no", slotNo);
        out.put("card_id", cardFilter);
        out.put("points", points);
        return out;
    }

    /** 批量返回各主机每张算力卡指定指标的最新 GOOD 样本。 */
    public Map<String, Object> cardsLatest(String metricCode, String ciIdsRaw) {
        String code = blankToNull(metricCode);
        if (code == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        requireMetric(code);
        List<String> ciIds = parseCiIds(ciIdsRaw);

        StringBuilder sql = new StringBuilder(
                """
                SELECT DISTINCT ON (ci_id, slot_no) ci_id, card_id, slot_no, value, collected_at
                FROM ops.metric_point
                WHERE metric_code = ? AND deleted = false AND quality = 'GOOD'
                  AND slot_no IS NOT NULL AND card_id <> '-'
                """);
        List<Object> args = new ArrayList<>();
        args.add(code);
        if (!ciIds.isEmpty()) {
            sql.append(" AND ci_id IN (");
            for (int i = 0; i < ciIds.size(); i++) {
                if (i > 0) {
                    sql.append(',');
                }
                sql.append('?');
                args.add(ciIds.get(i));
            }
            sql.append(')');
        }
        sql.append(" ORDER BY ci_id, slot_no, collected_at DESC");

        List<Map<String, Object>> rows = jdbc.queryForList(sql.toString(), args.toArray());
        List<Map<String, Object>> items = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("ci_id", row.get("ci_id"));
            item.put("card_id", row.get("card_id"));
            item.put("slot_no", row.get("slot_no") == null ? null : ((Number) row.get("slot_no")).intValue());
            item.put("value", row.get("value") == null ? null : ((Number) row.get("value")).doubleValue());
            item.put("collected_at", DateTimes.formatApi(row.get("collected_at")));
            items.add(item);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("metric_code", code);
        out.put("items", items);
        return out;
    }

    private static List<String> parseCiIds(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        LinkedHashSet<String> ids = new LinkedHashSet<>();
        for (String part : raw.split(",")) {
            String id = blankToNull(part);
            if (id != null) {
                ids.add(id);
            }
        }
        if (ids.size() > 100) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return List.copyOf(ids);
    }

    private static String blankToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String category, String objModel, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "metric_code", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND (lower(metric_name) LIKE ? OR lower(metric_code) LIKE ?) ");
            String k = "%" + keyword.trim().toLowerCase() + "%";
            args.add(k);
            args.add(k);
        }
        if (category != null && !category.isBlank()) {
            where.append(" AND category = ? ");
            args.add(category);
        }
        if (objModel != null && !objModel.isBlank()) {
            where.append(" AND obj_model = ? ");
            args.add(objModel);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_metric" + where, Integer.class, args.toArray());
        String order = " ORDER BY " + ss.field() + " " + ss.dir() + ", metric_code ASC";
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.mon_metric" + where + order + " LIMIT ? OFFSET ?", args.toArray());
        List<Map<String, Object>> items = rows.stream().map(this::out).toList();
        return PageSupport.pageData(items, total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String code) {
        return out(requireActive(code));
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        String name = str(body.get("metric_name"));
        String code = str(body.get("metric_code"));
        String category = str(body.get("category"));
        String objModel = str(body.get("obj_model"));
        String valueType = str(body.get("value_type"));
        String unit = body.get("unit") == null ? null : String.valueOf(body.get("unit"));
        if (name == null || code == null || category == null || objModel == null || valueType == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (!code.matches("^[a-z][a-z0-9_]{1,63}$")) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (!Set.of("HOST", "HARDWARE", "CARD").contains(category)
                || !Set.of("HOST", "CARD").contains(objModel)
                || !Set.of("NUMBER", "STATE").contains(valueType)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if ("NUMBER".equals(valueType) && (unit == null || unit.isBlank())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Integer exists = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_metric WHERE metric_code = ?", Integer.class, code);
        if (exists != null && exists > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        requireNameFree(name.trim(), code);
        Object dimensions = body.get("dimensions");
        if (dimensions == null) {
            dimensions = "CARD".equals(objModel) ? List.of("主机", "卡槽位") : List.of("主机");
        }
        jdbc.update(
                """
                INSERT INTO ops.mon_metric (
                    metric_code, obj_model, metric_name, category, value_type, unit, value_range, dimensions,
                    default_threshold, description, builtin, reset_epoch, created_by, updated_by
                ) VALUES (?,?,?,?,?,?,?,?,?,?,false,?,?,?)
                """,
                code,
                objModel,
                name.trim(),
                category,
                valueType,
                unit,
                json.jsonb(body.get("value_range")),
                json.jsonb(dimensions),
                body.get("default_threshold"),
                body.get("description"),
                user.resetEpoch(),
                user.userId(),
                user.userId());
        return get(code);
    }

    @Transactional
    public Map<String, Object> update(String code, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> row = requireActive(code);
        int rv = intVal(body.get("row_version"), -1);
        if (rv < 0) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (rv != ((Number) row.get("row_version")).intValue()) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        List<Map<String, Object>> refs = refs(code);
        for (String f : List.of("obj_model", "value_type", "unit")) {
            if (body.containsKey(f) && !refs.isEmpty() && !eq(body.get(f), row.get(f))) {
                throw new ApiException(ErrorCode.IN_USE);
            }
        }
        if (body.containsKey("metric_name") && str(body.get("metric_name")) == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String name = body.containsKey("metric_name") ? str(body.get("metric_name")).trim() : (String) row.get("metric_name");
        requireNameFree(name, code);
        String category = body.containsKey("category") ? str(body.get("category")) : (String) row.get("category");
        String objModel = body.containsKey("obj_model") ? str(body.get("obj_model")) : (String) row.get("obj_model");
        String valueType = body.containsKey("value_type") ? str(body.get("value_type")) : (String) row.get("value_type");
        Object unit = body.containsKey("unit") ? body.get("unit") : row.get("unit");
        Object valueRange = body.containsKey("value_range") ? body.get("value_range") : json.map(row.get("value_range"));
        Object dimensions = body.containsKey("dimensions") ? body.get("dimensions") : json.read(row.get("dimensions"), new com.fasterxml.jackson.core.type.TypeReference<>() {});
        Object threshold = body.containsKey("default_threshold") ? body.get("default_threshold") : row.get("default_threshold");
        Object description = body.containsKey("description") ? body.get("description") : row.get("description");
        int updated = jdbc.update(
                """
                UPDATE ops.mon_metric SET metric_name=?, category=?, obj_model=?, value_type=?, unit=?,
                    value_range=?, dimensions=?, default_threshold=?, description=?,
                    updated_by=?, updated_at=?, row_version=row_version+1
                WHERE metric_code=? AND deleted=false AND row_version=?
                """,
                name,
                category,
                objModel,
                valueType,
                unit,
                json.jsonb(valueRange),
                json.jsonb(dimensions),
                threshold,
                description,
                user.userId(),
                DateTimes.now(),
                code,
                rv);
        if (updated != 1) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return get(code);
    }

    @Transactional
    public Map<String, Object> delete(String code, Integer rowVersion, UserPrincipal user) {
        Map<String, Object> row = requireActive(code);
        if (!refs(code).isEmpty()) {
            throw new ApiException(ErrorCode.IN_USE);
        }
        if (rowVersion != null && rowVersion != ((Number) row.get("row_version")).intValue()) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        jdbc.update(
                """
                UPDATE ops.mon_metric SET deleted=true, updated_by=?, updated_at=?, row_version=row_version+1
                WHERE metric_code=? AND deleted=false
                """,
                user.userId(),
                DateTimes.now(),
                code);
        return Map.of("deleted", true);
    }

    private Map<String, Object> out(Map<String, Object> row) {
        String code = (String) row.get("metric_code");
        List<Map<String, Object>> refs = refs(code);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("metric_code", code);
        m.put("obj_model", row.get("obj_model"));
        m.put("metric_name", row.get("metric_name"));
        m.put("category", row.get("category"));
        m.put("value_type", row.get("value_type"));
        m.put("unit", row.get("unit"));
        m.put("value_range", json.read(row.get("value_range"), new com.fasterxml.jackson.core.type.TypeReference<Object>() {}));
        m.put("dimensions", json.read(row.get("dimensions"), new com.fasterxml.jackson.core.type.TypeReference<Object>() {}));
        m.put("default_threshold", row.get("default_threshold") == null ? null : ((Number) row.get("default_threshold")).doubleValue());
        m.put("description", row.get("description"));
        m.put("builtin", Boolean.TRUE.equals(row.get("builtin")));
        m.put("row_version", ((Number) row.get("row_version")).intValue());
        m.put("updated_at", DateTimes.formatApi(row.get("updated_at")));
        m.put("ref_count", refs.size());
        m.put("refs", refs);
        return m;
    }

    private List<Map<String, Object>> refs(String code) {
        List<Map<String, Object>> out = new ArrayList<>();
        List<Map<String, Object>> plugins = jdbc.queryForList(
                """
                SELECT DISTINCT p.plugin_id, p.plugin_name
                FROM ops.mon_plugin_metric m
                JOIN ops.mon_plugin p ON p.plugin_id = m.plugin_id AND p.deleted = false
                WHERE m.metric_code = ? AND m.deleted = false
                """,
                code);
        for (Map<String, Object> p : plugins) {
            out.add(Map.of("type", "PLUGIN", "id", p.get("plugin_id"), "name", p.get("plugin_name")));
        }
        List<Map<String, Object>> policies = jdbc.queryForList(
                """
                SELECT policy_id, policy_name FROM ops.mon_policy
                WHERE metric_code = ? AND deleted = false
                """,
                code);
        for (Map<String, Object> p : policies) {
            out.add(Map.of("type", "POLICY", "id", p.get("policy_id"), "name", p.get("policy_name")));
        }
        return out;
    }

    private Map<String, Object> requireActive(String code) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.mon_metric WHERE metric_code = ? AND deleted = false", code);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private void requireNameFree(String name, String code) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.mon_metric WHERE metric_name = ? AND metric_code <> ? AND deleted = false",
                Integer.class, name, code);
        if (n != null && n > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
    }

    private void requireMetric(String code) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.mon_metric WHERE metric_code = ? AND deleted = false", Integer.class, code);
        if (n == null || n < 1) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
    }

    private static String str(Object v) {
        if (v == null) {
            return null;
        }
        String s = String.valueOf(v).trim();
        return s.isEmpty() ? null : s;
    }

    private static int intVal(Object v, int def) {
        if (v instanceof Number n) {
            return n.intValue();
        }
        return def;
    }

    private static boolean eq(Object a, Object b) {
        if (a == null) {
            return b == null;
        }
        return String.valueOf(a).equals(String.valueOf(b));
    }
}
