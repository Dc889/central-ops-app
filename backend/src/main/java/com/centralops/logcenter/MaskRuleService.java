package com.centralops.logcenter;

import com.centralops.common.*;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MaskRuleService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final AuditService audits;

    public MaskRuleService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq, AuditService audits) {
        this.jdbc = jdbc; this.json = json; this.seq = seq; this.audits = audits;
    }

    public Map<String, Object> list(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_mask_rule WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT * FROM ops.log_mask_rule WHERE deleted=false ORDER BY priority ASC LIMIT ? OFFSET ?",
                (rs, i) -> out(rs), size, (p - 1) * size);
        return PageSupport.pageData(items, total == null ? 0 : total, p, size);
    }

    public Map<String, Object> preview(Map<String, Object> body) {
        Map<String, Object> rule = body.get("rule") instanceof Map<?,?> m ? new LinkedHashMap<>((Map<String,Object>)m) : Map.of();
        Object sample = body.get("sample");
        Map<String, Object> before = sample instanceof Map<?,?> m ? new LinkedHashMap<>((Map<String,Object>)m) : Map.of("value", sample);
        Map<String, Object> after = new LinkedHashMap<>(before);
        String field = String.valueOf(rule.getOrDefault("mask_field", "mobile"));
        if (after.containsKey(field)) after.put(field, LogMaskSupport.applyAlgo(after.get(field), rule));
        else if (after.containsKey("value")) after.put("value", LogMaskSupport.applyAlgo(after.get("value"), rule));
        return Map.of("before", before, "after", after);
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user, HttpServletRequest request) {
        validate(body);
        String name = str(body.get("mask_name")).trim();
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_mask_rule WHERE deleted=false AND mask_name=?", Integer.class, name);
        if (dup != null && dup > 0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        String id = seq.nextId("MS", "log_mask", 6);
        jdbc.update("""
            INSERT INTO ops.log_mask_rule (mask_no, mask_name, log_type, mask_mode, mask_field, algorithm, algo_params, timing,
              roles, groups, biz_ids, status, remark, priority, mask_version, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?::jsonb,?,?,?,?::jsonb,?,?::jsonb,?::jsonb,?::jsonb,?,?,?,1,?,?,?,?)
            """, id, name, json.jsonb(body.get("log_type")), body.get("mask_mode"), body.get("mask_field"), body.get("algorithm"),
                json.jsonb(body.getOrDefault("algo_params", Map.of())), body.get("timing"),
                json.jsonb(body.getOrDefault("roles", List.of())), json.jsonb(body.getOrDefault("groups", List.of())),
                json.jsonb(body.getOrDefault("biz_ids", List.of())), body.get("status"), body.get("remark"),
                ((Number)body.get("priority")).intValue(), user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        bumpMaskSet();
        audits.success(user, "LOG_MASK_RULE", id, "CREATE", Map.of(), request);
        return require(id);
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user, HttpServletRequest request) {
        Map<String, Object> cur = require(id);
        if (body.get("row_version") != null && !body.get("row_version").equals(cur.get("row_version")))
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        for (String k : List.of("mask_name","log_type","mask_mode","mask_field","algorithm","algo_params","timing","roles","groups","biz_ids","status","remark","priority"))
            if (body.containsKey(k)) cur.put(k, body.get(k));
        jdbc.update("""
            UPDATE ops.log_mask_rule SET mask_name=?, log_type=?::jsonb, mask_mode=?, mask_field=?, algorithm=?, algo_params=?::jsonb,
              timing=?, roles=?::jsonb, groups=?::jsonb, biz_ids=?::jsonb, status=?, remark=?, priority=?,
              mask_version=mask_version+1, row_version=row_version+1, updated_by=?, updated_at=?
            WHERE mask_no=? AND deleted=false
            """, cur.get("mask_name"), json.jsonb(cur.get("log_type")), cur.get("mask_mode"), cur.get("mask_field"), cur.get("algorithm"),
                json.jsonb(cur.get("algo_params")), cur.get("timing"), json.jsonb(cur.get("roles")), json.jsonb(cur.get("groups")),
                json.jsonb(cur.get("biz_ids")), cur.get("status"), cur.get("remark"),
                cur.get("priority") instanceof Number n ? n.intValue() : 100, user.userId(), DateTimes.now(), id);
        bumpMaskSet();
        audits.success(user, "LOG_MASK_RULE", id, "UPDATE", Map.of(), request);
        return require(id);
    }

    @Transactional
    public Map<String, Object> setStatus(String id, boolean enable, UserPrincipal user, HttpServletRequest request) {
        require(id);
        jdbc.update("UPDATE ops.log_mask_rule SET status=?, mask_version=mask_version+1, row_version=row_version+1, updated_by=?, updated_at=? WHERE mask_no=?",
                enable ? "ACTIVE" : "INACTIVE", user.userId(), DateTimes.now(), id);
        bumpMaskSet();
        Map<String, Object> out = require(id);
        return Map.of("id", id, "status", out.get("status"), "mask_version", out.get("mask_version"), "row_version", out.get("row_version"));
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user, HttpServletRequest request) {
        require(id);
        jdbc.update("UPDATE ops.log_mask_rule SET deleted=true, updated_by=?, updated_at=?, row_version=row_version+1 WHERE mask_no=?",
                user.userId(), DateTimes.now(), id);
        bumpMaskSet();
        return Map.of("deleted", true);
    }

    public Map<String, Object> plainAccessList(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_plain_access WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT * FROM ops.log_plain_access WHERE deleted=false ORDER BY granted_at DESC LIMIT ? OFFSET ?",
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("access_id", rs.getString("access_id"));
                    m.put("user_id", rs.getString("user_id"));
                    m.put("log_id", rs.getString("log_id"));
                    m.put("reason", rs.getString("reason"));
                    m.put("granted_at", DateTimes.formatApi(rs.getObject("granted_at")));
                    m.put("expire_at", DateTimes.formatApi(rs.getObject("expire_at")));
                    m.put("created_at", DateTimes.formatApi(rs.getObject("created_at")));
                    return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    private void validate(Map<String, Object> body) {
        if (str(body.get("mask_name")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "mask_name", "脱敏规则名称必填");
        if (!(body.get("log_type") instanceof List<?> lt) || lt.isEmpty() || lt.stream().anyMatch(x -> !LogValues.LOG_TYPES.contains(String.valueOf(x))))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "log_type", "日志类型不在允许范围内");
        if (!Set.of("FIELD","FULLTEXT").contains(str(body.get("mask_mode"))))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "mask_mode", "脱敏方式不在允许范围内");
        if ("FIELD".equals(str(body.get("mask_mode"))) && str(body.get("mask_field")).isBlank())
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "mask_field", "指定字段方式须选择字段");
        if (!LogValues.ALGORITHMS.contains(str(body.get("algorithm"))))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "algorithm", "脱敏算法不在允许范围内");
        if (!Set.of("INGEST","QUERY").contains(str(body.get("timing"))))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "timing", "生效时机不在允许范围内");
        if (!Set.of("ACTIVE","INACTIVE").contains(str(body.get("status"))))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "status", "生效状态不在允许范围内");
        if (!(body.get("priority") instanceof Number n) || n.intValue() < 1 || n.intValue() > 999)
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "priority", "优先级须为 1–999");
    }

    private void bumpMaskSet() {
        Integer ver = jdbc.queryForObject("SELECT COALESCE(MAX(mask_set_ver),0)+1 FROM ops.log_mask_ruleset", Integer.class);
        jdbc.update("INSERT INTO ops.log_mask_ruleset (mask_set_ver, rules_json, reset_epoch) VALUES (?, '[]'::jsonb, 1) ON CONFLICT DO NOTHING", ver);
    }

    private Map<String, Object> require(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.log_mask_rule WHERE mask_no=? AND deleted=false", (rs,i)->out(rs), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }

    private Map<String, Object> out(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("mask_no", rs.getString("mask_no"));
        m.put("mask_name", rs.getString("mask_name"));
        m.put("log_type", json.stringList(rs.getObject("log_type")));
        m.put("mask_mode", rs.getString("mask_mode"));
        m.put("mask_field", rs.getString("mask_field"));
        m.put("algorithm", rs.getString("algorithm"));
        m.put("algo_params", json.map(rs.getObject("algo_params")));
        m.put("timing", rs.getString("timing"));
        m.put("roles", json.stringList(rs.getObject("roles")));
        m.put("groups", json.stringList(rs.getObject("groups")));
        m.put("biz_ids", json.stringList(rs.getObject("biz_ids")));
        m.put("status", rs.getString("status"));
        m.put("remark", rs.getString("remark"));
        m.put("priority", rs.getInt("priority"));
        m.put("mask_version", rs.getInt("mask_version"));
        m.put("row_version", rs.getInt("row_version"));
        m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }
    private static String str(Object v){ return v==null?"":String.valueOf(v); }
}
