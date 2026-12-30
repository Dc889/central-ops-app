package com.centralops.logcenter;

import com.centralops.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LogFailureService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;

    public LogFailureService(JdbcTemplate jdbc, JsonSupport json) {
        this.jdbc = jdbc; this.json = json;
    }

    public Map<String, Object> listFailures(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_parse_failure WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT * FROM ops.log_parse_failure WHERE deleted=false ORDER BY updated_at DESC LIMIT ? OFFSET ?",
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("failure_id", rs.getString("failure_id"));
                    m.put("log_id", rs.getString("log_id"));
                    m.put("log_type", rs.getString("log_type"));
                    m.put("source_addr", rs.getString("source_addr"));
                    m.put("clean_rule_id", rs.getString("clean_rule_id"));
                    m.put("attempts_json", json.mapList(rs.getObject("attempts_json")));
                    m.put("reason", rs.getString("reason"));
                    m.put("masked_content", rs.getString("masked_content"));
                    m.put("status", rs.getString("status"));
                    m.put("row_version", rs.getInt("row_version"));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
                    return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> ignoreFailure(String id) {
        Map<String, Object> f = requireFailure(id);
        if (!"PENDING".equals(f.get("status"))) throw new ApiException(ErrorCode.STATE_CONFLICT, "该记录已处理");
        jdbc.update("UPDATE ops.log_parse_failure SET status='IGNORED', row_version=row_version+1, updated_at=? WHERE failure_id=?", DateTimes.now(), id);
        Map<String, Object> out = requireFailure(id);
        return Map.of("id", id, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    @Transactional
    public Map<String, Object> reprocessFailure(String id) {
        Map<String, Object> f = requireFailure(id);
        if (!"PENDING".equals(f.get("status"))) throw new ApiException(ErrorCode.STATE_CONFLICT, "该记录已处理");
        jdbc.update("UPDATE ops.log_parse_failure SET status='REPROCESSED', row_version=row_version+1, updated_at=? WHERE failure_id=?", DateTimes.now(), id);
        Map<String, Object> out = requireFailure(id);
        return Map.of("id", id, "status", out.get("status"), "row_version", out.get("row_version"));
    }

    public Map<String, Object> listQuarantine(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_quarantine WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT quarantine_id, source_addr, log_type, size_bytes, sha256, reason, created_at FROM ops.log_quarantine WHERE deleted=false ORDER BY created_at DESC LIMIT ? OFFSET ?",
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("quarantine_id", rs.getString("quarantine_id"));
                    m.put("source_addr", rs.getString("source_addr"));
                    m.put("log_type", rs.getString("log_type"));
                    m.put("size_bytes", rs.getInt("size_bytes"));
                    m.put("sha256", rs.getString("sha256"));
                    m.put("reason", rs.getString("reason"));
                    m.put("created_at", DateTimes.formatApi(rs.getObject("created_at")));
                    return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> reprocessQuarantine(String id) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_quarantine WHERE quarantine_id=? AND deleted=false", Integer.class, id);
        if (n == null || n < 1) throw new ApiException(ErrorCode.NOT_FOUND);
        throw new ApiException(ErrorCode.QUARANTINE_LOCKED, "隔离区记录禁止重处理");
    }

    private Map<String, Object> requireFailure(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT failure_id, status, row_version FROM ops.log_parse_failure WHERE failure_id=? AND deleted=false",
                (rs,i)->Map.of("failure_id", rs.getString(1), "status", rs.getString(2), "row_version", rs.getInt(3)), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
}
