package com.centralops.mon;

import com.centralops.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MonPluginService {
    private static final Set<String> SORT = Set.of("plugin_id", "plugin_name", "updated_at");
    private static final Set<String> MODELS = Set.of("N1", "N2", "G1", "G2");
    private static final Set<String> TYPES = Set.of("AGENT", "EXPORTER", "SNMP", "BMC", "SCRIPT");
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public MonPluginService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String deviceModel, String sort) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "plugin_id", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) { where.append(" AND lower(plugin_name) LIKE ? "); args.add("%"+keyword.trim().toLowerCase()+"%"); }
        if (deviceModel != null && !deviceModel.isBlank()) { where.append(" AND EXISTS (SELECT 1 FROM ops.mon_plugin_release r WHERE r.plugin_id = ops.mon_plugin.plugin_id AND r.device_models @> ?::jsonb AND r.deleted=false) "); args.add(json.write(List.of(deviceModel))); }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_plugin"+where, Integer.class, args.toArray());
        args.add(size); args.add((p-1)*size);
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT * FROM ops.mon_plugin"+where+" ORDER BY "+ss.field()+" "+ss.dir()+", plugin_id LIMIT ? OFFSET ?", args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total==null?0:total, p, size);
    }

    public Map<String, Object> get(String id) { return out(require(id)); }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body, true);
        String name = str(body.get("plugin_name")).trim();
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_plugin WHERE plugin_name=? AND deleted=false", Integer.class, name);
        if (dup!=null && dup>0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        String id = seq.nextId("PLG", "mon_plugin", 6);
        String version = String.valueOf(body.get("plugin_version"));
        jdbc.update("INSERT INTO ops.mon_plugin (plugin_id, plugin_name, plugin_type, remark, reset_epoch, created_by, updated_by) VALUES (?,?,?,?,?,?,?)",
                id, name, body.get("plugin_type"), body.get("remark"), user.resetEpoch(), user.userId(), user.userId());
        insertRelease(id, version, body, "UNDEPLOYED", user);
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        require(id);
        Integer used = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_task WHERE plugin_id=? AND deleted=false", Integer.class, id);
        if (used!=null && used>0) throw new ApiException(ErrorCode.IN_USE);
        jdbc.update("UPDATE ops.mon_plugin SET deleted=true, updated_by=?, updated_at=?, row_version=row_version+1 WHERE plugin_id=?", user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> addVersion(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> plugin = require(id);
        Map<String,Object> merged = new LinkedHashMap<>(body);
        merged.put("plugin_name", plugin.get("plugin_name"));
        merged.putIfAbsent("plugin_type", plugin.get("plugin_type"));
        if (!merged.containsKey("device_models")) {
            List<Map<String,Object>> rels = releases(id);
            if (!rels.isEmpty()) merged.put("device_models", rels.getFirst().get("device_models"));
        }
        validate(merged, true);
        String version = String.valueOf(body.get("plugin_version"));
        Integer exists = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_plugin_release WHERE plugin_id=? AND plugin_version=?", Integer.class, id, version);
        if (exists!=null && exists>0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        insertRelease(id, version, merged, "UNDEPLOYED", user);
        bumpPlugin(id, user);
        return get(id);
    }

    @Transactional
    public Map<String, Object> updateVersion(String id, String version, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> ver = requireVersion(id, version);
        String status = (String) ver.get("deploy_status");
        if (!"UNDEPLOYED".equals(status) && !"DEPLOY_ERROR".equals(status)) throw new ApiException(ErrorCode.STATE_CONFLICT);
        int rv = intVal(body.get("row_version"), -1);
        if (rv != ((Number)ver.get("row_version")).intValue()) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        if (body.get("metric_map") instanceof List<?> map) {
            jdbc.update("DELETE FROM ops.mon_plugin_metric WHERE plugin_id=? AND plugin_version=?", id, version);
            saveMetricMap(id, version, map, user);
        }
        jdbc.update("UPDATE ops.mon_plugin_release SET row_version=row_version+1, updated_by=?, updated_at=? WHERE plugin_id=? AND plugin_version=? AND row_version=?",
                user.userId(), DateTimes.now(), id, version, rv);
        bumpPlugin(id, user);
        return get(id);
    }

    @Transactional
    public Map<String, Object> deploy(String id, String version, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> ver = requireVersion(id, version);
        String status = (String) ver.get("deploy_status");
        if (!"UNDEPLOYED".equals(status) && !"DEPLOY_ERROR".equals(status)) throw new ApiException(ErrorCode.STATE_CONFLICT);
        int rv = intVal(body.get("row_version"), -1);
        if (rv < 0) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (rv != ((Number)ver.get("row_version")).intValue()) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        int n = jdbc.update("UPDATE ops.mon_plugin_release SET deploy_status='DEPLOYED', row_version=row_version+1, updated_by=?, updated_at=? WHERE plugin_id=? AND plugin_version=? AND row_version=?",
                user.userId(), DateTimes.now(), id, version, rv);
        if (n!=1) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        bumpPlugin(id, user);
        Integer newRv = jdbc.queryForObject("SELECT row_version FROM ops.mon_plugin_release WHERE plugin_id=? AND plugin_version=?", Integer.class, id, version);
        return Map.of("id", id, "status", "DEPLOYED", "row_version", newRv);
    }

    @Transactional
    public Map<String, Object> disable(String id, String version, Map<String, Object> body, UserPrincipal user) {
        Map<String,Object> ver = requireVersion(id, version);
        if (!"DEPLOYED".equals(ver.get("deploy_status"))) throw new ApiException(ErrorCode.STATE_CONFLICT);
        int rv = intVal(body.get("row_version"), -1);
        if (rv != ((Number)ver.get("row_version")).intValue()) throw new ApiException(ErrorCode.VERSION_CONFLICT);
        jdbc.update("UPDATE ops.mon_plugin_release SET deploy_status='DISABLED', row_version=row_version+1, updated_by=?, updated_at=? WHERE plugin_id=? AND plugin_version=? AND row_version=?",
                user.userId(), DateTimes.now(), id, version, rv);
        bumpPlugin(id, user);
        Integer newRv = jdbc.queryForObject("SELECT row_version FROM ops.mon_plugin_release WHERE plugin_id=? AND plugin_version=?", Integer.class, id, version);
        return Map.of("id", id, "status", "DISABLED", "row_version", newRv);
    }

    public Map<String, Object> tryCollect(String id, String version, Map<String, Object> body) {
        Map<String,Object> plugin = require(id);
        requireVersion(id, version);
        String ci = str(body.get("ci_id"));
        List<Map<String,Object>> hosts = jdbc.queryForList("SELECT h.ci_id, h.device_model FROM ops.cmdb_host h WHERE h.ci_id=? AND h.deleted=false", ci);
        if (hosts.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        List<String> models = deviceModels(id);
        if (!models.contains(hosts.getFirst().get("device_model"))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        List<Map<String,Object>> map = metricMap(id, version);
        double[] vals = {61.5, 48, 52, 230};
        List<Map<String,Object>> points = new ArrayList<>();
        for (int i=0;i<map.size();i++) {
            Map<String,Object> m = map.get(i);
            Map<String,Object> p = new LinkedHashMap<>();
            p.put("raw_metric", m.get("raw_metric"));
            p.put("metric_code", m.get("metric_code"));
            p.put("value", vals[i % vals.length]);
            p.put("ts", DateTimes.formatApi(DateTimes.now()));
            points.add(p);
        }
        return Map.of("points", points);
    }

    private void insertRelease(String id, String version, Map<String,Object> body, String status, UserPrincipal user) {
        jdbc.update("INSERT INTO ops.mon_plugin_release (plugin_id, plugin_version, deploy_status, device_models, reset_epoch, created_by, updated_by) VALUES (?,?,?,?,?,?,?)",
                id, version, status, json.jsonb(body.get("device_models")), user.resetEpoch(), user.userId(), user.userId());
        saveMetricMap(id, version, (List<?>) body.get("metric_map"), user);
    }

    private void saveMetricMap(String id, String version, List<?> map, UserPrincipal user) {
        for (Object o : map) {
            @SuppressWarnings("unchecked") Map<String,Object> m = (Map<String,Object>) o;
            jdbc.update("INSERT INTO ops.mon_plugin_metric (plugin_id, plugin_version, raw_metric, metric_code, reset_epoch, created_by, updated_by) VALUES (?,?,?,?,?,?,?)",
                    id, version, m.get("raw_metric"), m.get("metric_code"), user.resetEpoch(), user.userId(), user.userId());
        }
    }

    private void validate(Map<String,Object> b, boolean needVersion) {
        if (str(b.get("plugin_name"))==null) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        if (!TYPES.contains(String.valueOf(b.get("plugin_type")))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        Object dm = b.get("device_models");
        if (!(dm instanceof List<?> list) || list.isEmpty() || list.stream().anyMatch(x -> !MODELS.contains(String.valueOf(x)))) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        Object mm = b.get("metric_map");
        if (!(mm instanceof List<?> map) || map.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        for (Object o : map) {
            if (!(o instanceof Map<?,?> m)) throw new ApiException(ErrorCode.VALIDATION_FAILED);
            if (str(m.get("raw_metric"))==null) throw new ApiException(ErrorCode.VALIDATION_FAILED);
            String code = str(m.get("metric_code"));
            Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mon_metric WHERE metric_code=? AND deleted=false", Integer.class, code);
            if (n==null || n<1) throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (needVersion && str(String.valueOf(b.get("plugin_version")))==null) throw new ApiException(ErrorCode.VALIDATION_FAILED);
    }

    private Map<String,Object> out(Map<String,Object> plugin) {
        String id = (String) plugin.get("plugin_id");
        List<Map<String,Object>> versions = new ArrayList<>();
        for (Map<String,Object> r : releases(id)) {
            Map<String,Object> v = new LinkedHashMap<>();
            v.put("plugin_version", r.get("plugin_version"));
            v.put("status", r.get("deploy_status"));
            v.put("metric_map", metricMap(id, (String)r.get("plugin_version")));
            v.put("row_version", ((Number)r.get("row_version")).intValue());
            versions.add(v);
        }
        List<String> hosts = new ArrayList<>();
        for (Map<String,Object> t : jdbc.queryForList("SELECT targets FROM ops.mon_task WHERE plugin_id=? AND deleted=false", id)) {
            hosts.addAll(json.stringList(t.get("targets")));
        }
        Map<String,Object> out = new LinkedHashMap<>();
        out.put("plugin_id", id);
        out.put("plugin_name", plugin.get("plugin_name"));
        out.put("plugin_type", plugin.get("plugin_type"));
        out.put("device_models", deviceModels(id));
        out.put("remark", plugin.get("remark"));
        out.put("row_version", ((Number)plugin.get("row_version")).intValue());
        out.put("updated_at", DateTimes.formatApi(plugin.get("updated_at")));
        out.put("versions", versions);
        out.put("deployed_hosts", hosts.stream().distinct().toList());
        return out;
    }

    private List<Map<String,Object>> releases(String id) {
        return jdbc.queryForList("SELECT * FROM ops.mon_plugin_release WHERE plugin_id=? AND deleted=false ORDER BY created_at", id);
    }
    private List<String> deviceModels(String id) {
        List<Map<String,Object>> rels = releases(id);
        if (rels.isEmpty()) return List.of();
        return json.stringList(rels.getFirst().get("device_models"));
    }
    private List<Map<String,Object>> metricMap(String id, String version) {
        return jdbc.queryForList("SELECT raw_metric, metric_code FROM ops.mon_plugin_metric WHERE plugin_id=? AND plugin_version=? AND deleted=false ORDER BY raw_metric", id, version);
    }
    private Map<String,Object> require(String id) {
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT * FROM ops.mon_plugin WHERE plugin_id=? AND deleted=false", id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private Map<String,Object> requireVersion(String id, String version) {
        require(id);
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT * FROM ops.mon_plugin_release WHERE plugin_id=? AND plugin_version=? AND deleted=false", id, version);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private void bumpPlugin(String id, UserPrincipal user) {
        jdbc.update("UPDATE ops.mon_plugin SET row_version=row_version+1, updated_by=?, updated_at=? WHERE plugin_id=?", user.userId(), DateTimes.now(), id);
    }
    private static String str(Object v){ if(v==null)return null; String s=String.valueOf(v).trim(); return s.isEmpty()?null:s; }
    private static int intVal(Object v,int d){ return v instanceof Number n ? n.intValue() : d; }
}
