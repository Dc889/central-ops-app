package com.centralops.logcenter;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CleanRuleService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final AuditService audits;

    public CleanRuleService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq, AuditService audits) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.audits = audits;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String logType, String status) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (logType != null && !logType.isBlank()) {
            where.append(" AND log_type = ? ");
            args.add(logType);
        }
        if (status != null && !status.isBlank()) {
            where.append(" AND status = ? ");
            args.add(status);
        }
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND lower(rule_name) LIKE ? ");
            args.add("%" + keyword.toLowerCase() + "%");
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_clean_rule" + where, Integer.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((p - 1) * size);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT * FROM ops.log_clean_rule" + where + " ORDER BY order_no ASC, clean_rule_id ASC LIMIT ? OFFSET ?",
                (rs, i) -> out(rs),
                pageArgs.toArray());
        return PageSupport.pageData(items, total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String id) {
        return require(id);
    }

    public Map<String, Object> tryParse(Map<String, Object> body) {
        LogParseSupport.ParseResult r = LogParseSupport.parseSample(body, str(body.get("sample")));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", r.ok());
        out.put("fields", r.fields());
        out.put("errors", r.errors());
        return out;
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user, HttpServletRequest request) {
        List<Map<String, Object>> errors = validate(body);
        if (!errors.isEmpty()) {
            throw validation(errors);
        }
        String name = str(body.get("rule_name")).trim();
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.log_clean_rule WHERE deleted = false AND rule_name = ?", Integer.class, name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME, "rule_name", "规则名称已存在");
        }
        String id = seq.nextId("CR", "log_clean", 6);
        jdbc.update(
                """
                INSERT INTO ops.log_clean_rule (
                  clean_rule_id, status, order_no, cmdb_enrich, sample_ok, rule_name, log_type, parser, sample,
                  delimiter, columns, pattern, field_map, time_format, transforms, builtin, created_by, updated_by, reset_epoch, updated_at)
                VALUES (?, 'DRAFT', ?, ?, true, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::jsonb, ?, ?::jsonb, false, ?, ?, ?, ?)
                """,
                id,
                body.get("order_no") == null ? 100 : ((Number) body.get("order_no")).intValue(),
                body.get("cmdb_enrich") == null || Boolean.TRUE.equals(body.get("cmdb_enrich")),
                name,
                body.get("log_type"),
                body.get("parser"),
                body.get("sample"),
                body.get("delimiter"),
                json.jsonb(body.get("columns")),
                body.get("pattern"),
                json.jsonb(body.get("field_map")),
                body.get("time_format") == null ? "UTC+08:00" : body.get("time_format"),
                json.jsonb(body.get("transforms") == null ? List.of() : body.get("transforms")),
                user.userId(),
                user.userId(),
                user.resetEpoch(),
                DateTimes.now());
        Map<String, Object> created = require(id);
        audits.success(user, "LOG_CLEAN_RULE", id, "CREATE", Map.of("rule_name", name), request);
        return created;
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user, HttpServletRequest request) {
        Map<String, Object> cur = require(id);
        if (body.get("row_version") != null && !body.get("row_version").equals(cur.get("row_version"))) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        Map<String, Object> next = new LinkedHashMap<>(cur);
        next.putAll(body);
        next.put("clean_rule_id", id);
        next.put("status", cur.get("status"));
        List<Map<String, Object>> errors = validate(next);
        if (!errors.isEmpty()) {
            throw validation(errors);
        }
        jdbc.update(
                """
                UPDATE ops.log_clean_rule SET rule_name=?, log_type=?, parser=?, sample=?, delimiter=?, columns=?::jsonb,
                  pattern=?, field_map=?::jsonb, time_format=?, transforms=?::jsonb, order_no=?, cmdb_enrich=?, sample_ok=true,
                  updated_by=?, updated_at=?, row_version=row_version+1
                WHERE clean_rule_id=? AND deleted=false
                """,
                str(next.get("rule_name")).trim(),
                next.get("log_type"),
                next.get("parser"),
                next.get("sample"),
                next.get("delimiter"),
                json.jsonb(next.get("columns")),
                next.get("pattern"),
                json.jsonb(next.get("field_map")),
                next.get("time_format"),
                json.jsonb(next.get("transforms")),
                next.get("order_no") == null ? 100 : ((Number) next.get("order_no")).intValue(),
                next.get("cmdb_enrich") == null || Boolean.TRUE.equals(next.get("cmdb_enrich")),
                user.userId(),
                DateTimes.now(),
                id);
        audits.success(user, "LOG_CLEAN_RULE", id, "UPDATE", Map.of(), request);
        return require(id);
    }

    @Transactional
    public Map<String, Object> enable(String id, UserPrincipal user, HttpServletRequest request) {
        Map<String, Object> r = require(id);
        LogParseSupport.ParseResult chk = LogParseSupport.parseSample(r, str(r.get("sample")));
        boolean hasTime = json.mapList(r.get("field_map")).stream().anyMatch(m -> "log_time".equals(String.valueOf(m.get("target"))));
        if (!chk.ok() || !hasTime) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "最近一次样例解析未成功或未映射日志时间，不能启用");
        }
        jdbc.update(
                "UPDATE ops.log_clean_rule SET status='ENABLED', updated_by=?, updated_at=?, row_version=row_version+1 WHERE clean_rule_id=?",
                user.userId(), DateTimes.now(), id);
        Map<String, Object> out = require(id);
        audits.success(user, "LOG_CLEAN_RULE", id, "ENABLE", Map.of(), request);
        return Map.of("id", id, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    @Transactional
    public Map<String, Object> disable(String id, UserPrincipal user, HttpServletRequest request) {
        require(id);
        jdbc.update(
                "UPDATE ops.log_clean_rule SET status='DISABLED', updated_by=?, updated_at=?, row_version=row_version+1 WHERE clean_rule_id=?",
                user.userId(), DateTimes.now(), id);
        Map<String, Object> out = require(id);
        audits.success(user, "LOG_CLEAN_RULE", id, "DISABLE", Map.of(), request);
        return Map.of("id", id, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user, HttpServletRequest request) {
        Map<String, Object> r = require(id);
        if ("ENABLED".equals(r.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "启用中的规则须先停用再删除");
        }
        jdbc.update(
                "UPDATE ops.log_clean_rule SET deleted=true, updated_by=?, updated_at=?, row_version=row_version+1 WHERE clean_rule_id=?",
                user.userId(), DateTimes.now(), id);
        audits.success(user, "LOG_CLEAN_RULE", id, "DELETE", Map.of(), request);
        return Map.of("deleted", true);
    }

    public Map<String, Object> cleanStats() {
        Integer logs = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_event WHERE deleted=false", Integer.class);
        Integer fails = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_parse_failure WHERE deleted=false", Integer.class);
        Integer pending = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.log_parse_failure WHERE deleted=false AND status='PENDING'", Integer.class);
        int l = logs == null ? 0 : logs;
        int f = fails == null ? 0 : fails;
        double rate = (l + f) == 0 ? 1.0 : Math.round((l * 1000.0) / (l + f)) / 1000.0;
        return Map.of("today_count", l, "success_rate", rate, "pending_failures", pending == null ? 0 : pending);
    }

    private List<Map<String, Object>> validate(Map<String, Object> b) {
        List<Map<String, Object>> errors = new ArrayList<>();
        if (str(b.get("rule_name")).isBlank()) {
            errors.add(err("rule_name", "规则名称必填"));
        }
        if (!LogValues.LOG_TYPES.contains(str(b.get("log_type")))) {
            errors.add(err("log_type", "日志类型不在允许范围内"));
        }
        if (!LogValues.PARSERS.contains(str(b.get("parser")))) {
            errors.add(err("parser", "解析引擎不在允许范围内"));
        }
        if (str(b.get("sample")).isBlank()) {
            errors.add(err("sample", "样例日志必填"));
        }
        List<Map<String, Object>> fm = json.mapList(b.get("field_map"));
        if (fm.isEmpty()) {
            errors.add(err("field_map", "字段映射必填"));
        } else if (fm.stream().noneMatch(m -> "log_time".equals(String.valueOf(m.get("target"))))) {
            errors.add(err("field_map", "至少映射日志时间"));
        }
        if (b.get("order_no") != null) {
            int o = ((Number) b.get("order_no")).intValue();
            if (o < 1 || o > 999) {
                errors.add(err("order_no", "执行顺序须为 1–999"));
            }
        }
        if (errors.isEmpty()) {
            LogParseSupport.ParseResult r = LogParseSupport.parseSample(b, str(b.get("sample")));
            if (!r.ok()) {
                for (Map<String, Object> e : r.errors()) {
                    Map<String, Object> x = new LinkedHashMap<>();
                    x.put("code", "VALIDATION_FAILED");
                    x.put("field", e.getOrDefault("field", "sample"));
                    x.put("msg", e.get("msg"));
                    if (e.containsKey("position")) {
                        x.put("position", e.get("position"));
                    }
                    errors.add(x);
                }
            }
        }
        return errors;
    }

    private ApiException validation(List<Map<String, Object>> errors) {
        Map<String, Object> first = errors.getFirst();
        return new ApiException(ErrorCode.VALIDATION_FAILED, str(first.get("field")), str(first.get("msg")));
    }

    private Map<String, Object> require(String id) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT * FROM ops.log_clean_rule WHERE clean_rule_id=? AND deleted=false", (rs, i) -> out(rs), id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> out(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("clean_rule_id", rs.getString("clean_rule_id"));
        m.put("rule_name", rs.getString("rule_name"));
        m.put("log_type", rs.getString("log_type"));
        m.put("parser", rs.getString("parser"));
        m.put("sample", rs.getString("sample"));
        m.put("delimiter", rs.getString("delimiter"));
        m.put("columns", json.stringList(rs.getObject("columns")));
        m.put("pattern", rs.getString("pattern"));
        m.put("field_map", json.mapList(rs.getObject("field_map")));
        m.put("time_format", rs.getString("time_format"));
        m.put("transforms", json.mapList(rs.getObject("transforms")));
        m.put("cmdb_enrich", rs.getBoolean("cmdb_enrich"));
        m.put("order_no", rs.getInt("order_no"));
        m.put("status", rs.getString("status"));
        m.put("sample_ok", rs.getBoolean("sample_ok"));
        m.put("builtin", rs.getBoolean("builtin"));
        m.put("hour_count", rs.getInt("hour_count"));
        m.put("success_rate", rs.getObject("success_rate"));
        m.put("row_version", rs.getInt("row_version"));
        m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }

    private static Map<String, Object> err(String field, String msg) {
        return Map.of("code", "VALIDATION_FAILED", "field", field, "msg", msg);
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }
}
