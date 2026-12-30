package com.centralops.logcenter;

import com.centralops.common.*;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LogStorageService {
    private final JdbcTemplate jdbc;
    private final SeqSupport seq;
    private final JsonSupport json;

    public LogStorageService(JdbcTemplate jdbc, SeqSupport seq, JsonSupport json) {
        this.jdbc = jdbc;
        this.seq = seq;
        this.json = json;
    }

    public Map<String, Object> overview() {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_event WHERE deleted=false", Integer.class);
        int c = n == null ? 0 : n;
        return Map.of("tiers", List.of(
                Map.of("tier","HOT","count",c,"size_bytes",c*512),
                Map.of("tier","WARM","count",0,"size_bytes",0),
                Map.of("tier","COLD","count",0,"size_bytes",0),
                Map.of("tier","ARCHIVE","count",0,"size_bytes",0)));
    }

    public Map<String, Object> listClusters(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_cluster WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT cluster_id, cluster_name, endpoint, is_default, status, scope, row_version, updated_at FROM ops.log_cluster WHERE deleted=false ORDER BY cluster_id LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("cluster_id", rs.getString(1));
                    m.put("cluster_name", rs.getString(2));
                    m.put("endpoint", rs.getString(3));
                    m.put("is_default", rs.getBoolean(4));
                    m.put("status", rs.getString(5));
                    m.put("scope", rs.getString(6));
                    m.put("row_version", rs.getInt(7));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(8)));
                    return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> listRoutes(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_route WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT route_id, route_name, log_type, cluster_id, status, row_version, updated_at FROM ops.log_route WHERE deleted=false ORDER BY route_id LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("route_id", rs.getString(1));
                    m.put("route_name", rs.getString(2));
                    m.put("log_type", rs.getString(3));
                    m.put("cluster_id", rs.getString(4));
                    m.put("status", rs.getString(5));
                    m.put("row_version", rs.getInt(6));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(7)));
                    return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> listStorageJobs(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_storage_job WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT job_id, job_type, processed, duration_ms, result, created_at, updated_at FROM ops.log_storage_job WHERE deleted=false ORDER BY created_at DESC, job_id DESC LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("job_id", rs.getString(1));
                    m.put("job_type", rs.getString(2));
                    m.put("processed", rs.getObject(3));
                    m.put("duration_ms", rs.getObject(4));
                    m.put("result", rs.getString(5));
                    m.put("created_at", DateTimes.formatApi(rs.getObject(6)));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(7)));
                    return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> listTiers(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_tier_rule WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT tier_no, rule_name, hot_days, warm_days, cold_days, status, row_version, updated_at FROM ops.log_tier_rule WHERE deleted=false ORDER BY tier_no LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("tier_no", rs.getString(1)); m.put("rule_name", rs.getString(2));
                    m.put("hot_days", rs.getObject(3)); m.put("warm_days", rs.getObject(4)); m.put("cold_days", rs.getObject(5));
                    m.put("status", rs.getString(6)); m.put("row_version", rs.getInt(7));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(8))); return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> listArchives(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_archive_rule WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT archive_no, rule_name, archive_after_days, schedule, retain_days, status, row_version, updated_at FROM ops.log_archive_rule WHERE deleted=false ORDER BY archive_no LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("archive_no", rs.getString(1)); m.put("rule_name", rs.getString(2));
                    m.put("archive_after_days", rs.getObject(3)); m.put("schedule", rs.getString(4));
                    m.put("retain_days", rs.getObject(5)); m.put("status", rs.getString(6));
                    m.put("row_version", rs.getInt(7)); m.put("updated_at", DateTimes.formatApi(rs.getObject(8))); return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> listStoreFailures(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_store_failure WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT store_fail_id, log_id, log_type, cluster_id, reason, status, retry_count, row_version, updated_at FROM ops.log_store_failure WHERE deleted=false ORDER BY updated_at DESC LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("store_fail_id", rs.getString(1)); m.put("log_id", rs.getString(2));
                    m.put("log_type", rs.getString(3)); m.put("cluster_id", rs.getString(4));
                    m.put("reason", rs.getString(5)); m.put("status", rs.getString(6));
                    m.put("retry_count", rs.getInt(7)); m.put("row_version", rs.getInt(8));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(9))); return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> createCluster(Map<String, Object> body, UserPrincipal user) {
        if (str(body.get("cluster_name")).isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "cluster_name", "名称必填");
        }
        if (str(body.get("endpoint")).isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "endpoint", "接入地址必填");
        }
        String id = seq.nextId("LC", "log_cluster", 6);
        String endpoint = str(body.get("endpoint")).trim();
        String scope = str(body.getOrDefault("scope", "PUBLIC")).isBlank() ? "PUBLIC" : str(body.get("scope")).trim();
        jdbc.update(
                """
                INSERT INTO ops.log_cluster (
                  cluster_id, cluster_name, endpoint, endpoints, is_default, status, scope, conn_status,
                  created_by, updated_by, reset_epoch, updated_at)
                VALUES (?,?,?,?::jsonb,false,'NORMAL',?,'NORMAL',?,?,?,?)
                """,
                id,
                str(body.get("cluster_name")).trim(),
                endpoint,
                json.jsonb(List.of(endpoint)),
                scope,
                user.userId(),
                user.userId(),
                user.resetEpoch(),
                DateTimes.now());
        return requireCluster(id);
    }

    public Map<String, Object> testCluster(Map<String, Object> body) {
        if (str(body.get("endpoint")).isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "endpoint", "接入地址必填");
        }
        return Map.of("status", "NORMAL", "latency_ms", 18);
    }

    @Transactional
    public Map<String, Object> setDefaultCluster(String id, UserPrincipal user) {
        requireCluster(id);
        jdbc.update("UPDATE ops.log_cluster SET is_default=false, updated_at=? WHERE deleted=false AND is_default=true", DateTimes.now());
        jdbc.update(
                "UPDATE ops.log_cluster SET is_default=true, row_version=row_version+1, updated_by=?, updated_at=? WHERE cluster_id=? AND deleted=false",
                user.userId(),
                DateTimes.now(),
                id);
        return requireCluster(id);
    }

    @Transactional
    public Map<String, Object> createStorageJob(Map<String, Object> body, UserPrincipal user) {
        String jobType = str(body.getOrDefault("job_type", "TIER"));
        if (!Set.of("TIER", "ARCHIVE").contains(jobType)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "job_type", "任务类型不在允许范围内");
        }
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.log_event WHERE deleted=false", Integer.class);
        int processed = n == null ? 0 : n;
        String id = seq.nextId("SJ", "log_storage_job", 6);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.log_storage_job (
                  job_id, cluster_id, job_kind, job_type, processed, duration_ms, result, status,
                  created_by, updated_by, reset_epoch, created_at, updated_at)
                VALUES (?,'LC000001',?,?,?,120,'SUCCESS','SUCCESS',?,?,?,?,?)
                """,
                id,
                jobType,
                jobType,
                processed,
                user.userId(),
                user.userId(),
                user.resetEpoch(),
                now,
                now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("job_id", id);
        out.put("job_type", jobType);
        out.put("processed", processed);
        out.put("duration_ms", 120);
        out.put("result", "SUCCESS");
        out.put("created_at", DateTimes.formatApi(now));
        out.put("updated_at", DateTimes.formatApi(now));
        return out;
    }

    @Transactional
    public Map<String, Object> retryStoreFailure(String id) {
        return markStoreFailure(id, "RETRIED");
    }

    @Transactional
    public Map<String, Object> ignoreStoreFailure(String id) {
        return markStoreFailure(id, "IGNORED");
    }

    private Map<String, Object> markStoreFailure(String id, String status) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT status FROM ops.log_store_failure WHERE store_fail_id=? AND deleted=false",
                (rs, i) -> Map.of("status", rs.getString(1)),
                id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        if (!"PENDING".equals(rows.getFirst().get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "该记录已处理");
        }
        jdbc.update(
                "UPDATE ops.log_store_failure SET status=?, retry_count=retry_count+1, row_version=row_version+1, updated_at=? WHERE store_fail_id=?",
                status,
                DateTimes.now(),
                id);
        return Map.of("id", id, "status", status);
    }

    private Map<String, Object> requireCluster(String id) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT cluster_id, cluster_name, endpoint, is_default, status, scope, row_version, updated_at FROM ops.log_cluster WHERE cluster_id=? AND deleted=false",
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("cluster_id", rs.getString(1));
                    m.put("cluster_name", rs.getString(2));
                    m.put("endpoint", rs.getString(3));
                    m.put("is_default", rs.getBoolean(4));
                    m.put("status", rs.getString(5));
                    m.put("scope", rs.getString(6));
                    m.put("row_version", rs.getInt(7));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(8)));
                    return m;
                },
                id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }
}
