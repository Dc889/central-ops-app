package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.fasterxml.jackson.core.type.TypeReference;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SlaService {
    private static final Set<String> SORT = Set.of("sla_id", "sla_name", "priority", "updated_at");
    private static final Set<String> UNITS = Set.of("MINUTE", "HOUR", "WORKDAY");
    private static final TypeReference<Object> ANY = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final P3Json json;
    private final SeqSupport seq;

    public SlaService(JdbcTemplate jdbc, P3Json json, SeqSupport seq) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String status, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "updated_at", "desc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND strpos(lower(sla_name), ?) > 0 ");
            args.add(keyword.trim().toLowerCase());
        }
        if (status != null && !status.isBlank()) {
            where.append(" AND status = ? ");
            args.add(status);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.sla_policy" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((long) (p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.sla_policy" + where + " ORDER BY " + ss.field() + " " + ss.dir() + ", sla_id LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String id) {
        return out(require(id));
    }

    public Map<String, Object> holidays() {
        return Map.of("year", 2027, "days", List.of());
    }

    public Map<String, Object> simulate(Map<String, Object> body) {
        if (!(body.get("config") instanceof Map<?, ?>)) {
            P3Values.invalid("start_at", "须提供日历配置与开始时间");
        }
        String startAt = P3Values.text(body.get("start_at"));
        try {
            OffsetDateTime.parse(startAt == null ? "" : startAt);
        } catch (DateTimeParseException ex) {
            P3Values.invalid("start_at", "须提供日历配置与开始时间");
        }
        Map<String, Object> config = json.map(body.get("config"));
        if (config.get("resolve_target") instanceof Map<?, ?> target) {
            Double value = number(target.get("value"));
            if (value == null) {
                P3Values.invalid("resolve_target", "时长须大于 0，单位为分钟、小时或工作日");
            }
            Map<String, Object> normalized = new LinkedHashMap<>();
            normalized.put("value", value);
            normalized.put("unit", target.get("unit"));
            config.put("resolve_target", normalized);
        }
        return SlaSimulator.simulate(config, startAt);
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body, false);
        String name = P3Values.text(body.get("sla_name"));
        requireUniqueName(name, null);
        Map<String, Object> calendar = new LinkedHashMap<>();
        calendar.put("work_hours", orDefault(body.get("work_hours"), List.of(
                Map.of("days", List.of(1, 2, 3, 4, 5), "start", "09:00", "end", "18:00"))));
        calendar.put("use_holiday", Boolean.TRUE.equals(body.get("use_holiday")));
        String id = seq.nextId("SLA", "sla", 6);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.sla_policy (
                    sla_id, sla_name, status, priority, flow_ids, match_rules, response_target, resolve_target,
                    start_cond, cancel_cond, pause_cond, stop_cond, reset_cond, calendar_json, escalation,
                    reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,'DRAFT',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                id, name, P3Values.asInt(body.get("priority")),
                json.jsonb(body.get("flow_ids") instanceof List<?> ids ? strings(ids) : List.of()),
                json.jsonb(body.get("match_rules")),
                json.jsonb(body.get("response_target")),
                json.jsonb(body.get("resolve_target")),
                json.jsonb(orDefault(body.get("start_cond"), Map.of("response", "SUBMITTED", "resolve", "SUBMITTED"))),
                P3Values.text(orDefault(body.get("cancel_cond"), "CANCEL_ON_ABORT")),
                P3Values.text(orDefault(body.get("pause_cond"), "SUSPEND_RETURN")),
                json.jsonb(orDefault(body.get("stop_cond"), Map.of("response", "STAGE_ACCEPTED", "resolve", "FINISHED"))),
                json.jsonb(orDefault(body.get("reset_cond"), Map.of())),
                json.jsonb(calendar),
                json.jsonb(body.get("escalation") instanceof List<?> list ? list : List.of()),
                user.resetEpoch(), user.userId(), user.userId(), now, now);
        return get(id);
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> s = require(id);
        int rv = requireVersion(body, s);
        validate(body, true);
        if (body.containsKey("sla_name")) {
            String name = P3Values.text(body.get("sla_name"));
            requireUniqueName(name, id);
            s.put("sla_name", name);
        }
        if (body.containsKey("flow_ids")) {
            s.put("flow_ids", strings(requireList(body.get("flow_ids"), "flow_ids", "适用流程格式不正确")));
        }
        if (body.containsKey("escalation")) {
            s.put("escalation", requireList(body.get("escalation"), "escalation", "升级规则格式不正确"));
        }
        if (body.containsKey("priority")) {
            s.put("priority", P3Values.asInt(body.get("priority")));
        }
        for (String f : List.of("match_rules", "response_target", "resolve_target", "start_cond", "stop_cond", "reset_cond")) {
            if (body.containsKey(f)) {
                s.put(f, body.get(f));
            }
        }
        for (String f : List.of("cancel_cond", "pause_cond")) {
            if (body.containsKey(f)) {
                s.put(f, P3Values.text(body.get(f)));
            }
        }
        Map<String, Object> calendar = json.map(s.get("calendar_json"));
        if (body.containsKey("work_hours")) {
            calendar.put("work_hours", body.get("work_hours"));
        }
        if (body.containsKey("use_holiday")) {
            calendar.put("use_holiday", Boolean.TRUE.equals(body.get("use_holiday")));
        }
        int updated = jdbc.update(
                """
                UPDATE ops.sla_policy
                SET sla_name = ?, priority = ?, flow_ids = ?, match_rules = ?, response_target = ?, resolve_target = ?,
                    start_cond = ?, cancel_cond = ?, pause_cond = ?, stop_cond = ?, reset_cond = ?, calendar_json = ?,
                    escalation = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE sla_id = ? AND row_version = ? AND deleted = false
                """,
                s.get("sla_name"), s.get("priority"), column(s, "flow_ids"), column(s, "match_rules"),
                column(s, "response_target"), column(s, "resolve_target"), column(s, "start_cond"),
                s.get("cancel_cond"), s.get("pause_cond"), column(s, "stop_cond"), column(s, "reset_cond"),
                json.jsonb(calendar), column(s, "escalation"), user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        Map<String, Object> s = require(id);
        if ("ENABLED".equals(s.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "启用中的 SLA 须先停用再删除");
        }
        Integer used = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.svc_catalog WHERE sla_id = ? AND deleted = false", Integer.class, id);
        if (used != null && used > 0) {
            throw new ApiException(ErrorCode.IN_USE);
        }
        jdbc.update(
                "UPDATE ops.sla_policy SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE sla_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> enable(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> s = require(id);
        int rv = requireVersion(body, s);
        if ("ENABLED".equals(s.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "SLA 已启用");
        }
        List<String> flowIds = json.stringList(s.get("flow_ids"));
        if (flowIds.isEmpty()) {
            P3Values.invalid("flow_ids", "启用前须至少绑定一个适用流程");
        }
        for (String flowId : flowIds) {
            Integer published = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.flow_def WHERE flow_id = ? AND status = 'PUBLISHED' AND deleted = false",
                    Integer.class, flowId);
            if (published == null || published == 0) {
                throw new ApiException(ErrorCode.STATE_CONFLICT, "适用流程未发布或已停用");
            }
        }
        String snapshotId = id.replaceFirst("SLA", "SLAS") + "-" + (rv + 1);
        return changeStatus(id, rv, "ENABLED", snapshotId, user);
    }

    @Transactional
    public Map<String, Object> disable(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> s = require(id);
        int rv = requireVersion(body, s);
        if (!"ENABLED".equals(s.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "仅启用中的 SLA 可停用");
        }
        return changeStatus(id, rv, "DISABLED", (String) s.get("current_snapshot_id"), user);
    }

    private Map<String, Object> changeStatus(String id, int rv, String status, String snapshotId, UserPrincipal user) {
        int updated = jdbc.update(
                """
                UPDATE ops.sla_policy
                SET status = ?, current_snapshot_id = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE sla_id = ? AND row_version = ? AND deleted = false
                """,
                status, snapshotId, user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return Map.of("id", id, "status", status, "row_version", rv + 1);
    }

    private static void validate(Map<String, Object> body, boolean partial) {
        if (!partial || body.containsKey("sla_name")) {
            String name = P3Values.text(body.get("sla_name"));
            if (name == null || name.isEmpty() || name.length() > 50) {
                P3Values.invalid("sla_name", "请填写 SLA 名称");
            }
        }
        if (!partial || body.containsKey("priority")) {
            Object priority = body.get("priority");
            if (!P3Values.isInt(priority)
                    || ((Number) priority).longValue() < 1
                    || ((Number) priority).longValue() > 999) {
                P3Values.invalid("priority", "匹配优先级须为 1–999 的整数");
            }
        }
        for (String f : List.of("response_target", "resolve_target")) {
            if (!partial || body.containsKey(f)) {
                Double value = body.get(f) instanceof Map<?, ?> target ? number(target.get("value")) : null;
                if (value == null || value <= 0 || !UNITS.contains(unit(body.get(f)))) {
                    P3Values.invalid(f, "时长须大于 0，单位为分钟、小时或工作日");
                }
            }
        }
        if (body.containsKey("response_target")
                && body.containsKey("resolve_target")
                && hours(body.get("response_target")) > hours(body.get("resolve_target"))) {
            P3Values.invalid("response_target", "响应时长不能大于解决时长");
        }
        if (body.containsKey("match_rules")
                && !(body.get("match_rules") instanceof Map<?, ?>)
                && !(body.get("match_rules") instanceof List<?>)) {
            P3Values.invalid("match_rules", "匹配条件格式不正确");
        }
    }

    private static double hours(Object target) {
        double value = number(((Map<?, ?>) target).get("value"));
        return switch (unit(target)) {
            case "WORKDAY" -> value * 8;
            case "MINUTE" -> value / 60;
            default -> value;
        };
    }

    private static String unit(Object target) {
        return String.valueOf(((Map<?, ?>) target).get("unit"));
    }

    private static Double number(Object value) {
        if (value instanceof Number n) {
            return n.doubleValue();
        }
        if (value instanceof String s) {
            try {
                double parsed = Double.parseDouble(s.trim());
                return Double.isFinite(parsed) ? parsed : null;
            } catch (NumberFormatException ex) {
                return null;
            }
        }
        return null;
    }

    private static Object orDefault(Object value, Object fallback) {
        return value == null ? fallback : value;
    }

    private static List<?> requireList(Object value, String field, String msg) {
        if (value == null) {
            return List.of();
        }
        if (!(value instanceof List<?> list)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, field, msg);
        }
        return list;
    }

    private static List<String> strings(List<?> values) {
        return values.stream().map(String::valueOf).toList();
    }

    private static int requireVersion(Map<String, Object> body, Map<String, Object> row) {
        Object supplied = body.get("row_version");
        if (!P3Values.isInt(supplied)) {
            P3Values.invalid("row_version", "须携带并发版本");
        }
        int current = ((Number) row.get("row_version")).intValue();
        if (((Number) supplied).longValue() != current) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return current;
    }

    private void requireUniqueName(String name, String selfId) {
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.sla_policy WHERE sla_name = ? AND sla_id <> ? AND deleted = false",
                Integer.class, name, selfId == null ? "" : selfId);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
    }

    private Object column(Map<String, Object> row, String field) {
        return json.jsonb(json.read(row.get(field), ANY));
    }

    private Map<String, Object> require(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.sla_policy WHERE sla_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> out(Map<String, Object> row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("sla_id", row.get("sla_id"));
        m.put("sla_name", row.get("sla_name"));
        m.put("status", row.get("status"));
        m.put("flow_ids", json.stringList(row.get("flow_ids")));
        m.put("priority", row.get("priority"));
        for (String f : List.of("match_rules", "response_target", "resolve_target", "start_cond")) {
            m.put(f, json.read(row.get(f), ANY));
        }
        m.put("cancel_cond", row.get("cancel_cond"));
        m.put("pause_cond", row.get("pause_cond"));
        m.put("stop_cond", json.read(row.get("stop_cond"), ANY));
        m.put("reset_cond", json.read(row.get("reset_cond"), ANY));
        m.put("calendar", json.read(row.get("calendar_json"), ANY));
        m.put("escalation", json.read(row.get("escalation"), ANY));
        m.put("current_snapshot_id", row.get("current_snapshot_id"));
        m.put("response_rate", row.get("response_rate"));
        m.put("resolve_rate", row.get("resolve_rate"));
        m.put("holiday_warning", row.get("holiday_warning"));
        m.put("row_version", row.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(row.get("updated_at")));
        return m;
    }
}
