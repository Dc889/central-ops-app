package com.centralops.mon;

import com.centralops.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MonTaskService {
    private static final Set<String> SORT = Set.of("task_id", "task_name", "updated_at");
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public MonTaskService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> stats() {
        List<Map<String,Object>> tasks = jdbc.queryForList("SELECT * FROM ops.mon_task WHERE deleted=false");
        Set<String> covered = new HashSet<>();
        int failed = 0;
        for (Map<String,Object> t : tasks) {
            String st = (String) t.get("deploy_status");
            if ("FAILED".equals(st) || "PARTIAL".equals(st)) failed++;
            if ("SUCCESS".equals(st) || "PARTIAL".equals(st)) {
                for (Map<String,Object> s : targets((String)t.get("task_id"))) {
                    if ("SUCCESS".equals(s.get("status"))) covered.add((String)s.get("ci_id"));
                }
            }
        }
        Integer totalHosts = jdbc.queryForObject("SELECT COUNT(*) FROM ops.cmdb_host WHERE deleted=false", Integer.class);
        Map<String,Object> out = new LinkedHashMap<>();
        out.put("task_count", tasks.size());
        out.put("covered", covered.size());
        out.put("coverage", totalHosts==null||totalHosts==0 ? null : Math.round(covered.size()*1000.0/totalHosts)/1000.0);
        out.put("failed", failed);
        return out;
    }

    public Map<String, Object> hostDetail(String ciId) {
        List<Map<String,Object>> hosts = jdbc.queryForList(
            "SELECT h.ci_id, c.ci_name, h.device_model, h.run_status FROM ops.cmdb_host h JOIN ops.cmdb_ci c ON c.ci_id=h.ci_id WHERE h.ci_id=? AND h.deleted=false", ciId);
        if (hosts.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        Map<String,Object> h = hosts.getFirst();
        List<Map<String,Object>> taskRows = jdbc.queryForList("SELECT * FROM ops.mon_task WHERE deleted=false");
        List<Map<String,Object>> tg = new ArrayList<>();
        for (Map<String,Object> t : taskRows) {
            List<String> targets = json.stringList(t.get("targets"));
            if (!targets.contains(ciId)) continue;
            Map<String,Object> state = targetState((String)t.get("task_id"), ciId);
            Map<String,Object> item = new LinkedHashMap<>();
            item.put("task_id", t.get("task_id"));
            item.put("task_name", t.get("task_name"));
            item.put("plugin_id", t.get("plugin_id"));
            item.put("plugin_version", t.get("plugin_version"));
            item.putAll(state);
            tg.add(item);
        }
        Map<String,Object> out = new LinkedHashMap<>();
        out.put("host", Map.of("ci_id", h.get("ci_id"), "ci_name", h.get("ci_name"), "device_model", h.get("device_model"), "run_status", h.get("run_status")));
        out.put("latest", List.of());
        out.put("targets", tg);
        return out;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String deployStatus, String sort) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "task_id", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted=false ");
        List<Object> args = new ArrayList<>();
        if (keyword!=null && !keyword.isBlank()) { where.append(" AND lower(task_name) LIKE ? "); args.add("%"+keyword.trim().toLowerCase()+"%"); }
        if (deployStatus!=null && !deployStatus.isBlank()) { where.append(" AND deploy_status=? "); args.add(deployStatus); }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_task"+where, Integer.class, args.toArray());
        args.add(size); args.add((p-1)*size);
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT * FROM ops.mon_task"+where+" ORDER BY "+ss.field()+" "+ss.dir()+", task_id LIMIT ? OFFSET ?", args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total==null?0:total, p, size);
    }

    public Map<String, Object> get(String id) { return out(require(id)); }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body);
        String name = str(body.get("task_name")).trim();
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_task WHERE task_name=? AND deleted=false", Integer.class, name);
        if (dup!=null && dup>0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        String id = seq.nextId("TASK", "mon_task", 6);
        @SuppressWarnings("unchecked") List<String> targets = ((List<?>)body.get("targets")).stream().map(String::valueOf).distinct().toList();
        jdbc.update("""
            INSERT INTO ops.mon_task (task_id, plugin_id, plugin_version, deploy_status, task_name, obj_model, targets, interval_sec, params, reset_epoch, created_by, updated_by)
            VALUES (?,?,?,'NOT_DISPATCHED',?,?,?,?,?,?,?,?)
            """, id, body.get("plugin_id"), String.valueOf(body.get("plugin_version")), name, body.get("obj_model"),
                json.jsonb(targets), body.get("interval_sec"), json.jsonb(body.getOrDefault("params", Map.of())),
                user.resetEpoch(), user.userId(), user.userId());
        for (String ci : targets) {
            jdbc.update("""
                INSERT INTO ops.mon_task_target (task_id, ci_id, dispatch_batch, status, reset_epoch, created_by, updated_by)
                VALUES (?,?,0,'PENDING',?,?,?)
                """, id, ci, user.resetEpoch(), user.userId(), user.userId());
        }
        return get(id);
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> t = require(id);
        int rv = intVal(body.get("row_version"), -1);
        if (rv != ((Number)t.get("row_version")).intValue()) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        String st = (String) t.get("deploy_status");
        if (!"NOT_DISPATCHED".equals(st) && !"STOPPED".equals(st)) throw new ApiException(ErrorCode.STATE_CONFLICT);
        validate(body);
        @SuppressWarnings("unchecked") List<String> targets = ((List<?>)body.get("targets")).stream().map(String::valueOf).distinct().toList();
        jdbc.update("""
            UPDATE ops.mon_task SET task_name=?, plugin_id=?, plugin_version=?, obj_model=?, targets=?, interval_sec=?, params=?,
            updated_by=?, updated_at=?, row_version=row_version+1 WHERE task_id=? AND row_version=?
            """, str(body.get("task_name")).trim(), body.get("plugin_id"), String.valueOf(body.get("plugin_version")),
                body.get("obj_model"), json.jsonb(targets), body.get("interval_sec"),
                json.jsonb(body.getOrDefault("params", t.get("params"))), user.userId(), DateTimes.now(), id, rv);
        jdbc.update("DELETE FROM ops.mon_task_target WHERE task_id=?", id);
        for (String ci : targets) {
            jdbc.update("INSERT INTO ops.mon_task_target (task_id, ci_id, dispatch_batch, status, reset_epoch, created_by, updated_by) VALUES (?,?,0,'PENDING',?,?,?)",
                id, ci, user.resetEpoch(), user.userId(), user.userId());
        }
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        require(id);
        Integer used = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_policy WHERE deleted=false AND task_ids @> ?::jsonb", Integer.class, json.write(List.of(id)));
        if (used!=null && used>0) throw new ApiException(ErrorCode.IN_USE);
        jdbc.update("UPDATE ops.mon_task SET deleted=true, updated_by=?, updated_at=?, row_version=row_version+1 WHERE task_id=?", user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> dispatch(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> t = require(id);
        int rv = requireRv(body, t);
        String st = (String) t.get("deploy_status");
        if (!"NOT_DISPATCHED".equals(st) && !"STOPPED".equals(st)) throw new ApiException(ErrorCode.STATE_CONFLICT);
        List<String> models = pluginModels((String)t.get("plugin_id"));
        for (String ci : json.stringList(t.get("targets"))) {
            Map<String,Object> h = host(ci);
            if (h!=null && !models.contains(h.get("device_model"))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        for (Map<String,Object> s : targets(id)) settle(id, (String)s.get("ci_id"), true, user);
        summarize(id, user, rv);
        return actionResult(id);
    }

    @Transactional
    public Map<String, Object> retry(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> t = require(id);
        int rv = requireRv(body, t);
        String st = (String) t.get("deploy_status");
        if (!"PARTIAL".equals(st) && !"FAILED".equals(st)) throw new ApiException(ErrorCode.STATE_CONFLICT);
        List<String> ids;
        if (body.get("ci_ids") instanceof List<?> list && !list.isEmpty()) ids = list.stream().map(String::valueOf).toList();
        else ids = targets(id).stream().filter(s->"FAILED".equals(s.get("status"))).map(s->(String)s.get("ci_id")).toList();
        for (String ci : ids) settle(id, ci, true, user);
        summarize(id, user, rv);
        return actionResult(id);
    }

    @Transactional
    public Map<String, Object> stop(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> t = require(id);
        int rv = requireRv(body, t);
        String st = (String) t.get("deploy_status");
        if (!Set.of("SUCCESS","PARTIAL","FAILED").contains(st)) throw new ApiException(ErrorCode.STATE_CONFLICT);
        jdbc.update("UPDATE ops.mon_task SET deploy_status='STOPPED', updated_by=?, updated_at=?, row_version=row_version+1 WHERE task_id=? AND row_version=?",
            user.userId(), DateTimes.now(), id, rv);
        jdbc.update("UPDATE ops.mon_task_target SET collect_state='STOPPED', updated_at=? WHERE task_id=?", DateTimes.now(), id);
        return actionResult(id);
    }

    private Map<String,Object> actionResult(String id) {
        Map<String,Object> t = require(id);
        Map<String,Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("status", t.get("deploy_status"));
        out.put("row_version", ((Number)t.get("row_version")).intValue());
        out.put("target_states", targets(id).stream().map(this::targetOut).toList());
        return out;
    }

    private void settle(String taskId, String ciId, boolean bumpBatch, UserPrincipal user) {
        Map<String,Object> h = host(ciId);
        String status; String collect; String reason;
        if (h!=null && "OFFLINE".equals(h.get("run_status"))) {
            status="FAILED"; collect=null; reason="主机离线，下发失败";
        } else {
            status="SUCCESS"; collect="NORMAL"; reason=null;
        }
        if (bumpBatch) {
            jdbc.update("""
                UPDATE ops.mon_task_target SET dispatch_batch=dispatch_batch+1, status=?, collect_state=?, fail_reason=?,
                dispatched_at=?, success_at=CASE WHEN ?= 'SUCCESS' THEN ? ELSE success_at END, updated_by=?, updated_at=?, row_version=row_version+1
                WHERE task_id=? AND ci_id=?
                """, status, collect, reason, DateTimes.now(), status, DateTimes.now(), user.userId(), DateTimes.now(), taskId, ciId);
        }
    }

    private void summarize(String id, UserPrincipal user, int rv) {
        List<String> st = targets(id).stream().map(s->(String)s.get("status")).toList();
        String deploy = st.stream().allMatch("SUCCESS"::equals) ? "SUCCESS" : st.stream().allMatch("FAILED"::equals) ? "FAILED" : "PARTIAL";
        int n = jdbc.update("UPDATE ops.mon_task SET deploy_status=?, dispatched_at=?, updated_by=?, updated_at=?, row_version=row_version+1 WHERE task_id=? AND row_version=?",
            deploy, DateTimes.now(), user.userId(), DateTimes.now(), id, rv);
        if (n!=1) throw new ApiException(ErrorCode.VERSION_CONFLICT);
    }

    private void validate(Map<String,Object> b) {
        if (str(b.get("task_name"))==null) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        String pluginId = str(b.get("plugin_id"));
        String version = String.valueOf(b.get("plugin_version"));
        List<Map<String,Object>> plugins = jdbc.queryForList("SELECT * FROM ops.mon_plugin WHERE plugin_id=? AND deleted=false", pluginId);
        if (plugins.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        List<Map<String,Object>> ver = jdbc.queryForList("SELECT * FROM ops.mon_plugin_release WHERE plugin_id=? AND plugin_version=? AND deleted=false", pluginId, version);
        if (ver.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!"DEPLOYED".equals(ver.getFirst().get("deploy_status"))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!Set.of("HOST","CARD").contains(String.valueOf(b.get("obj_model")))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!(b.get("targets") instanceof List<?> targets) || targets.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        List<String> models = json.stringList(ver.getFirst().get("device_models"));
        for (Object ci : targets) {
            Map<String,Object> h = host(String.valueOf(ci));
            if (h==null) throw new ApiException(ErrorCode.VALIDATION_FAILED);
            if (!models.contains(h.get("device_model"))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Object interval = b.get("interval_sec");
        if (!(interval instanceof Number n) || n.intValue()<2 || n.intValue()>3600 || n.doubleValue()!=n.intValue()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
    }

    private Map<String,Object> out(Map<String,Object> t) {
        String id = (String) t.get("task_id");
        boolean pluginDisabled = !jdbc.queryForList(
            "SELECT 1 FROM ops.mon_plugin_release WHERE plugin_id=? AND plugin_version=? AND deploy_status='DISABLED'",
            t.get("plugin_id"), t.get("plugin_version")).isEmpty();
        Map<String,Object> out = new LinkedHashMap<>();
        out.put("task_id", id);
        out.put("plugin_id", t.get("plugin_id"));
        out.put("plugin_version", t.get("plugin_version"));
        out.put("deploy_status", t.get("deploy_status"));
        out.put("dispatched_at", DateTimes.formatApi(t.get("dispatched_at")));
        out.put("task_name", t.get("task_name"));
        out.put("obj_model", t.get("obj_model"));
        out.put("targets", json.stringList(t.get("targets")));
        out.put("interval_sec", ((Number)t.get("interval_sec")).intValue());
        out.put("params", json.map(t.get("params")));
        out.put("row_version", ((Number)t.get("row_version")).intValue());
        out.put("updated_at", DateTimes.formatApi(t.get("updated_at")));
        out.put("target_states", targets(id).stream().map(this::targetOut).toList());
        out.put("plugin_disabled", pluginDisabled);
        return out;
    }

    private Map<String,Object> targetOut(Map<String,Object> s) {
        Map<String,Object> o = new LinkedHashMap<>();
        o.put("ci_id", s.get("ci_id"));
        o.put("dispatch_status", s.get("status"));
        o.put("collect_state", s.get("collect_state"));
        o.put("dispatch_batch", ((Number)s.get("dispatch_batch")).intValue());
        o.put("fail_reason", s.get("fail_reason"));
        return o;
    }

    private Map<String,Object> targetState(String taskId, String ci) {
        List<Map<String,Object>> rows = targets(taskId).stream().filter(s->ci.equals(s.get("ci_id"))).toList();
        return rows.isEmpty()? Map.of() : targetOut(rows.getFirst());
    }
    private List<Map<String,Object>> targets(String id) {
        return jdbc.queryForList("SELECT * FROM ops.mon_task_target WHERE task_id=? AND deleted=false ORDER BY ci_id", id);
    }
    private Map<String,Object> host(String ci) {
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT ci_id, device_model, run_status, hostname FROM ops.cmdb_host WHERE ci_id=? AND deleted=false", ci);
        return rows.isEmpty()? null : rows.getFirst();
    }
    private List<String> pluginModels(String pluginId) {
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT device_models FROM ops.mon_plugin_release WHERE plugin_id=? AND deleted=false ORDER BY created_at LIMIT 1", pluginId);
        return rows.isEmpty()? List.of() : json.stringList(rows.getFirst().get("device_models"));
    }
    private Map<String,Object> require(String id) {
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT * FROM ops.mon_task WHERE task_id=? AND deleted=false", id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private int requireRv(Map<String,Object> body, Map<String,Object> t) {
        int rv = intVal(body.get("row_version"), -1);
        if (rv < 0) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (rv != ((Number)t.get("row_version")).intValue()) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        return rv;
    }
    private static String str(Object v){ if(v==null)return null; String s=String.valueOf(v).trim(); return s.isEmpty()?null:s; }
    private static int intVal(Object v,int d){ return v instanceof Number n ? n.intValue() : d; }
}
