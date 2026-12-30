package com.centralops.mon;

import com.centralops.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MonPolicyService {
    private static final Set<String> SORT = Set.of("policy_id", "policy_name", "updated_at");
    private static final Set<String> OPS = Set.of(">", "≥", ">=", "<", "≤", "<=", "=", "≠", "!=");
    private static final Set<String> LEVELS = Set.of("CRITICAL", "MAJOR", "MINOR", "INFO");
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public MonPolicyService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String status, String sort) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "policy_id", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted=false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) { where.append(" AND lower(policy_name) LIKE ? "); args.add("%"+keyword.trim().toLowerCase()+"%"); }
        if (status != null && !status.isBlank()) { where.append(" AND status=? "); args.add(status); }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_policy"+where, Integer.class, args.toArray());
        args.add(size); args.add((p-1)*size);
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT * FROM ops.mon_policy"+where+" ORDER BY "+ss.field()+" "+ss.dir()+", policy_id LIMIT ? OFFSET ?", args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total==null?0:total, p, size);
    }

    public Map<String, Object> get(String id) { return out(require(id)); }

    public Map<String, Object> estimate(Map<String, Object> body) {
        if (!(body.get("config") instanceof Map)) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        String ci = String.valueOf(body.get("ci_id"));
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.cmdb_host WHERE ci_id=? AND deleted=false", Integer.class, ci);
        if (n==null || n<1) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        List<Map<String,Object>> series = new ArrayList<>();
        for (int i=0;i<30;i++) series.add(Map.of("ts", i, "value", 60 + (i % 7) * 5));
        return Map.of("series", series, "estimated", 2);
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body);
        String name = str(body.get("policy_name")).trim();
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_policy WHERE policy_name=? AND deleted=false", Integer.class, name);
        if (dup!=null && dup>0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        String id = seq.nextId("POL", "mon_policy", 6);
        String status = body.get("status")==null ? "ENABLED" : String.valueOf(body.get("status"));
        jdbc.update("""
            INSERT INTO ops.mon_policy (policy_id, space_id, policy_version, metric_code, policy_name, policy_type, task_ids, obj_model, targets,
            recover_cond, active_time, notify, status, reset_epoch, created_by, updated_by)
            VALUES (?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """, id, body.get("space_id"), body.get("metric_code"), name, body.get("policy_type"), json.jsonb(body.get("task_ids")),
            body.get("obj_model"), json.jsonb(body.get("targets")),
            json.jsonb(body.getOrDefault("recover_cond", Map.of("consecutive", 3))),
            json.jsonb(body.getOrDefault("active_time", Map.of("kind", "ALL_DAY"))),
            json.jsonb(body.getOrDefault("notify", Map.of("target", "CMDB_OWNER"))),
            status, user.resetEpoch(), user.userId(), user.userId());
        saveRules(id, body.get("conditions"), user);
        return get(id);
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> pol = require(id);
        int rv = intVal(body.get("row_version"), -1);
        if (rv != ((Number)pol.get("row_version")).intValue()) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        Map<String,Object> merged = new LinkedHashMap<>(out(pol));
        merged.putAll(body);
        validate(merged);
        jdbc.update("""
            UPDATE ops.mon_policy SET policy_name=?, policy_type=?, task_ids=?, obj_model=?, targets=?, space_id=?, metric_code=?,
            recover_cond=?, active_time=?, notify=?, policy_version=policy_version+1, updated_by=?, updated_at=?, row_version=row_version+1
            WHERE policy_id=? AND row_version=?
            """, str(merged.get("policy_name")).trim(), merged.get("policy_type"), json.jsonb(merged.get("task_ids")),
            merged.get("obj_model"), json.jsonb(merged.get("targets")), merged.get("space_id"), merged.get("metric_code"),
            json.jsonb(merged.get("recover_cond")), json.jsonb(merged.get("active_time")), json.jsonb(merged.get("notify")),
            user.userId(), DateTimes.now(), id, rv);
        jdbc.update("DELETE FROM ops.mon_policy_rule WHERE policy_id=?", id);
        saveRules(id, merged.get("conditions"), user);
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        require(id);
        jdbc.update("UPDATE ops.mon_policy SET deleted=true, updated_by=?, updated_at=?, row_version=row_version+1 WHERE policy_id=?", user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> setStatus(String id, String want, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> pol = require(id);
        int rv = intVal(body.get("row_version"), -1);
        if (rv != ((Number)pol.get("row_version")).intValue()) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        if (want.equals(pol.get("status"))) throw new ApiException(ErrorCode.STATE_CONFLICT);
        jdbc.update("UPDATE ops.mon_policy SET status=?, updated_by=?, updated_at=?, row_version=row_version+1 WHERE policy_id=? AND row_version=?",
            want, user.userId(), DateTimes.now(), id, rv);
        Integer newRv = jdbc.queryForObject("SELECT row_version FROM ops.mon_policy WHERE policy_id=?", Integer.class, id);
        return Map.of("id", id, "status", want, "row_version", newRv);
    }

    private void saveRules(String id, Object conditions, UserPrincipal user) {
        if (!(conditions instanceof List<?> list)) return;
        for (Object o : list) {
            @SuppressWarnings("unchecked") Map<String,Object> c = (Map<String,Object>) o;
            jdbc.update("INSERT INTO ops.mon_policy_rule (policy_id, level, operator, threshold, consecutive, reset_epoch, created_by, updated_by) VALUES (?,?,?,?,?,?,?,?)",
                id, c.get("level"), c.get("operator"), c.get("threshold"), c.get("consecutive"), user.resetEpoch(), user.userId(), user.userId());
        }
    }

    private void validate(Map<String,Object> b) {
        if (str(b.get("policy_name"))==null) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!Set.of("THRESHOLD","STATE","NODATA").contains(String.valueOf(b.get("policy_type")))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!(b.get("task_ids") instanceof List<?> tids) || tids.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        for (Object tid : tids) {
            Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_task WHERE task_id=? AND deleted=false", Integer.class, String.valueOf(tid));
            if (n==null || n<1) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (!Set.of("HOST","CARD").contains(String.valueOf(b.get("obj_model")))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!(b.get("targets") instanceof List<?> tg) || tg.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (str(b.get("space_id"))==null) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!"NODATA".equals(String.valueOf(b.get("policy_type")))) {
            String code = str(b.get("metric_code"));
            List<Map<String,Object>> metrics = jdbc.queryForList("SELECT * FROM ops.mon_metric WHERE metric_code=? AND deleted=false", code);
            if (metrics.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
            if (!String.valueOf(b.get("obj_model")).equals(metrics.getFirst().get("obj_model"))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
            if (!(b.get("conditions") instanceof List<?> cs) || cs.isEmpty() || cs.size()>4) throw new ApiException(ErrorCode.VALIDATION_FAILED);
            Set<String> levels = new HashSet<>();
            for (Object o : cs) {
                if (!(o instanceof Map<?,?> c)) throw new ApiException(ErrorCode.VALIDATION_FAILED);
                if (!OPS.contains(String.valueOf(c.get("operator")))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
                if (!(c.get("threshold") instanceof Number)) throw new ApiException(ErrorCode.VALIDATION_FAILED);
                if (!(c.get("consecutive") instanceof Number n) || n.intValue()<1) throw new ApiException(ErrorCode.VALIDATION_FAILED);
                String level = String.valueOf(c.get("level"));
                if (!LEVELS.contains(level) || !levels.add(level)) throw new ApiException(ErrorCode.VALIDATION_FAILED);
            }
        }
        if (b.get("status")!=null && !Set.of("ENABLED","DISABLED").contains(String.valueOf(b.get("status")))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
    }

    private Map<String,Object> out(Map<String,Object> pol) {
        String id = (String) pol.get("policy_id");
        List<Map<String,Object>> conditions = jdbc.queryForList(
            "SELECT operator, threshold, consecutive, level FROM ops.mon_policy_rule WHERE policy_id=? AND deleted=false", id);
        List<Map<String,Object>> condOut = new ArrayList<>();
        for (Map<String,Object> c : conditions) {
            Map<String,Object> m = new LinkedHashMap<>();
            m.put("operator", c.get("operator"));
            m.put("threshold", ((Number)c.get("threshold")).doubleValue());
            m.put("consecutive", ((Number)c.get("consecutive")).intValue());
            m.put("level", c.get("level"));
            condOut.add(m);
        }
        List<String> taskIds = json.stringList(pol.get("task_ids"));
        Map<String,Object> out = new LinkedHashMap<>();
        out.put("policy_id", id);
        out.put("space_id", pol.get("space_id"));
        out.put("policy_version", ((Number)pol.get("policy_version")).intValue());
        out.put("metric_code", pol.get("metric_code"));
        out.put("policy_name", pol.get("policy_name"));
        out.put("policy_type", pol.get("policy_type"));
        out.put("task_ids", taskIds);
        out.put("obj_model", pol.get("obj_model"));
        out.put("targets", json.stringList(pol.get("targets")));
        out.put("recover_cond", json.map(pol.get("recover_cond")));
        out.put("active_time", json.map(pol.get("active_time")));
        out.put("notify", json.map(pol.get("notify")));
        out.put("status", pol.get("status"));
        out.put("row_version", ((Number)pol.get("row_version")).intValue());
        out.put("updated_at", DateTimes.formatApi(pol.get("updated_at")));
        out.put("conditions", condOut);
        out.put("sources", taskIds);
        return out;
    }

    private Map<String,Object> require(String id) {
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT * FROM ops.mon_policy WHERE policy_id=? AND deleted=false", id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private static String str(Object v){ if(v==null)return null; String s=String.valueOf(v).trim(); return s.isEmpty()?null:s; }
    private static int intVal(Object v,int d){ return v instanceof Number n ? n.intValue() : d; }
}
