package com.centralops.logcenter;

import com.centralops.common.*;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LogMonitorService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final LogSearchService search;
    private final AuditService audits;

    public LogMonitorService(
            JdbcTemplate jdbc, JsonSupport json, SeqSupport seq, LogSearchService search, AuditService audits) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.search = search;
        this.audits = audits;
    }

    public Map<String, Object> listDashboards(Integer page, Integer pageSize) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.log_dashboard WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT * FROM ops.log_dashboard WHERE deleted=false ORDER BY dashboard_id LIMIT ? OFFSET ?",
                (rs, i) -> outDashboard(rs),
                size,
                (p - 1) * size);
        return PageSupport.pageData(items, total == null ? 0 : total, p, size);
    }

    @Transactional
    public Map<String, Object> createDashboard(
            Map<String, Object> body, UserPrincipal user, HttpServletRequest request) {
        String name = str(body.get("dashboard_name"));
        if (name.isBlank()) {
            name = str(body.get("dash_name"));
        }
        if (name.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "dashboard_name", "仪表盘名称必填");
        }
        name = name.trim();
        Integer dup = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.log_dashboard
                WHERE deleted=false AND owner_user_id=? AND dashboard_name=?
                """,
                Integer.class,
                user.userId(),
                name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        Object panelsRaw = body.get("panels");
        List<?> panels = panelsRaw instanceof List<?> list ? list : List.of();
        boolean shared = Boolean.TRUE.equals(body.get("shared"))
                || "ALL".equals(str(body.get("share_scope")))
                || "GROUP".equals(str(body.get("share_scope")));
        String shareScope = notBlank(body.get("share_scope")) ? str(body.get("share_scope")) : (shared ? "ALL" : "PRIVATE");
        String id = seq.nextId("LD", "log_dash", 6);
        jdbc.update(
                """
                INSERT INTO ops.log_dashboard (
                  dashboard_id, dashboard_name, owner_user_id, shared, panels, share_scope,
                  created_by, updated_by, reset_epoch, updated_at)
                VALUES (?,?,?,?,?::jsonb,?,?,?,?,?)
                """,
                id,
                name,
                user.userId(),
                shared,
                json.jsonb(panels),
                shareScope,
                user.userId(),
                user.userId(),
                user.resetEpoch(),
                DateTimes.now());
        audits.success(user, "LOG_DASHBOARD", id, "CREATE", Map.of("dashboard_name", name), request);
        return requireDashboard(id);
    }

    private Map<String, Object> requireDashboard(String id) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT * FROM ops.log_dashboard WHERE dashboard_id=? AND deleted=false",
                (rs, i) -> outDashboard(rs),
                id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> outDashboard(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("dashboard_id", rs.getString("dashboard_id"));
        m.put("dashboard_name", rs.getString("dashboard_name"));
        m.put("dash_name", rs.getString("dashboard_name"));
        m.put("owner_user_id", rs.getString("owner_user_id"));
        m.put("owner", rs.getString("owner_user_id"));
        m.put("shared", rs.getBoolean("shared"));
        m.put("share_scope", rs.getString("share_scope"));
        m.put("panels", json.mapList(rs.getObject("panels")));
        m.put("row_version", rs.getInt("row_version"));
        m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        m.put("editable", true);
        return m;
    }

    public Map<String, Object> listRules(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_monitor_rule WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT * FROM ops.log_monitor_rule WHERE deleted=false ORDER BY mon_no LIMIT ? OFFSET ?",
                (rs,i)->outRule(rs), size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> createRule(Map<String, Object> body, UserPrincipal user) {
        List<Map<String, Object>> errors = validateMon(body);
        if (!errors.isEmpty()) {
            boolean cond = errors.stream().anyMatch(e -> "COND_EMPTY".equals(e.get("code")));
            Map<String, Object> first = errors.getFirst();
            throw new ApiException(cond ? ErrorCode.COND_EMPTY : ErrorCode.VALIDATION_FAILED, str(first.get("field")), str(first.get("msg")));
        }
        String name = str(body.get("mon_name")).trim();
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_monitor_rule WHERE deleted=false AND mon_name=?", Integer.class, name);
        if (dup != null && dup > 0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        String id = seq.nextId("LM", "log_mon", 6);
        String status = body.get("status") == null ? "DISABLED" : str(body.get("status"));
        jdbc.update("""
            INSERT INTO ops.log_monitor_rule (mon_no, mon_name, log_type, condition, trigger_mode, aggregate, agg_field, operator, threshold,
              window_sec, group_by, level, status, remark, silence_min, notify_to, hits_24h, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?,?::jsonb,?,?,?,?,?,?,?::jsonb,?,?,?,?,?::jsonb,0,?,?,?,?)
            """, id, name, body.get("log_type"), json.jsonb(body.get("condition")), body.get("trigger_mode"),
                body.get("aggregate"), body.get("agg_field"), body.get("operator"), body.get("threshold"),
                body.get("window_sec"), json.jsonb(body.getOrDefault("group_by", List.of())), body.get("level"), status,
                body.get("remark"), body.get("silence_min") == null ? 10 : ((Number)body.get("silence_min")).intValue(),
                json.jsonb(body.getOrDefault("notify_to", List.of())), user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        return requireRule(id);
    }

    @Transactional
    public Map<String, Object> setRuleStatus(String id, boolean enable, UserPrincipal user) {
        requireRule(id);
        jdbc.update("UPDATE ops.log_monitor_rule SET status=?, row_version=row_version+1, updated_by=?, updated_at=? WHERE mon_no=?",
                enable ? "ENABLED" : "DISABLED", user.userId(), DateTimes.now(), id);
        Map<String, Object> out = requireRule(id);
        return Map.of("id", id, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    @Transactional
    public Map<String, Object> deleteRule(String id, UserPrincipal user) {
        requireRule(id);
        jdbc.update("UPDATE ops.log_monitor_rule SET deleted=true, updated_by=?, updated_at=?, row_version=row_version+1 WHERE mon_no=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    public Map<String, Object> listAlerts(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_alert WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT * FROM ops.log_alert WHERE deleted=false ORDER BY occurred_at DESC LIMIT ? OFFSET ?",
                (rs,i)->outAlert(rs), size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> alertLogs(String alertId) {
        List<Map<String, Object>> alerts = jdbc.query("SELECT * FROM ops.log_alert WHERE alert_id=? AND deleted=false", (rs,i)->outAlert(rs), alertId);
        if (alerts.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        Map<String, Object> a = alerts.getFirst();
        List<String> logIds = json.stringList(a.get("log_ids"));
        List<Map<String, Object>> rows = new ArrayList<>();
        if (!logIds.isEmpty()) {
            for (String lid : logIds) {
                List<Map<String, Object>> found = search.filterLogs(Map.of(), Map.of()).stream().filter(r -> lid.equals(r.get("log_id"))).toList();
                rows.addAll(found);
            }
        }
        if (rows.isEmpty()) {
            Map<String, Object> f = new LinkedHashMap<>();
            if (a.get("ci_id") != null) f.put("ci_id", a.get("ci_id"));
            rows = search.filterLogs(f, Map.of());
            if (notBlank(a.get("group_key"))) {
                rows = rows.stream().filter(r -> str(a.get("group_key")).equals(str(r.get("account_plain")))).toList();
            }
        }
        List<Map<String, Object>> view = rows.stream().map(r -> search.queryMask(r, false)).toList();
        return Map.of("rows", view, "total", view.size());
    }

    public Map<String, Object> queryDashboard(String id, Map<String, Object> body) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_dashboard WHERE dashboard_id=? AND deleted=false", Integer.class, id);
        if (n == null || n < 1) throw new ApiException(ErrorCode.NOT_FOUND);
        Map<String, Object> filter = new LinkedHashMap<>();
        filter.put("log_type", "BASTION");
        if (body.get("filter") instanceof Map<?,?> m) filter.putAll((Map<String,Object>)m);
        Map<String, Object> range = Map.of();
        if (body.get("time_range") instanceof Map<?,?> tr && notBlank(((Map<?,?>)tr).get("from"))) range = (Map<String,Object>)tr;
        List<Map<String, Object>> scoped = search.filterLogs(filter, range);
        Map<String, Integer> trend = new LinkedHashMap<>();
        Map<String, Integer> levelMap = new LinkedHashMap<>();
        Map<String, Integer> rank = new LinkedHashMap<>();
        for (Map<String, Object> r : scoped) {
            String t = str(r.get("log_time"));
            String tk = t.length() >= 16 ? t.substring(0, 16) : t;
            trend.put(tk, trend.getOrDefault(tk, 0) + 1);
            String lv = str(r.get("level"));
            levelMap.put(lv, levelMap.getOrDefault(lv, 0) + 1);
            if ("login".equals(str(r.get("action"))) && "failed".equals(str(r.get("result")))) {
                String acc = str(r.get("account_plain"));
                rank.put(acc, rank.getOrDefault(acc, 0) + 1);
            }
        }
        int error = levelMap.getOrDefault("ERROR", 0) + levelMap.getOrDefault("FATAL", 0);
        Integer firing = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_alert WHERE deleted=false AND recover_status='FIRING'", Integer.class);
        List<Map<String, Object>> panels = List.of(
                Map.of("panel_id","P1","title","日志量趋势","value", scoped.size(), "series", trend.entrySet().stream().map(e->Map.of("time",e.getKey(),"count",e.getValue())).toList()),
                Map.of("panel_id","P2","title","级别分布","value", error, "series", levelMap.entrySet().stream().map(e->Map.of("level",e.getKey(),"count",e.getValue())).toList(), "error_count", error),
                Map.of("panel_id","P3","title","失败登录排行","value", rank.size(), "series", rank.entrySet().stream().sorted((a,b)->Integer.compare(b.getValue(),a.getValue())).map(e->Map.of("account",e.getKey(),"count",e.getValue())).toList()),
                Map.of("panel_id","P4","title","活动日志告警","value", firing==null?0:firing, "series", List.of())
        );
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stat_cutoff", DateTimes.formatApi(DateTimes.now()));
        out.put("panels", panels);
        out.put("total", scoped.size());
        out.put("error_count", error);
        return out;
    }

    private List<Map<String, Object>> validateMon(Map<String, Object> b) {
        List<Map<String, Object>> errors = new ArrayList<>();
        if (str(b.get("mon_name")).isBlank()) errors.add(Map.of("code","VALIDATION_FAILED","field","mon_name","msg","监控规则名称必填"));
        if (!LogValues.LOG_TYPES.contains(str(b.get("log_type")))) errors.add(Map.of("code","VALIDATION_FAILED","field","log_type","msg","日志类型不在允许范围内"));
        if (!Set.of("KEYWORD","METRIC").contains(str(b.get("trigger_mode")))) errors.add(Map.of("code","VALIDATION_FAILED","field","trigger_mode","msg","触发方式不在允许范围内"));
        Object c = b.get("condition");
        boolean hasCond = c instanceof Map<?,?> m && m.values().stream().anyMatch(v -> v != null && !String.valueOf(v).isBlank());
        if (!hasCond) errors.add(Map.of("code","COND_EMPTY","field","condition","msg","至少填写一项有效条件"));
        if ("METRIC".equals(str(b.get("trigger_mode")))) {
            if (!Set.of("COUNT","DISTINCT","RATIO").contains(str(b.get("aggregate")))) errors.add(Map.of("code","VALIDATION_FAILED","field","aggregate","msg","统计方式不在允许范围内"));
            if (!Set.of(">","<",">=","<=","=").contains(str(b.get("operator")))) errors.add(Map.of("code","VALIDATION_FAILED","field","operator","msg","比较运算不在允许范围内"));
            if (!(b.get("threshold") instanceof Number) || ((Number)b.get("threshold")).doubleValue() < 0)
                errors.add(Map.of("code","VALIDATION_FAILED","field","threshold","msg","阈值须为非负数"));
            if (!(b.get("window_sec") instanceof Number n) || n.intValue() < 60 || n.intValue() > 86400)
                errors.add(Map.of("code","VALIDATION_FAILED","field","window_sec","msg","统计窗口须为 60–86400 秒"));
        }
        if (!LogValues.LEVELS.contains(str(b.get("level")))) errors.add(Map.of("code","VALIDATION_FAILED","field","level","msg","告警级别不在允许范围内"));
        if (b.get("status") != null && !Set.of("ENABLED","DISABLED").contains(str(b.get("status"))))
            errors.add(Map.of("code","VALIDATION_FAILED","field","status","msg","规则状态不在允许范围内"));
        return errors;
    }

    private Map<String, Object> requireRule(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.log_monitor_rule WHERE mon_no=? AND deleted=false", (rs,i)->outRule(rs), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }

    private Map<String, Object> outRule(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("mon_no", rs.getString("mon_no")); m.put("mon_name", rs.getString("mon_name"));
        m.put("log_type", rs.getString("log_type")); m.put("condition", json.map(rs.getObject("condition")));
        m.put("trigger_mode", rs.getString("trigger_mode")); m.put("aggregate", rs.getString("aggregate"));
        m.put("agg_field", rs.getString("agg_field")); m.put("operator", rs.getString("operator"));
        m.put("threshold", rs.getObject("threshold")); m.put("window_sec", rs.getObject("window_sec"));
        m.put("group_by", json.stringList(rs.getObject("group_by"))); m.put("level", rs.getString("level"));
        m.put("status", rs.getString("status")); m.put("remark", rs.getString("remark"));
        m.put("silence_min", rs.getInt("silence_min")); m.put("notify_to", json.stringList(rs.getObject("notify_to")));
        m.put("hits_24h", rs.getInt("hits_24h")); m.put("row_version", rs.getInt("row_version"));
        m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }

    private Map<String, Object> outAlert(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("alert_id", rs.getString("alert_id")); m.put("source", rs.getString("source"));
        m.put("rule_id", rs.getString("rule_id")); m.put("rule_name", rs.getString("rule_name"));
        m.put("object_key", rs.getString("object_key")); m.put("group_key", rs.getString("group_key"));
        m.put("ci_id", rs.getString("ci_id")); m.put("host_name", rs.getString("host_name"));
        m.put("biz_id", rs.getString("biz_id")); m.put("title", rs.getString("title"));
        m.put("level", rs.getString("level")); m.put("owner_name", rs.getString("owner_name"));
        m.put("recover_status", rs.getString("recover_status")); m.put("handle_status", rs.getString("handle_status"));
        m.put("repeat_count", rs.getInt("repeat_count"));
        m.put("occurred_at", DateTimes.formatApi(rs.getObject("occurred_at")));
        m.put("last_seen_at", DateTimes.formatApi(rs.getObject("last_seen_at")));
        m.put("log_ids", json.stringList(rs.getObject("log_ids")));
        m.put("row_version", rs.getInt("row_version"));
        m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }
    private static boolean notBlank(Object v){ return v!=null && !String.valueOf(v).isBlank(); }
    private static String str(Object v){ return v==null?"":String.valueOf(v); }
}
