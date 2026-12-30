package com.centralops.alert;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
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
public class ShieldService {
    private static final Set<String> SORT = Set.of("rule_id", "name", "updated_at");
    private static final Set<String> TYPES = Set.of("TIME", "DEPENDENCY");
    private static final Set<String> REASONS = Set.of("MAINTAIN", "CHANGE", "DEBUG", "OTHER");
    private static final Set<String> ON_EXPIRE = Set.of("RELEASE", "IGNORE");

    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final AlertActionLog actionLog;

    public ShieldService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq, AlertActionLog actionLog) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.actionLog = actionLog;
    }

    /** 新建告警命中的屏蔽规则；屏蔽只对新告警生效。 */
    record Match(String ruleId, String onExpire, OffsetDateTime planEndAt) {}

    List<Match> match(Map<String, Object> alert, OffsetDateTime now) {
        List<Match> out = new ArrayList<>();
        String ci = (String) alert.get("ci_id");
        for (Map<String, Object> r : jdbc.queryForList(
                "SELECT * FROM ops.alert_shield_rule WHERE deleted = false AND status IN ('SCHEDULED','ACTIVE') ORDER BY rule_id")) {
            if (!matches(json.map(r.get("match")), alert)) {
                continue;
            }
            OffsetDateTime planEnd;
            if ("TIME".equals(r.get("shield_type"))) {
                if (!json.stringList(r.get("targets")).contains(ci)) {
                    continue;
                }
                Map<String, Object> range = json.map(r.get("time_range"));
                OffsetDateTime start = parseTime(range.get("start_at"));
                planEnd = parseTime(range.get("end_at"));
                if (start == null || planEnd == null || now.isBefore(start) || !now.isBefore(planEnd)) {
                    continue;
                }
            } else {
                if (!matches(json.map(r.get("downstream_match")), alert) || !dependsOnFailing(ci, json.map(r.get("upstream")))) {
                    continue;
                }
                planEnd = now.plusMinutes(((Number) r.get("max_duration_min")).longValue());
            }
            out.add(new Match((String) r.get("rule_id"), (String) r.get("on_expire"), planEnd));
        }
        return out;
    }

    void recordHits(String alertId, List<Match> matches, OffsetDateTime now, int resetEpoch) {
        for (Match m : matches) {
            jdbc.update(
                    """
                    INSERT INTO ops.alert_shield_hit (hit_id, alert_id, rule_id, on_expire, start_at, plan_end_at, reset_epoch)
                    VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                    """,
                    "HIT" + UUID.randomUUID().toString().replace("-", "").substring(0, 20),
                    alertId, m.ruleId(), m.onExpire(), now, m.planEndAt(), resetEpoch);
            actionLog.record(alertId, "SHIELD", "SYSTEM", Map.of("rule_id", m.ruleId()), resetEpoch);
        }
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String status, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "updated_at", "desc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND lower(name) LIKE ? ");
            args.add("%" + keyword.trim().toLowerCase() + "%");
        }
        if (status != null && !status.isEmpty()) {
            where.append(" AND status = ? ");
            args.add(status);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.alert_shield_rule" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.alert_shield_rule" + where + " ORDER BY " + ss.field() + " " + ss.dir()
                        + ", rule_id ASC LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String id) {
        return out(require(id, false));
    }

    public Map<String, Object> preview(Map<String, Object> body) {
        String upstream = body.get("upstream") instanceof Map<?, ?> u ? AlertValues.text(u.get("ci_id")) : null;
        // 下游取连接或依赖上游的主机；网络设备另含其所属业务的主机。
        List<Map<String, Object>> downstream = jdbc.queryForList(
                """
                SELECT c.ci_id, c.ci_name FROM ops.cmdb_host h
                JOIN ops.cmdb_ci c ON c.ci_id = h.ci_id
                JOIN ops.cmdb_module m ON m.module_id = h.module_id
                JOIN ops.cmdb_cluster cl ON cl.cluster_id = m.cluster_id
                WHERE h.deleted = false AND h.ci_id IS DISTINCT FROM ? AND (
                    EXISTS (SELECT 1 FROM ops.cmdb_relation r WHERE r.src_ci_id = h.ci_id AND r.dst_ci_id = ?
                            AND r.valid_to IS NULL AND r.deleted = false)
                    OR cl.biz_id = (SELECT n.biz_id FROM ops.cmdb_netdev n WHERE n.ci_id = ?))
                ORDER BY c.ci_id
                """,
                upstream, upstream, upstream);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("upstream", upstream);
        out.put("downstream", downstream);
        return out;
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body);
        String name = AlertValues.text(body.get("name"));
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.alert_shield_rule WHERE name = ? AND deleted = false", Integer.class, name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        boolean time = "TIME".equals(body.get("shield_type"));
        String status = "ACTIVE";
        if (time && parseTime(((Map<?, ?>) body.get("time_range")).get("start_at")).isAfter(DateTimes.now())) {
            status = "SCHEDULED";
        }
        String id = seq.nextId("SH", "alert_shield", 6);
        jdbc.update(
                """
                INSERT INTO ops.alert_shield_rule (rule_id, on_expire, status, name, shield_type, targets, match, time_range,
                    upstream, max_duration_min, downstream_match, reason, change_ref, reset_epoch, created_by, updated_by)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                id, body.get("on_expire") == null ? "RELEASE" : body.get("on_expire"), status, name, body.get("shield_type"),
                json.jsonb(body.get("targets")), json.jsonb(body.get("match")),
                json.jsonb(time ? body.get("time_range") : null), json.jsonb(time ? null : body.get("upstream")),
                time ? null : body.get("max_duration_min"), json.jsonb(body.get("downstream_match")),
                json.jsonb(body.get("reason")), AlertValues.text(body.get("change_ref")),
                user.resetEpoch(), user.userId(), user.userId());
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        require(id, true);
        release(id, user);
        jdbc.update(
                "UPDATE ops.alert_shield_rule SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE rule_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> disable(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> rule = require(id, true);
        if (!"SCHEDULED".equals(rule.get("status")) && !"ACTIVE".equals(rule.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        if (body.get("row_version") != null) {
            AlertValues.requireRowVersion(body, rule.get("row_version"));
        }
        jdbc.update(
                "UPDATE ops.alert_shield_rule SET status = 'DISABLED', updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE rule_id = ?",
                user.userId(), DateTimes.now(), id);
        release(id, user);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("status", "DISABLED");
        out.put("row_version", ((Number) rule.get("row_version")).intValue() + 1);
        return out;
    }

    public Map<String, Object> hits(String id, Integer page, Integer pageSize) {
        require(id, false);
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.alert_shield_hit WHERE rule_id = ? AND deleted = false", Integer.class, id);
        List<Map<String, Object>> items = jdbc.queryForList(
                        """
                        SELECT e.alert_id, e.title, e.ci_id, c.ci_name, e.occurred_at, e.recover_status
                        FROM ops.alert_shield_hit h
                        JOIN ops.alert_event e ON e.alert_id = h.alert_id AND e.deleted = false
                        LEFT JOIN ops.cmdb_ci c ON c.ci_id = e.ci_id
                        WHERE h.rule_id = ? AND h.deleted = false
                        ORDER BY e.occurred_at DESC, e.alert_id LIMIT ? OFFSET ?
                        """,
                        id, size, (p - 1) * size)
                .stream()
                .map(r -> {
                    Map<String, Object> m = new LinkedHashMap<>(r);
                    m.put("occurred_at", DateTimes.formatApi(r.get("occurred_at")));
                    return m;
                })
                .toList();
        return PageSupport.pageData(items, total == null ? 0 : total, p, size);
    }

    /** 结束本规则的命中行，并结算不再被任何规则屏蔽的告警。 */
    private void release(String ruleId, UserPrincipal user) {
        OffsetDateTime now = DateTimes.now();
        List<Map<String, Object>> hits = jdbc.queryForList(
                "SELECT alert_id, on_expire FROM ops.alert_shield_hit WHERE rule_id = ? AND end_at IS NULL AND deleted = false",
                ruleId);
        jdbc.update(
                "UPDATE ops.alert_shield_hit SET end_at = ?, end_reason = 'MANUAL', updated_at = ?, row_version = row_version + 1 WHERE rule_id = ? AND end_at IS NULL",
                now, now, ruleId);
        for (Map<String, Object> hit : hits) {
            String alertId = (String) hit.get("alert_id");
            List<Map<String, Object>> rows = jdbc.queryForList(
                    """
                    SELECT recover_status FROM ops.alert_event
                    WHERE alert_id = ? AND shielded = true AND handle_status <> 'CLOSED' AND deleted = false
                      AND NOT EXISTS (SELECT 1 FROM ops.alert_shield_hit o
                                      WHERE o.alert_id = ops.alert_event.alert_id AND o.end_at IS NULL AND o.deleted = false)
                    FOR UPDATE
                    """,
                    alertId);
            if (rows.isEmpty()) {
                continue;
            }
            String closeReason = "RECOVERED".equals(rows.getFirst().get("recover_status")) ? "SHIELD_RECOVERED"
                    : "IGNORE".equals(hit.get("on_expire")) ? "SHIELD_IGNORED" : null;
            if (closeReason == null) {
                jdbc.update(
                        "UPDATE ops.alert_event SET shielded = false, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE alert_id = ?",
                        user.userId(), now, alertId);
                actionLog.record(alertId, "UNSHIELD", "SYSTEM", Map.of("rule_id", ruleId), user.resetEpoch());
            } else {
                jdbc.update(
                        """
                        UPDATE ops.alert_event SET handle_status = 'CLOSED', closed_at = ?, close_reason = ?,
                            updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE alert_id = ?
                        """,
                        now, closeReason, user.userId(), now, alertId);
                actionLog.record(alertId, "SYS_CLOSE", "SYSTEM", Map.of("rule_id", ruleId, "close_reason", closeReason), user.resetEpoch());
            }
        }
    }

    static void validate(Map<String, Object> b) {
        if (AlertValues.text(b.get("name")) == null || !TYPES.contains(String.valueOf(b.get("shield_type")))) {
            throw AlertValues.invalid();
        }
        List<?> targets = AlertValues.list(b.get("targets"));
        if (targets.isEmpty() || targets.contains("*") || targets.contains("ALL")) {
            throw AlertValues.invalid();
        }
        if (!(b.get("reason") instanceof Map<?, ?> reason) || !REASONS.contains(String.valueOf(reason.get("kind")))
                || ("OTHER".equals(reason.get("kind")) && AlertValues.text(reason.get("note")) == null)) {
            throw AlertValues.invalid();
        }
        if ("TIME".equals(b.get("shield_type"))) {
            if (!(b.get("time_range") instanceof Map<?, ?> range)) {
                throw AlertValues.invalid();
            }
            OffsetDateTime start = parseTime(range.get("start_at"));
            OffsetDateTime end = parseTime(range.get("end_at"));
            if (start == null || end == null || !end.isAfter(start) || end.isAfter(start.plusDays(7))) {
                throw AlertValues.invalid();
            }
        } else {
            if (!(b.get("upstream") instanceof Map<?, ?> upstream) || AlertValues.text(upstream.get("ci_id")) == null) {
                throw AlertValues.invalid();
            }
            if (!AlertValues.isInt(b.get("max_duration_min"))) {
                throw AlertValues.invalid();
            }
            long max = ((Number) b.get("max_duration_min")).longValue();
            if (max < 1 || max > 1440) {
                throw AlertValues.invalid();
            }
        }
        if (b.get("on_expire") != null && !ON_EXPIRE.contains(String.valueOf(b.get("on_expire")))) {
            throw AlertValues.invalid();
        }
    }

    static boolean matches(Map<String, Object> condition, Map<String, Object> alert) {
        return condition.entrySet().stream()
                .allMatch(e -> e.getValue() == null || String.valueOf(e.getValue()).equals(String.valueOf(alert.get(e.getKey()))));
    }

    private boolean dependsOnFailing(String ci, Map<String, Object> upstream) {
        Object upstreamCi = upstream.get("ci_id");
        Object metric = upstream.get("metric_code");
        Integer n = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.cmdb_relation r
                JOIN ops.alert_event e ON e.ci_id = r.dst_ci_id AND e.deleted = false
                     AND e.recover_status = 'FIRING' AND e.handle_status <> 'CLOSED'
                WHERE r.src_ci_id = ? AND r.dst_ci_id = ? AND r.valid_to IS NULL AND r.deleted = false
                  AND (?::text IS NULL OR e.metric_code = ?)
                """,
                Integer.class, ci, upstreamCi, metric, metric);
        return n != null && n > 0;
    }

    private static OffsetDateTime parseTime(Object value) {
        if (!(value instanceof String s)) {
            return null;
        }
        try {
            return OffsetDateTime.parse(s);
        } catch (DateTimeParseException ex) {
            return null;
        }
    }

    private Map<String, Object> out(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String f : List.of("rule_id", "on_expire", "status", "name", "shield_type")) {
            m.put(f, r.get(f));
        }
        m.put("targets", json.stringList(r.get("targets")));
        for (String f : List.of("match", "time_range", "upstream")) {
            m.put(f, jsonValue(r.get(f)));
        }
        m.put("max_duration_min", r.get("max_duration_min"));
        m.put("downstream_match", jsonValue(r.get("downstream_match")));
        m.put("reason", jsonValue(r.get("reason")));
        m.put("change_ref", r.get("change_ref"));
        m.put("row_version", r.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(r.get("updated_at")));
        m.put("hit_count", jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.alert_shield_hit WHERE rule_id = ? AND deleted = false", Integer.class, r.get("rule_id")));
        return m;
    }

    private Object jsonValue(Object raw) {
        return json.read(raw, new com.fasterxml.jackson.core.type.TypeReference<Object>() {});
    }

    private Map<String, Object> require(String id, boolean lock) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.alert_shield_rule WHERE rule_id = ? AND deleted = false" + (lock ? " FOR UPDATE" : ""), id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }
}
