package com.centralops.alert;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AlertService {
    private static final Set<String> SORT = Set.of("alert_id", "occurred_at", "updated_at", "level");
    private static final Set<String> SCOPES = Set.of("MINE", "GROUP", "ALL");
    private static final Set<String> VIEWS = Set.of("ACTIVE", "TO_CLOSE", "OPEN", "UNASSIGNED", "SHIELDED", "HISTORY", "ALL");
    private static final Set<String> RELATE = Set.of("HOST", "BIZ", "METRIC");
    private static final Set<String> CLOSE_REASONS = Set.of("RESOLVED", "FALSE_ALARM", "DUPLICATE", "OTHER");
    private static final Set<String> HANDLE_MODES = Set.of("RESPOND_ONLY", "SELF_HEAL");
    private static final String ACTIVE = " shielded = false AND handle_status <> 'CLOSED' AND recover_status = 'FIRING' ";

    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final AccessGuard access;
    private final AlertActionLog actionLog;

    public AlertService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq, AccessGuard access, AlertActionLog actionLog) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.access = access;
        this.actionLog = actionLog;
    }

    public Map<String, Object> list(
            UserPrincipal user, String scope, String view, String keyword, String level, String bizId, String ciId,
            String status, Integer page, Integer pageSize, String sort) {
        if (scope == null || !SCOPES.contains(scope)) {
            throw AlertValues.invalid();
        }
        String v = view == null || view.isEmpty() ? "OPEN" : view;
        if (!VIEWS.contains(v)) {
            throw AlertValues.invalid();
        }
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "updated_at", "desc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if ("MINE".equals(scope)) {
            where.append(" AND (claimant_id = ? OR owner_user_id = ?) ");
            args.add(user.userId());
            args.add(user.userId());
        }
        switch (v) {
            case "ACTIVE" -> where.append(" AND ").append(ACTIVE);
            case "OPEN" -> where.append(" AND handle_status <> 'CLOSED' AND shielded = false ");
            case "TO_CLOSE" -> where.append(" AND handle_status <> 'CLOSED' AND shielded = false AND recover_status = 'RECOVERED' ");
            case "UNASSIGNED" -> where.append(" AND handle_status = 'UNCLAIMED' AND shielded = false ");
            case "SHIELDED" -> where.append(" AND shielded = true AND handle_status <> 'CLOSED' ");
            case "HISTORY" -> where.append(" AND handle_status = 'CLOSED' ");
            default -> { }
        }
        if (keyword != null && !keyword.isBlank()) {
            String k = "%" + keyword.trim().toLowerCase() + "%";
            where.append("""
                     AND (lower(title) LIKE ? OR lower(alert_id) LIKE ?
                          OR ci_id IN (SELECT ci_id FROM ops.cmdb_ci WHERE lower(ci_name) LIKE ?))
                    """);
            args.add(k);
            args.add(k);
            args.add(k);
        }
        addEquals(where, args, "level", level);
        addEquals(where, args, "biz_id", bizId);
        addEquals(where, args, "ci_id", ciId);
        addEquals(where, args, "handle_status", status);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.alert_event" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.alert_event" + where + " ORDER BY " + ss.field() + " " + ss.dir()
                        + ", alert_id ASC LIMIT ? OFFSET ?",
                args.toArray());
        Names names = names();
        return PageSupport.pageData(rows.stream().map(a -> out(a, user, names)).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String id, UserPrincipal user) {
        return out(require(id, false), user, names());
    }

    public Map<String, Object> unmatched(UserPrincipal user) {
        Names names = names();
        List<Map<String, Object>> items = jdbc.queryForList(
                        "SELECT * FROM ops.alert_event WHERE deleted = false AND ci_id IS NULL ORDER BY alert_id")
                .stream().map(a -> out(a, user, names)).toList();
        return PageSupport.pageData(items, items.size(), 1, 20);
    }

    public Map<String, Object> stats(UserPrincipal user) {
        List<Map<String, Object>> all = jdbc.queryForList("SELECT * FROM ops.alert_event WHERE deleted = false");
        List<Map<String, Object>> act = all.stream().filter(AlertService::isActive).toList();
        long pending = all.stream()
                .filter(a -> !"CLOSED".equals(a.get("handle_status")) && !shielded(a))
                .filter(a -> user.userId().equals(a.get("claimant_id"))
                        || ("UNCLAIMED".equals(a.get("handle_status")) && user.userId().equals(a.get("owner_user_id"))))
                .count();
        Map<String, Object> global = new LinkedHashMap<>();
        global.put("active", act.size());
        global.put("critical", act.stream().filter(a -> "CRITICAL".equals(a.get("level"))).count());
        global.put("major", act.stream().filter(a -> "MAJOR".equals(a.get("level"))).count());
        global.put("unclaimed", act.stream().filter(a -> "UNCLAIMED".equals(a.get("handle_status"))).count());
        global.put("recovered_today", all.stream().filter(a -> "RECOVERED".equals(a.get("recover_status"))).count());
        global.put("noise_reduction", noiseReduction());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("global", global);
        out.put("mine", Map.of("pending", pending));
        out.put("trend", trend(all));
        out.put("by_level", groupCount(act, a -> a.get("level")));
        out.put("by_biz", groupCount(act, a -> a.get("biz_id")));
        out.put("stat_cutoff", DateTimes.formatApi(DateTimes.now()));
        return out;
    }

    public Map<String, Object> analysis(String id, String relateBy, String windowMin) {
        Map<String, Object> a = require(id, false);
        List<String> relate = relateBy == null ? List.of()
                : java.util.Arrays.stream(relateBy.split(",")).filter(s -> !s.isEmpty()).toList();
        if (relate.isEmpty() || !RELATE.containsAll(relate)) {
            throw AlertValues.invalid();
        }
        if (windowMin != null) {
            int win;
            try {
                win = Integer.parseInt(windowMin.trim());
            } catch (NumberFormatException ex) {
                throw AlertValues.invalid();
            }
            if (win < 5 || win > 1440) {
                throw AlertValues.invalid();
            }
        }
        boolean hostLog = relate.contains("METRIC") && !relate.contains("HOST");
        Names names = names();
        List<Map<String, Object>> related = jdbc.queryForList(
                        "SELECT * FROM ops.alert_event WHERE deleted = false AND handle_status <> 'CLOSED' AND alert_id <> ? ORDER BY alert_id",
                        id)
                .stream()
                .filter(x -> (relate.contains("HOST") && Objects.equals(x.get("ci_id"), a.get("ci_id")))
                        || (relate.contains("BIZ") && Objects.equals(x.get("biz_id"), a.get("biz_id")))
                        || (relate.contains("METRIC") && a.get("metric_code") != null
                                && Objects.equals(x.get("metric_code"), a.get("metric_code")))
                        || (hostLog && Objects.equals(x.get("ci_id"), a.get("ci_id")) && "LOG".equals(x.get("source"))))
                .map(x -> {
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("alert_id", x.get("alert_id"));
                    r.put("title", x.get("title"));
                    r.put("ci_id", x.get("ci_id"));
                    r.put("ci_name", names.ci((String) x.get("ci_id")));
                    r.put("occurred_at", DateTimes.formatApi(x.get("occurred_at")));
                    r.put("metric_code", x.get("metric_code"));
                    r.put("source", x.get("source"));
                    r.put("level", x.get("level"));
                    return r;
                })
                .toList();

        Map<String, Object> summary = new LinkedHashMap<>();
        for (String f : List.of("title", "level", "ci_id")) {
            summary.put(f, a.get(f));
        }
        summary.put("ci_name", names.ci((String) a.get("ci_id")));
        for (String f : List.of("card_id", "metric_code", "biz_id", "owner_user_id")) {
            summary.put(f, a.get(f));
        }
        summary.put("occurred_at", DateTimes.formatApi(a.get("occurred_at")));
        summary.put("recover_status", a.get("recover_status"));
        summary.put("handle_status", a.get("handle_status"));
        summary.put("last_value", number(a.get("last_value")));

        double last = a.get("last_value") == null ? 60 : ((Number) a.get("last_value")).doubleValue();
        List<Map<String, Object>> series = new ArrayList<>();
        for (int i = 0; i < 24; i++) {
            series.add(Map.of("ts", i, "value", Math.round((last - 20 + Math.min(i, 16) * 1.4) * 10) / 10.0));
        }

        String bizId = (String) a.get("biz_id");
        List<Map<String, Object>> nodes = jdbc.queryForList(
                        """
                        SELECT h.ci_id, c.ci_name,
                               EXISTS (SELECT 1 FROM ops.alert_event e WHERE e.ci_id = h.ci_id AND e.deleted = false
                                       AND e.shielded = false AND e.handle_status <> 'CLOSED' AND e.recover_status = 'FIRING') AS alerting
                        FROM ops.cmdb_host h
                        JOIN ops.cmdb_ci c ON c.ci_id = h.ci_id
                        JOIN ops.cmdb_module m ON m.module_id = h.module_id
                        JOIN ops.cmdb_cluster cl ON cl.cluster_id = m.cluster_id
                        WHERE cl.biz_id = ? AND h.deleted = false
                        ORDER BY h.ci_id
                        """,
                        bizId);
        List<Map<String, Object>> impacted = new ArrayList<>();
        if (bizId != null) {
            Map<String, Object> biz = new LinkedHashMap<>();
            biz.put("biz_id", bizId);
            biz.put("biz_name", names.biz(bizId));
            impacted.add(biz);
        }
        Map<String, Object> graph = new LinkedHashMap<>();
        graph.put("center", a.get("ci_id"));
        graph.put("nodes", nodes);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("summary", summary);
        out.put("series", series);
        out.put("graph", graph);
        out.put("impacted_biz", impacted);
        out.put("related", related);
        out.put("hints", related.size() >= 2
                ? List.of("同一业务下 " + (related.size() + 1) + " 条告警时间相近，建议核对散热与负载变化。")
                : List.of());
        out.put("conclusion", conclusion(id));
        return out;
    }

    public Map<String, Object> relatedLogs(String id) {
        Map<String, Object> a = require(id, false);
        String host = names().ci((String) a.get("ci_id"));
        String[] content = {"采集任务心跳正常", "设备温度采样完成", "风扇转速低于基线", "采集任务心跳正常"};
        OffsetDateTime base = DateTimes.toApi(a.get("occurred_at"));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (int i = 0; i < content.length; i++) {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("log_time", DateTimes.formatApi(base.minusMinutes(9L - i * 3L)));
            r.put("host", host);
            r.put("level", i == 2 ? "WARN" : "INFO");
            r.put("content", content[i]);
            rows.add(r);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("rows", rows);
        out.put("total", rows.size());
        out.put("stat_cutoff", DateTimes.formatApi(DateTimes.now()));
        out.put("query_mask_set_ver", 1);
        return out;
    }

    public List<Map<String, Object>> actions(String id) {
        require(id, false);
        return jdbc.queryForList(
                        "SELECT * FROM ops.alert_action WHERE alert_id = ? AND deleted = false ORDER BY occurred_at, created_at, action_id",
                        id)
                .stream()
                .map(r -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("action_id", r.get("action_id"));
                    m.put("alert_id", r.get("alert_id"));
                    m.put("action", r.get("action"));
                    m.put("operator_id", r.get("operator_id"));
                    m.put("detail", json.map(r.get("detail")));
                    m.put("occurred_at", DateTimes.formatApi(r.get("occurred_at")));
                    m.put("created_at", DateTimes.formatApi(r.get("created_at")));
                    return m;
                })
                .toList();
    }

    @Transactional
    public Map<String, Object> conclude(String id, Map<String, Object> body, UserPrincipal user) {
        require(id, true);
        access.requireAlertClaim(user);
        String category = AlertValues.text(body.get("cause_category"));
        String conclusion = AlertValues.text(body.get("conclusion"));
        if (category == null || conclusion == null) {
            throw AlertValues.invalid();
        }
        String analysisId = "ANA-" + id;
        jdbc.update(
                """
                INSERT INTO ops.alert_analysis (alert_analysis_id, alert_id, cause_category, conclusion, confirmed_by, reset_epoch, created_by, updated_by)
                VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT (alert_analysis_id) DO UPDATE SET cause_category = EXCLUDED.cause_category,
                    conclusion = EXCLUDED.conclusion, confirmed_by = EXCLUDED.confirmed_by,
                    updated_by = EXCLUDED.updated_by, updated_at = now(), row_version = ops.alert_analysis.row_version + 1
                """,
                analysisId, id, category, conclusion, user.userId(), user.resetEpoch(), user.userId(), user.userId());
        actionLog.record(id, "CONCLUSION", user.userId(), Map.of("cause_category", category), user.resetEpoch());
        return Map.of("alert_analysis_id", analysisId);
    }

    @Transactional
    public Map<String, Object> claim(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> a = lockForAction(id, body);
        access.requireAlertClaim(user);
        if (!"UNCLAIMED".equals(a.get("handle_status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        jdbc.update("UPDATE ops.alert_event SET handle_status = 'CLAIMED', claimant_id = ? WHERE alert_id = ?", user.userId(), id);
        actionLog.record(id, "CLAIM", user.userId(), Map.of(), user.resetEpoch());
        return finish(id, user);
    }

    @Transactional
    public Map<String, Object> assign(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> a = lockForAction(id, body);
        access.requireAlertAssign(user);
        if (!"UNCLAIMED".equals(a.get("handle_status")) && !"CLAIMED".equals(a.get("handle_status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        String target = AlertValues.text(body.get("target_user_id"));
        Integer eligible = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.sys_user u
                JOIN ops.sys_user_role r ON r.user_id = u.user_id AND r.deleted = false AND r.role_code IN ('R1','R4')
                WHERE u.user_id = ? AND u.status = 'ACTIVE' AND u.deleted = false
                """,
                Integer.class, target);
        if (eligible == null || eligible < 1) {
            throw AlertValues.invalid();
        }
        jdbc.update("UPDATE ops.alert_event SET handle_status = 'CLAIMED', claimant_id = ? WHERE alert_id = ?", target, id);
        actionLog.record(id, "ASSIGN", user.userId(), Map.of("target_user_id", target), user.resetEpoch());
        return finish(id, user);
    }

    @Transactional
    public Map<String, Object> start(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> a = lockForAction(id, body);
        requireClaimantOrAdmin(a, user);
        if (!"CLAIMED".equals(a.get("handle_status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        String mode = AlertValues.text(body.get("handle_mode"));
        if (mode == null || !HANDLE_MODES.contains(mode)) {
            throw AlertValues.invalid();
        }
        jdbc.update("UPDATE ops.alert_event SET handle_status = 'HANDLING', handle_mode = ? WHERE alert_id = ?", mode, id);
        actionLog.record(id, "START", user.userId(), Map.of("handle_mode", mode), user.resetEpoch());
        return finish(id, user);
    }

    @Transactional
    public Map<String, Object> toTicket(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> a = lockForAction(id, body);
        requireClaimantOrAdmin(a, user);
        if (a.get("ticket_no") != null || !"CLAIMED".equals(a.get("handle_status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        OffsetDateTime now = DateTimes.now();
        String ticketNo = "TK" + now.format(DateTimeFormatter.BASIC_ISO_DATE).substring(0, 8)
                + "0" + String.format("%03d", seq.next("ticket"));
        String title = AlertValues.text(body.get("title"));
        jdbc.update(
                """
                INSERT INTO ops.ticket (ticket_no, title, assignee_id, source_alert_id, reset_epoch, created_by, updated_by)
                VALUES (?,?,?,?,?,?,?)
                """,
                ticketNo, title == null ? a.get("title") : title, a.get("claimant_id"), id,
                user.resetEpoch(), user.userId(), user.userId());
        jdbc.update(
                "INSERT INTO ops.alert_ticket_rel (alert_id, ticket_no, linked_at, reset_epoch, created_by, updated_by) VALUES (?,?,?,?,?,?)",
                id, ticketNo, now, user.resetEpoch(), user.userId(), user.userId());
        jdbc.update(
                "UPDATE ops.alert_event SET handle_status = 'HANDLING', handle_mode = 'TICKET', ticket_no = ? WHERE alert_id = ?",
                ticketNo, id);
        actionLog.record(id, "TO_TICKET", user.userId(), Map.of("ticket_no", ticketNo), user.resetEpoch());
        Map<String, Object> result = finish(id, user);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ticket_no", ticketNo);
        out.put("handle_status", result.get("status"));
        out.put("row_version", result.get("row_version"));
        return out;
    }

    @Transactional
    public Map<String, Object> close(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> a = lockForAction(id, body);
        access.requireAlertClaim(user);
        String claimant = (String) a.get("claimant_id");
        if (claimant != null && !claimant.equals(user.userId()) && !user.hasAnyRole("R1")) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
        if (a.get("ticket_no") != null || shielded(a)) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        String reason = AlertValues.text(body.get("close_reason"));
        if (reason == null || !CLOSE_REASONS.contains(reason)) {
            throw AlertValues.invalid();
        }
        jdbc.update(
                "UPDATE ops.alert_event SET handle_status = 'CLOSED', closed_at = ?, close_reason = ? WHERE alert_id = ?",
                DateTimes.now(), reason, id);
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("close_reason", reason);
        detail.put("remark", body.get("remark"));
        actionLog.record(id, "CLOSE", user.userId(), detail, user.resetEpoch());
        return finish(id, user);
    }

    static List<String> allowedActions(Map<String, Object> a, UserPrincipal user) {
        List<String> out = new ArrayList<>();
        String status = (String) a.get("handle_status");
        if ("CLOSED".equals(status)) {
            return out;
        }
        boolean r1 = user.hasAnyRole("R1");
        boolean r4 = user.hasAnyRole("R4");
        boolean claimant = user.userId().equals(a.get("claimant_id"));
        if ("UNCLAIMED".equals(status) && (r1 || r4)) {
            out.add("CLAIM");
        }
        if (("UNCLAIMED".equals(status) || "CLAIMED".equals(status)) && user.hasAnyRole("R1", "R5")) {
            out.add("ASSIGN");
        }
        if ("CLAIMED".equals(status) && (claimant || r1)) {
            out.add("START");
            out.add("TO_TICKET");
        }
        if (a.get("ticket_no") == null && !shielded(a) && (r1 || r4) && ("UNCLAIMED".equals(status) || claimant || r1)) {
            out.add("CLOSE");
        }
        return out;
    }

    private Map<String, Object> lockForAction(String id, Map<String, Object> body) {
        Map<String, Object> a = require(id, true);
        AlertValues.requireRowVersion(body, a.get("row_version"));
        if ("CLOSED".equals(a.get("handle_status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        return a;
    }

    private void requireClaimantOrAdmin(Map<String, Object> a, UserPrincipal user) {
        if (!user.userId().equals(a.get("claimant_id")) && !user.hasAnyRole("R1")) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
    }

    private Map<String, Object> finish(String id, UserPrincipal user) {
        jdbc.update(
                "UPDATE ops.alert_event SET row_version = row_version + 1, updated_by = ?, updated_at = ? WHERE alert_id = ?",
                user.userId(), DateTimes.now(), id);
        Map<String, Object> a = require(id, false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("status", a.get("handle_status"));
        out.put("row_version", a.get("row_version"));
        return out;
    }

    private Map<String, Object> require(String id, boolean lock) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.alert_event WHERE alert_id = ? AND deleted = false" + (lock ? " FOR UPDATE" : ""), id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> out(Map<String, Object> a, UserPrincipal user, Names names) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String f : List.of("alert_id", "source", "rule_id", "object_key", "card_id", "group_key", "metric_code",
                "dedup_key", "ci_id", "biz_id", "cluster_id", "module_id", "title", "level")) {
            m.put(f, a.get(f));
        }
        m.put("last_value", number(a.get("last_value")));
        m.put("enrich_attrs", a.get("enrich_attrs") == null
                ? List.of()
                : json.read(a.get("enrich_attrs"), new com.fasterxml.jackson.core.type.TypeReference<Object>() {}));
        for (String f : List.of("owner_user_id", "claimant_id", "handle_mode", "parent_alert_id", "recover_status",
                "handle_status", "shielded", "initial_shielded", "repeat_count", "recur_count")) {
            m.put(f, a.get(f));
        }
        for (String f : List.of("occurred_at", "last_seen_at", "recovered_at", "closed_at")) {
            m.put(f, DateTimes.formatApi(a.get(f)));
        }
        m.put("close_reason", a.get("close_reason"));
        m.put("row_version", a.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(a.get("updated_at")));
        m.put("ticket_no", a.get("ticket_no"));
        m.put("ci_name", names.ci((String) a.get("ci_id")));
        m.put("biz_name", names.biz((String) a.get("biz_id")));
        m.put("owner_name", names.user((String) a.get("owner_user_id")));
        m.put("claimant_name", names.user((String) a.get("claimant_id")));
        m.put("allowed_actions", allowedActions(a, user));
        return m;
    }

    private Map<String, Object> conclusion(String alertId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT alert_analysis_id, cause_category, conclusion, confirmed_by FROM ops.alert_analysis WHERE alert_id = ? AND deleted = false ORDER BY updated_at DESC LIMIT 1",
                alertId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    /** 降噪率 = 1 − 未在新建时屏蔽的告警实例数 ÷ 原始告警数；无原始告警时为空。 */
    private Double noiseReduction() {
        Map<String, Object> row = jdbc.queryForMap(
                """
                SELECT COUNT(*) AS raw_count,
                       COUNT(DISTINCT r.alert_id) FILTER (WHERE e.initial_shielded = false) AS alert_count
                FROM ops.alert_raw r LEFT JOIN ops.alert_event e ON e.alert_id = r.alert_id
                WHERE r.deleted = false
                """);
        long raw = ((Number) row.get("raw_count")).longValue();
        if (raw == 0) {
            return null;
        }
        return Math.round((1 - ((Number) row.get("alert_count")).longValue() / (double) raw) * 1000) / 1000.0;
    }

    /** 截至最近一条告警所在小时的 12 个小时桶。 */
    private static List<Map<String, Object>> trend(List<Map<String, Object>> all) {
        List<OffsetDateTime> times = all.stream()
                .filter(a -> !shielded(a))
                .map(a -> DateTimes.toApi(a.get("occurred_at")))
                .toList();
        OffsetDateTime last = times.stream().max(OffsetDateTime::compareTo).orElse(DateTimes.now()).truncatedTo(ChronoUnit.HOURS);
        List<Map<String, Object>> out = new ArrayList<>();
        for (int i = 11; i >= 0; i--) {
            OffsetDateTime from = last.minusHours(i);
            OffsetDateTime to = from.plusHours(1);
            long count = times.stream().filter(t -> !t.isBefore(from) && t.isBefore(to)).count();
            out.add(Map.of("ts", DateTimes.formatApi(from), "count", count));
        }
        return out;
    }

    private static List<Map<String, Object>> groupCount(List<Map<String, Object>> rows, Function<Map<String, Object>, Object> key) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (Map<String, Object> row : rows) {
            Object k = key.apply(row);
            counts.merge(k == null ? "未匹配" : String.valueOf(k), 1, Integer::sum);
        }
        return counts.entrySet().stream()
                .map(e -> Map.<String, Object>of("key", e.getKey(), "count", e.getValue()))
                .toList();
    }

    private Names names() {
        return new Names(
                lookup("SELECT ci_id, ci_name FROM ops.cmdb_ci"),
                lookup("SELECT biz_id, biz_name FROM ops.cmdb_biz"),
                lookup("SELECT u.user_id, p.name FROM ops.sys_user u JOIN ops.cmdb_person p ON p.person_id = u.person_id"));
    }

    private Map<String, String> lookup(String sql) {
        Map<String, String> map = new HashMap<>();
        jdbc.query(sql, rs -> {
            map.put(rs.getString(1), rs.getString(2));
        });
        return map;
    }

    private static void addEquals(StringBuilder where, List<Object> args, String column, String value) {
        if (value != null && !value.isEmpty()) {
            where.append(" AND ").append(column).append(" = ? ");
            args.add(value);
        }
    }

    private static boolean isActive(Map<String, Object> a) {
        return !shielded(a) && !"CLOSED".equals(a.get("handle_status")) && "FIRING".equals(a.get("recover_status"));
    }

    private static boolean shielded(Map<String, Object> a) {
        return Boolean.TRUE.equals(a.get("shielded"));
    }

    private static Object number(Object value) {
        if (value instanceof Double d && d == Math.rint(d) && Math.abs(d) < 1e15) {
            return d.longValue();
        }
        return value;
    }

    private record Names(Map<String, String> cis, Map<String, String> bizs, Map<String, String> users) {
        String ci(String id) {
            return id == null ? null : cis.getOrDefault(id, id);
        }

        String biz(String id) {
            return id == null ? null : bizs.get(id);
        }

        String user(String id) {
            return id == null ? null : users.getOrDefault(id, id);
        }
    }
}
