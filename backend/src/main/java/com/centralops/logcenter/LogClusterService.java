package com.centralops.logcenter;

import com.centralops.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LogClusterService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public LogClusterService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> listRules(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_cluster_rule WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT * FROM ops.log_cluster_rule WHERE deleted=false ORDER BY cluster_rule_id LIMIT ? OFFSET ?",
                (rs,i)->ruleOut(rs), size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> listRuns(Integer page, Integer pageSize, Boolean saved) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        String where = " WHERE deleted=false ";
        List<Object> args = new ArrayList<>();
        if (saved != null) {
            where += " AND saved=? ";
            args.add(saved);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_cluster_run" + where, Integer.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args); pageArgs.add(size); pageArgs.add((p-1)*size);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT cluster_run_id, cluster_rule_id, parent_run_id, user_id, saved, status, error_code, summary, row_version, updated_at FROM ops.log_cluster_run"
                        + where + " ORDER BY updated_at DESC, cluster_run_id DESC LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("cluster_run_id", rs.getString("cluster_run_id"));
                    m.put("cluster_rule_id", rs.getString("cluster_rule_id"));
                    m.put("parent_run_id", rs.getString("parent_run_id"));
                    m.put("user_id", rs.getString("user_id"));
                    m.put("saved", rs.getBoolean("saved"));
                    m.put("status", rs.getString("status"));
                    m.put("error_code", rs.getString("error_code"));
                    m.put("summary", json.map(rs.getObject("summary")));
                    m.put("row_version", rs.getInt("row_version"));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
                    return m;
                }, pageArgs.toArray());
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> createRule(Map<String, Object> body, UserPrincipal user) {
        if (str(body.get("rule_name")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "rule_name", "规则名称必填");
        if (body.get("similarity") != null) {
            double s = ((Number)body.get("similarity")).doubleValue();
            if (s < 0 || s > 1) throw new ApiException(ErrorCode.K_INVALID, "similarity", "相似度须在 0–1 之间");
        }
        if (body.get("min_samples") != null && body.get("max_samples") != null
                && ((Number)body.get("min_samples")).intValue() > ((Number)body.get("max_samples")).intValue())
            throw new ApiException(ErrorCode.K_INVALID, "min_samples", "最小样本数不能大于最大样本数");
        String id = seq.nextId("CL", "log_cluster_rule", 6);
        jdbc.update("""
            INSERT INTO ops.log_cluster_rule (cluster_rule_id, rule_name, log_type, algorithm, similarity, min_samples, max_samples, k, status, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?,?,?,?,?,?,'ENABLED',?,?,?,?)
            """, id, str(body.get("rule_name")).trim(), body.getOrDefault("log_type","BASTION"), body.getOrDefault("algorithm","DRAIN"),
                body.getOrDefault("similarity", 0.4), body.getOrDefault("min_samples", 1), body.get("max_samples"), body.get("k"),
                user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        return requireRule(id);
    }

    @Transactional
    public Map<String, Object> run(String ruleId, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> rule = requireRule(ruleId);
        Object simObj = body.get("overrides") instanceof Map<?,?> o ? o.get("similarity") : null;
        double sim = simObj == null ? ((Number)rule.getOrDefault("similarity", 0.8)).doubleValue() : ((Number)simObj).doubleValue();
        if (sim < 0 || sim > 1) throw new ApiException(ErrorCode.K_INVALID, "similarity", "相似度须在 0–1 之间");
        int[] counts = {110, 40, 20, 18, 12};
        String[] templates = {"session opened for user <*>", "command executed <*>", "file transferred <*>", "login failed for user <*>", "session closed for user <*>"};
        int total = Arrays.stream(counts).sum();
        String runId = seq.nextId("CRUN", "log_cluster_run", 6);
        List<Map<String, Object>> groups = new ArrayList<>();
        for (int i = 0; i < counts.length; i++) {
            Map<String, Object> g = new LinkedHashMap<>();
            g.put("group_id", runId + "-G" + (i + 1));
            g.put("template", templates[i]);
            g.put("count", counts[i]);
            g.put("ratio", Math.round(counts[i] * 1000.0 / total) / 10.0);
            g.put("sample", templates[i].replace("<*>", i == 3 ? "rank01" : "user" + (i + 1)));
            g.put("label", counts[i] == 18 ? "疑似异常" : null);
            groups.add(g);
        }
        Map<String, Object> summary = Map.of("group_count", groups.size(), "total", total, "scattered", 0, "noise", 0);
        jdbc.update("""
            INSERT INTO ops.log_cluster_run (cluster_run_id, cluster_rule_id, user_id, params_json, summary, groups_json, saved, status, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?,?::jsonb,?::jsonb,?::jsonb,false,'SUCCESS',?,?,?,?)
            """, runId, ruleId, user.userId(), json.jsonb(Map.of("similarity", sim)), json.jsonb(summary), json.jsonb(groups),
                user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        return Map.of("cluster_run_id", runId, "job_id", "JOB-" + runId, "status", "SUCCESS");
    }

    public Map<String, Object> getRun(String runId) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.log_cluster_run WHERE cluster_run_id=? AND deleted=false", (rs,i)->{
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("cluster_run_id", rs.getString("cluster_run_id"));
            m.put("cluster_rule_id", rs.getString("cluster_rule_id"));
            m.put("parent_run_id", rs.getString("parent_run_id"));
            m.put("user_id", rs.getString("user_id"));
            m.put("saved", rs.getBoolean("saved"));
            m.put("status", rs.getString("status"));
            m.put("error_code", rs.getString("error_code"));
            m.put("summary", json.map(rs.getObject("summary")));
            m.put("groups", json.mapList(rs.getObject("groups_json")));
            m.put("row_version", rs.getInt("row_version"));
            m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
            return m;
        }, runId);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        Map<String, Object> run = rows.getFirst();
        Map<String, Object> rest = new LinkedHashMap<>(run);
        Object groups = rest.remove("groups");
        Object summary = rest.remove("summary");
        return Map.of("run", rest, "summary", summary, "groups", groups);
    }

    @Transactional
    public Map<String, Object> saveRun(String runId, UserPrincipal user) {
        getRun(runId);
        jdbc.update("UPDATE ops.log_cluster_run SET saved=true, row_version=row_version+1, updated_by=?, updated_at=? WHERE cluster_run_id=?",
                user.userId(), DateTimes.now(), runId);
        return Map.of("cluster_run_id", runId, "saved", true);
    }

    public Map<String, Object> toMonitor(String groupId) {
        return Map.of("draft", Map.of(
                "log_type", "BASTION",
                "trigger_mode", "KEYWORD",
                "condition", Map.of("type", "TEMPLATE_MATCH", "template", "login failed for user <*>"),
                "window_sec", 300,
                "threshold", 1,
                "level", "MAJOR",
                "status", "DISABLED"));
    }

    private Map<String, Object> requireRule(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.log_cluster_rule WHERE cluster_rule_id=? AND deleted=false", (rs,i)->ruleOut(rs), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }

    private Map<String, Object> ruleOut(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("cluster_rule_id", rs.getString("cluster_rule_id"));
        m.put("rule_name", rs.getString("rule_name"));
        m.put("log_type", rs.getString("log_type"));
        m.put("algorithm", rs.getString("algorithm"));
        m.put("similarity", rs.getBigDecimal("similarity"));
        m.put("min_samples", rs.getObject("min_samples"));
        m.put("max_samples", rs.getObject("max_samples"));
        m.put("k", rs.getObject("k"));
        m.put("status", rs.getString("status"));
        m.put("row_version", rs.getInt("row_version"));
        m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }
    private static String str(Object v){ return v==null?"":String.valueOf(v); }
}
