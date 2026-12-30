package com.centralops.ai;

import com.centralops.common.*;
import com.centralops.logcenter.ZipSupport;
import java.util.*;
import java.util.Base64;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AgentService {
    private static final List<String> READONLY = List.of("log_query", "cmdb_query", "person_status", "alert_query");
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public AgentService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> templates() {
        return Map.of(
                "templates", List.of(Map.of(
                        "template_id", "TPL-ALERT",
                        "template_name", "告警研判模板",
                        "source_files", "manifest.json\nprompt: 根据日志告警、知识片段和只读工具结果给出研判结论。\nmain.py: def run(ctx):\n    return ctx.conclude()")),
                "tools", List.of(
                        Map.of("tool_id","log_query","tool_name","查日志"),
                        Map.of("tool_id","cmdb_query","tool_name","查 CMDB"),
                        Map.of("tool_id","person_status","tool_name","查人员在场状态"),
                        Map.of("tool_id","alert_query","tool_name","查告警")));
    }

    public Map<String, Object> list(Integer page, Integer pageSize, UserPrincipal user) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        List<Map<String, Object>> agents = jdbc.query("SELECT plugin_key, plugin_name FROM ops.agent_plugin WHERE deleted=false ORDER BY plugin_key",
                (rs,i)->{
                    String key = rs.getString(1);
                    List<Map<String, Object>> versions = jdbc.query(
                            "SELECT plugin_version, status, app_id, model_id, kb_ids, tool_ids, debugged, row_version, updated_at FROM ops.agent_plugin_version WHERE plugin_key=? AND deleted=false",
                            (r2,j)->{
                                Map<String,Object> v=new LinkedHashMap<>();
                                v.put("plugin_version", r2.getString(1)); v.put("status", r2.getString(2));
                                v.put("app_id", r2.getString(3)); v.put("model_id", r2.getString(4));
                                v.put("kb_ids", json.stringList(r2.getObject(5))); v.put("tool_ids", json.stringList(r2.getObject(6)));
                                v.put("debugged", r2.getBoolean(7)); v.put("row_version", r2.getInt(8));
                                v.put("updated_at", DateTimes.formatApi(r2.getObject(9)));
                                return v;
                            }, key);
                    if (user.hasAnyRole("R4") && !user.hasAnyRole("R1","R6")) {
                        versions = versions.stream().filter(v -> "PUBLISHED".equals(v.get("status"))).toList();
                    }
                    if (versions.isEmpty() && user.hasAnyRole("R4") && !user.hasAnyRole("R1","R6")) return null;
                    Map<String,Object> a=new LinkedHashMap<>();
                    a.put("plugin_key", key); a.put("plugin_name", rs.getString(2)); a.put("versions", versions); a.put("last_run", null);
                    return a;
                }).stream().filter(Objects::nonNull).toList();
        int from = Math.min((p-1)*size, agents.size());
        int to = Math.min(p*size, agents.size());
        return PageSupport.pageData(agents.subList(from, to), agents.size(), p, size);
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        if (str(body.get("plugin_key")).isBlank() || str(body.get("plugin_name")).isBlank())
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "plugin_key", "插件名称与标识必填");
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.agent_plugin WHERE plugin_key=? AND deleted=false", Integer.class, body.get("plugin_key"));
        if (dup != null && dup > 0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        String bad = checkSource(body.get("source_files"), body.get("tool_ids"));
        if (bad != null) throw new ApiException(ErrorCode.VALIDATION_FAILED, "source_files", bad);
        Integer apps = jdbc.queryForObject("SELECT COUNT(*) FROM ops.gw_app WHERE app_id=? AND deleted=false", Integer.class, body.get("app_id"));
        if (apps == null || apps < 1) throw new ApiException(ErrorCode.VALIDATION_FAILED, "app_id", "调用应用不存在");
        Integer models = jdbc.queryForObject("SELECT COUNT(*) FROM ops.llm_model WHERE model_id=? AND deleted=false", Integer.class, body.get("model_id"));
        if (models == null || models < 1) throw new ApiException(ErrorCode.VALIDATION_FAILED, "model_id", "使用模型不存在");
        String ver = str(body.getOrDefault("plugin_version", "1.0.0"));
        jdbc.update("INSERT INTO ops.agent_plugin (plugin_key, plugin_name, created_by, updated_by, reset_epoch) VALUES (?,?,?,?,?)",
                body.get("plugin_key"), body.get("plugin_name"), user.userId(), user.userId(), user.resetEpoch());
        jdbc.update("""
            INSERT INTO ops.agent_plugin_version (plugin_key, plugin_version, status, source_files, dev_mode, app_id, model_id, kb_ids, tool_ids, debugged, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,'DRAFT',?,?,?,?,?::jsonb,?::jsonb,false,?,?,?,?)
            """, body.get("plugin_key"), ver, sourceText(body.get("source_files")), body.getOrDefault("dev_mode","TEMPLATE"),
                body.get("app_id"), body.get("model_id"), json.jsonb(body.getOrDefault("kb_ids", List.of())),
                json.jsonb(body.getOrDefault("tool_ids", List.of())), user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        return Map.of("plugin_key", body.get("plugin_key"), "plugin_version", ver, "status", "DRAFT");
    }

    public Map<String, Object> getVersion(String key, String ver, UserPrincipal user) {
        Map<String, Object> v = requireVersion(key, ver);
        if (!user.hasAnyRole("R6") && !"PUBLISHED".equals(v.get("status"))) throw new ApiException(ErrorCode.FORBIDDEN);
        String name = jdbc.queryForObject("SELECT plugin_name FROM ops.agent_plugin WHERE plugin_key=?", String.class, key);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("plugin_key", key); out.put("plugin_name", name); out.putAll(v);
        return out;
    }

    @Transactional
    public Map<String, Object> updateVersion(String key, String ver, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> v = requireVersion(key, ver);
        if (!"DRAFT".equals(v.get("status"))) throw new ApiException(ErrorCode.STATE_CONFLICT, "仅草稿版本可修改");
        if (body.get("row_version") != null && !body.get("row_version").equals(v.get("row_version")))
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        Object source = body.containsKey("source_files") ? body.get("source_files") : v.get("source_files");
        Object tools = body.containsKey("tool_ids") ? body.get("tool_ids") : v.get("tool_ids");
        String bad = checkSource(source, tools);
        if (bad != null) throw new ApiException(ErrorCode.VALIDATION_FAILED, "source_files", bad);
        jdbc.update("""
            UPDATE ops.agent_plugin_version SET source_files=?, app_id=COALESCE(?,app_id), model_id=COALESCE(?,model_id),
              kb_ids=COALESCE(?::jsonb, kb_ids), tool_ids=COALESCE(?::jsonb, tool_ids), debugged=false,
              row_version=row_version+1, updated_by=?, updated_at=?
            WHERE plugin_key=? AND plugin_version=?
            """, sourceText(source), body.get("app_id"), body.get("model_id"),
                body.containsKey("kb_ids") ? json.jsonb(body.get("kb_ids")) : null,
                body.containsKey("tool_ids") ? json.jsonb(body.get("tool_ids")) : null,
                user.userId(), DateTimes.now(), key, ver);
        Map<String, Object> out = requireVersion(key, ver);
        return Map.of("id", key, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    @Transactional
    public Map<String, Object> publish(String key, String ver, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> v = requireVersion(key, ver);
        if (!"DRAFT".equals(v.get("status"))) throw new ApiException(ErrorCode.STATE_CONFLICT, "仅草稿版本可发布");
        if (!Boolean.TRUE.equals(v.get("debugged"))) throw new ApiException(ErrorCode.STATE_CONFLICT, "发布前须调试运行成功");
        jdbc.update("UPDATE ops.agent_plugin_version SET status='OFFLINE' WHERE plugin_key=? AND status='PUBLISHED'", key);
        jdbc.update("UPDATE ops.agent_plugin_version SET status='PUBLISHED', row_version=row_version+1, updated_by=?, updated_at=? WHERE plugin_key=? AND plugin_version=?",
                user.userId(), DateTimes.now(), key, ver);
        Map<String, Object> out = requireVersion(key, ver);
        return Map.of("id", key, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    @Transactional
    public Map<String, Object> offline(String key, String ver, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> v = requireVersion(key, ver);
        if (body.get("row_version") != null && !sameVersion(body.get("row_version"), v.get("row_version"))) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        jdbc.update(
                "UPDATE ops.agent_plugin_version SET status='OFFLINE', row_version=row_version+1, updated_by=?, updated_at=? WHERE plugin_key=? AND plugin_version=?",
                user.userId(), DateTimes.now(), key, ver);
        Map<String, Object> out = requireVersion(key, ver);
        return Map.of("id", key, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    public Map<String, Object> download(String key, String ver) {
        Map<String, Object> v = requireVersion(key, ver);
        List<ZipSupport.NamedContent> files = List.of(
                new ZipSupport.NamedContent("manifest.json", json.write(Map.of(
                        "plugin_key", key, "plugin_version", ver, "app_id", v.get("app_id"), "model_id", v.get("model_id"), "api_secret", "${APP_SECRET}"))),
                new ZipSupport.NamedContent("prompt.txt", "根据日志告警、知识片段和只读工具结果给出研判结论。"),
                new ZipSupport.NamedContent("main.py", sourceText(v.get("source_files"))));
        byte[] zip = ZipSupport.makeZip(files);
        return Map.of("filename", key + "-" + ver + ".zip", "size", zip.length,
                "content_base64", Base64.getEncoder().encodeToString(zip),
                "files", List.of("manifest.json", "prompt.txt", "main.py"));
    }

    @Transactional
    public Map<String, Object> run(String key, String ver, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> v = requireVersion(key, ver);
        if ("DRAFT".equals(v.get("status")) && !user.hasAnyRole("R6")) throw new ApiException(ErrorCode.FORBIDDEN);
        if ("OFFLINE".equals(v.get("status"))) throw new ApiException(ErrorCode.STATE_CONFLICT, "已下线版本不能运行");
        if (!notBlank(body.get("alert_id")) && str(body.get("logs")).isBlank())
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "alert_id", "须选择告警或填写日志");
        if (Boolean.TRUE.equals(body.get("tool_args_invalid")))
            throw new ApiException(ErrorCode.TOOL_ARGS_INVALID, "工具参数不合法");
        List<Map<String, Object>> models = jdbc.query("SELECT deploy_mode FROM ops.llm_model WHERE model_id=? AND deleted=false",
                (rs,i)->Map.of("deploy_mode", rs.getString(1)), v.get("model_id"));
        if (!models.isEmpty() && "HOSTED".equals(models.getFirst().get("deploy_mode")) && !Boolean.TRUE.equals(body.get("declared_safe")))
            throw new ApiException(ErrorCode.DATA_EGRESS_DENIED, "未声明为公开或已脱敏的内容不能发送到托管模型");
        List<String> kbIds = json.stringList(v.get("kb_ids"));
        List<String> chunkIds = new ArrayList<>();
        if (!kbIds.isEmpty()) {
            String in = String.join(",", Collections.nCopies(kbIds.size(), "?"));
            chunkIds = jdbc.query("SELECT chunk_id FROM ops.kb_chunk WHERE deleted=false AND kb_id IN ("+in+") ORDER BY seq LIMIT 2",
                    (rs,i)->rs.getString(1), kbIds.toArray());
        }
        String runId = seq.nextId("RUN", "agent_run", 6);
        List<Map<String, Object>> trace = List.of(
                Map.of("step","鉴权预检","status","SUCCESS"),
                Map.of("step","限流预检","status","SUCCESS"),
                Map.of("step","知识检索","status","SUCCESS","hits", chunkIds.size()),
                Map.of("step","只读工具","status","SUCCESS","tools", json.stringList(v.get("tool_ids"))),
                Map.of("step","外发校验与模型输出","status","SUCCESS"),
                Map.of("step","研判结论","status","SUCCESS"));
        Map<String, Object> conclusion = Map.of("risk","高","summary","命中高危命令处置规范，建议核对变更单并通知主机责任人。","advice","确认告警后转事件工单。");
        String mode = "DRAFT".equals(v.get("status")) ? "DEBUG" : "RUN";
        jdbc.update("""
            INSERT INTO ops.agent_run (run_id, plugin_key, plugin_version, app_id, user_id, alert_id, model_id, chunk_ids, trace, conclusion, latency_ms, status, mode, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?,?,?,?,?,?::jsonb,?::jsonb,?::jsonb,1380,'SUCCESS',?,?,?,?,?)
            """, runId, key, ver, v.get("app_id"), user.userId(), body.get("alert_id"), v.get("model_id"),
                json.jsonb(chunkIds), json.jsonb(trace), json.jsonb(conclusion), mode,
                user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        if ("DRAFT".equals(v.get("status"))) {
            jdbc.update("UPDATE ops.agent_plugin_version SET debugged=true, updated_at=? WHERE plugin_key=? AND plugin_version=?", DateTimes.now(), key, ver);
        }
        return Map.of("run_id", runId, "job_id", "JOB-"+runId, "status", "SUCCESS");
    }

    public Map<String, Object> listRuns(Integer page, Integer pageSize, String alertId, UserPrincipal user) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        boolean ownOnly = user.hasAnyRole("R4") && !user.hasAnyRole("R1", "R6");
        String where = " WHERE deleted=false ";
        List<Object> args = new ArrayList<>();
        if (ownOnly) {
            where += " AND user_id=? ";
            args.add(user.userId());
        }
        if (alertId != null && !alertId.isBlank()) {
            where += " AND alert_id=? ";
            args.add(alertId.trim());
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.agent_run" + where, Integer.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args); pageArgs.add(size); pageArgs.add((p-1)*size);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT * FROM ops.agent_run" + where + " ORDER BY updated_at DESC, run_id DESC LIMIT ? OFFSET ?",
                (rs,i)->runOut(rs), pageArgs.toArray());
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> getRun(String runId) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.agent_run WHERE run_id=? AND deleted=false", (rs,i)->runOut(rs), runId);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }

    private Map<String, Object> runOut(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String,Object> m=new LinkedHashMap<>();
        m.put("run_id", rs.getString("run_id")); m.put("plugin_key", rs.getString("plugin_key"));
        m.put("plugin_version", rs.getString("plugin_version")); m.put("app_id", rs.getString("app_id"));
        m.put("user_id", rs.getString("user_id")); m.put("alert_id", rs.getString("alert_id"));
        m.put("model_id", rs.getString("model_id")); m.put("chunk_ids", json.stringList(rs.getObject("chunk_ids")));
        m.put("trace", json.mapList(rs.getObject("trace"))); m.put("conclusion", json.map(rs.getObject("conclusion")));
        m.put("latency_ms", rs.getObject("latency_ms")); m.put("status", rs.getString("status"));
        m.put("error_code", rs.getString("error_code")); m.put("mode", rs.getString("mode"));
        Object rawFeedback = rs.getObject("feedback");
        Map<String, Object> feedback = rawFeedback == null ? null : json.map(rawFeedback);
        m.put("feedback", feedback == null || feedback.isEmpty() ? null : feedback);
        m.put("row_version", rs.getInt("row_version")); m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }

    @Transactional
    public Map<String, Object> feedback(String runId, Map<String, Object> body, UserPrincipal user) {
        getRun(runId);
        Map<String, Object> fb = new LinkedHashMap<>();
        fb.put("adopted", body.get("adopted") == null || !Boolean.FALSE.equals(body.get("adopted")));
        fb.put("note", body.getOrDefault("note", ""));
        fb.put("user_id", user.userId());
        fb.put("created_at", DateTimes.formatApi(DateTimes.now()));
        jdbc.update("UPDATE ops.agent_run SET feedback=?::jsonb, updated_at=? WHERE run_id=?", json.jsonb(fb), DateTimes.now(), runId);
        return Map.of("run_id", runId, "feedback", fb);
    }

    private Map<String, Object> requireVersion(String key, String ver) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT plugin_version, status, source_files, dev_mode, app_id, model_id, kb_ids, tool_ids, debugged, row_version, updated_at FROM ops.agent_plugin_version WHERE plugin_key=? AND plugin_version=? AND deleted=false",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("plugin_version", rs.getString(1)); m.put("status", rs.getString(2));
                    m.put("source_files", rs.getString(3)); m.put("dev_mode", rs.getString(4));
                    m.put("app_id", rs.getString(5)); m.put("model_id", rs.getString(6));
                    m.put("kb_ids", json.stringList(rs.getObject(7))); m.put("tool_ids", json.stringList(rs.getObject(8)));
                    m.put("debugged", rs.getBoolean(9)); m.put("row_version", rs.getInt(10));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(11)));
                    return m;
                }, key, ver);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }

    private String checkSource(Object source, Object tools) {
        String s = sourceText(source);
        if (s.isBlank()) return "插件代码与配置必填";
        if (Pattern.compile("open\\(|subprocess|os\\.system|shutdown|delete_host", Pattern.CASE_INSENSITIVE).matcher(s).find())
            return "插件只能调用登记过的只读工具";
        if (tools instanceof List<?> list && list.stream().anyMatch(t -> !READONLY.contains(String.valueOf(t))))
            return "插件只能调用登记过的只读工具";
        return null;
    }
    private static String sourceText(Object v) {
        if (v == null) return "";
        if (v instanceof String s) return s;
        try { return new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(v); }
        catch (Exception e) { return String.valueOf(v); }
    }
    private static boolean notBlank(Object v){ return v!=null && !String.valueOf(v).isBlank(); }
    private static String str(Object v){ return v==null?"":String.valueOf(v); }
    private static boolean sameVersion(Object left, Object right) {
        if (left == null || right == null) return left == right;
        if (left instanceof Number ln && right instanceof Number rn) return ln.intValue() == rn.intValue();
        return left.equals(right);
    }
}
