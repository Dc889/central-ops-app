package com.centralops.logcenter;

import com.centralops.common.*;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LogSearchService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public LogSearchService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> search(Map<String, Object> body, UserPrincipal user) {
        if (body.get("filter") != null && !(body.get("filter") instanceof Map<?,?>))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "filter", "条件格式不正确");
        Map<String, Object> filter = body.get("filter") instanceof Map<?,?> m ? (Map<String,Object>)m : Map.of();
        Map<String, Object> range = body.get("range") instanceof Map<?,?> m ? (Map<String,Object>)m : Map.of();
        Object pageObj = body.get("page"); Object sizeObj = body.get("page_size");
        int page = pageObj == null ? 1 : asInt(pageObj, "page");
        int size = sizeObj == null ? 20 : asInt(sizeObj, "page_size");
        if (page < 1) throw new ApiException(ErrorCode.VALIDATION_FAILED, "page", "页码须为不小于 1 的整数");
        if (!PageSupport.PAGE_SIZES.contains(size)) throw new ApiException(ErrorCode.VALIDATION_FAILED, "page_size", "每页条数只能是 20、50 或 100");
        List<Map<String, Object>> all = filterLogs(filter, range);
        List<Map<String, Object>> slice = all.subList(Math.min((page-1)*size, all.size()), Math.min(page*size, all.size()));
        List<Map<String, Object>> view = slice.stream().map(r -> queryMask(r, false)).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("rows", view); out.put("items", view); out.put("total", all.size()); out.put("page", page); out.put("page_size", size);
        out.put("stat_cutoff", DateTimes.formatApi(DateTimes.now())); out.put("query_mask_set_ver", maskSetVer());
        return out;
    }

    public Map<String, Object> detail(String logId, UserPrincipal user) {
        Map<String, Object> row = requireLog(logId);
        boolean plain = hasPlainGrant(logId, user.userId());
        Map<String, Object> view = queryMask(row, plain);
        if (plain) view.put("account", row.get("account_plain"));
        return Map.of("row", view, "plain", plain);
    }

    @Transactional
    public Map<String, Object> plainAccess(String logId, Map<String, Object> body, UserPrincipal user) {
        requireLog(logId);
        String reason = str(body.get("reason")).trim();
        if (reason.length() < 5 || reason.length() > 200)
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "reason", "查看理由须为 5–200 字");
        String id = seq.nextId("PA", "log_access", 6);
        OffsetDateTime now = DateTimes.now();
        OffsetDateTime exp = now.plusMinutes(10);
        jdbc.update("""
            INSERT INTO ops.log_plain_access (access_id, user_id, session_id, log_id, reason, granted_at, expire_at, created_by, updated_by, reset_epoch)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            """, id, user.userId(), "", logId, reason, now, exp, user.userId(), user.userId(), user.resetEpoch());
        return Map.of("access_id", id, "expire_at", DateTimes.formatApi(exp));
    }

    public Map<String, Object> aggregate(Map<String, Object> body) {
        Map<String, Object> filter = body.get("filter") instanceof Map<?,?> m ? (Map<String,Object>)m : Map.of();
        Map<String, Object> range = body.get("range") instanceof Map<?,?> m ? (Map<String,Object>)m : Map.of();
        List<Map<String, Object>> rows = filterLogs(filter, range);
        Map<String, Object> agg = body.get("agg") instanceof Map<?,?> m ? (Map<String,Object>)m : Map.of();
        String group = str(agg.getOrDefault("group_by", "level"));
        Map<String, Integer> buckets = new LinkedHashMap<>();
        for (Map<String, Object> r : rows) {
            String key = "time".equals(group) ? str(r.get("log_time")).substring(0, Math.min(16, str(r.get("log_time")).length()))
                    : str("account".equals(group) ? r.get("account") : r.get(group));
            buckets.put(key, buckets.getOrDefault(key, 0) + 1);
        }
        List<Map<String, Object>> out = buckets.entrySet().stream()
                .sorted((a,b) -> "time".equals(group) ? a.getKey().compareTo(b.getKey()) : Integer.compare(b.getValue(), a.getValue()))
                .map(e -> Map.<String,Object>of("key", e.getKey(), "count", e.getValue())).toList();
        return Map.of("rows", out, "buckets", out, "total", rows.size(), "stat_cutoff", DateTimes.formatApi(DateTimes.now()), "query_mask_set_ver", maskSetVer());
    }

    List<Map<String, Object>> filterLogs(Map<String, Object> filter, Map<String, Object> range) {
        StringBuilder sql = new StringBuilder("SELECT * FROM ops.log_event WHERE deleted=false");
        List<Object> args = new ArrayList<>();
        if (notBlank(filter.get("log_type"))) { sql.append(" AND log_type=?"); args.add(filter.get("log_type")); }
        if (notBlank(filter.get("level"))) { sql.append(" AND level=?"); args.add(filter.get("level")); }
        if (notBlank(filter.get("ci_id"))) { sql.append(" AND ci_id=?"); args.add(filter.get("ci_id")); }
        if (notBlank(filter.get("account"))) { sql.append(" AND (account_plain=? OR account=?)"); args.add(filter.get("account")); args.add(filter.get("account")); }
        if (notBlank(filter.get("host"))) { sql.append(" AND (ci_id=? OR host_name=?)"); args.add(filter.get("host")); args.add(filter.get("host")); }
        if (notBlank(filter.get("keyword"))) {
            sql.append(" AND (lower(content) LIKE ? OR lower(account_plain) LIKE ? OR lower(action) LIKE ? OR lower(host_name) LIKE ? OR lower(log_id) LIKE ?)");
            String k = "%" + str(filter.get("keyword")).toLowerCase() + "%";
            args.add(k); args.add(k); args.add(k); args.add(k); args.add(k);
        }
        if (notBlank(range.get("from"))) { sql.append(" AND log_time >= ?::timestamptz"); args.add(range.get("from")); }
        if (notBlank(range.get("to"))) { sql.append(" AND log_time <= ?::timestamptz"); args.add(range.get("to")); }
        sql.append(" ORDER BY log_time ASC, log_id ASC");
        return jdbc.query(sql.toString(), (rs, i) -> row(rs), args.toArray());
    }

    Map<String, Object> queryMask(Map<String, Object> row, boolean plainAccount) {
        Map<String, Object> out = new LinkedHashMap<>(row);
        out.remove("account_plain"); out.remove("mobile_plain"); out.remove("content_plain");
        List<Map<String, Object>> rules = jdbc.query(
                "SELECT * FROM ops.log_mask_rule WHERE deleted=false AND status='ACTIVE' AND timing='QUERY'",
                (rs, i) -> {
                    List<String> types = json.stringList(rs.getObject("log_type"));
                    if (!types.contains(str(row.get("log_type")))) return null;
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("mask_field", rs.getString("mask_field"));
                    m.put("algorithm", rs.getString("algorithm"));
                    m.put("algo_params", json.map(rs.getObject("algo_params")));
                    return m;
                }).stream().filter(Objects::nonNull).toList();
        for (Map<String, Object> mr : rules) {
            if ("account".equals(str(mr.get("mask_field"))) && !plainAccount && notBlank(out.get("account"))) {
                out.put("account", LogMaskSupport.applyAlgo(row.get("account_plain"), mr));
            }
        }
        if (notBlank(out.get("mobile")) && !str(out.get("mobile")).contains("*")) {
            out.put("mobile", LogMaskSupport.maskMobile(out.get("mobile")));
        }
        return out;
    }

    private boolean hasPlainGrant(String logId, String userId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.log_plain_access WHERE deleted=false AND log_id=? AND user_id=? AND expire_at > ?",
                Integer.class, logId, userId, DateTimes.now());
        return n != null && n > 0;
    }

    private Map<String, Object> requireLog(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.log_event WHERE log_id=? AND deleted=false", (rs,i)->row(rs), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }

    private Map<String, Object> row(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("log_id", rs.getString("log_id"));
        m.put("log_type", rs.getString("log_type"));
        m.put("log_time", DateTimes.formatApi(rs.getObject("log_time")));
        m.put("level", rs.getString("level"));
        m.put("account", rs.getString("account"));
        m.put("account_plain", rs.getString("account_plain"));
        m.put("src_ip", rs.getString("src_ip"));
        m.put("dst_ip", rs.getString("dst_ip"));
        m.put("mobile", rs.getString("mobile"));
        m.put("mobile_plain", rs.getString("mobile_plain"));
        m.put("action", rs.getString("action"));
        m.put("result", rs.getString("result"));
        m.put("content", rs.getString("content"));
        m.put("content_plain", rs.getString("content_plain"));
        m.put("extra_fields", json.map(rs.getObject("extra_fields")));
        m.put("ci_id", rs.getString("ci_id"));
        m.put("host_name", rs.getString("host_name"));
        m.put("biz_id", rs.getString("biz_id"));
        m.put("clean_rule_id", rs.getString("clean_rule_id"));
        m.put("parse_status", rs.getString("parse_status"));
        return m;
    }

    private int maskSetVer() {
        Integer v = jdbc.queryForObject("SELECT COALESCE(MAX(mask_set_ver),1) FROM ops.log_mask_ruleset", Integer.class);
        return v == null ? 1 : v;
    }

    private static int asInt(Object v, String field) {
        if (v instanceof Number n) return n.intValue();
        try { return Integer.parseInt(String.valueOf(v)); }
        catch (Exception e) { throw new ApiException(ErrorCode.VALIDATION_FAILED, field, "页码须为不小于 1 的整数"); }
    }
    private static boolean notBlank(Object v){ return v != null && !String.valueOf(v).isBlank(); }
    private static String str(Object v){ return v==null?"":String.valueOf(v); }
}
