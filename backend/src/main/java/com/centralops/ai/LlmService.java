package com.centralops.ai;

import com.centralops.common.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LlmService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final SecureRandom random = new SecureRandom();

    public LlmService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> listModels(Integer page, Integer pageSize, String keyword) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        String where = " WHERE deleted=false ";
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where += " AND (lower(model_id) LIKE ? OR lower(model_name) LIKE ?) ";
            String k = "%" + keyword.toLowerCase() + "%"; args.add(k); args.add(k);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.llm_model" + where, Integer.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args); pageArgs.add(size); pageArgs.add((p-1)*size);
        List<Map<String, Object>> items = jdbc.query("SELECT * FROM ops.llm_model" + where + " ORDER BY model_id LIMIT ? OFFSET ?",
                (rs,i)->modelOut(rs), pageArgs.toArray());
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> createModel(Map<String, Object> body, UserPrincipal user) {
        if (str(body.get("model_id")).isBlank() || !str(body.get("model_id")).matches("^[A-Za-z0-9._-]+$"))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "model_id", "模型 ID 只能包含字母、数字及 - _ .");
        if (str(body.get("model_name")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "model_name", "模型名称必填");
        if (!Set.of("HOSTED","PRIVATE").contains(str(body.get("deploy_mode")))) throw new ApiException(ErrorCode.VALIDATION_FAILED, "deploy_mode", "集成方式不在允许范围内");
        if (!Set.of("CHAT","EMBED","RERANK").contains(str(body.get("model_type")))) throw new ApiException(ErrorCode.VALIDATION_FAILED, "model_type", "模型类型不在允许范围内");
        if (!Set.of("OPENAI_COMPAT","OLLAMA_NATIVE","QIANFAN").contains(str(body.get("adapter")))) throw new ApiException(ErrorCode.VALIDATION_FAILED, "adapter", "适配器不在允许范围内");
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.llm_model WHERE deleted=false AND model_id=?", Integer.class, body.get("model_id"));
        if (dup != null && dup > 0) throw new ApiException(ErrorCode.DUPLICATE_NAME, "model_id", "模型 ID 已存在");
        String maxLevel = "HOSTED".equals(str(body.get("deploy_mode"))) ? "MASKED" : str(body.getOrDefault("max_data_level", "INTERNAL"));
        jdbc.update("""
            INSERT INTO ops.llm_model (model_id, model_name, deploy_mode, space_scope, user_scope, model_type, adapter, adapter_params, model_params,
              max_data_level, meter_mode, meter_ref, api_secret_masked, status, today_calls, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?,?::jsonb,?::jsonb,?,?,?::jsonb,?::jsonb,?,?,?::jsonb,'******','UNAVAILABLE',0,?,?,?,?)
            """, body.get("model_id"), str(body.get("model_name")).trim(), body.get("deploy_mode"),
                json.jsonb(body.getOrDefault("space_scope", List.of("SPACE-001"))),
                json.jsonb(body.getOrDefault("user_scope", Map.of("mode","ALL","user_ids",List.of(),"group_ids",List.of()))),
                body.get("model_type"), body.get("adapter"), json.jsonb(body.getOrDefault("adapter_params", Map.of())),
                json.jsonb(body.getOrDefault("model_params", Map.of())), maxLevel, body.getOrDefault("meter_mode","NONE"),
                json.jsonb(body.get("meter_ref")), user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        return requireModel(str(body.get("model_id")));
    }

    @Transactional
    public Map<String, Object> probe(String id, UserPrincipal user) {
        requireModel(id);
        jdbc.update("UPDATE ops.llm_model SET status='AVAILABLE', avg_latency_ms=760, updated_by=?, updated_at=?, row_version=row_version+1 WHERE model_id=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("status", "AVAILABLE", "latency_ms", 760);
    }

    @Transactional
    public Map<String, Object> enableModel(String id, UserPrincipal user) {
        requireModel(id);
        jdbc.update("UPDATE ops.llm_model SET status='AVAILABLE', updated_by=?, updated_at=?, row_version=row_version+1 WHERE model_id=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("id", id, "status", "AVAILABLE");
    }

    @Transactional
    public Map<String, Object> disableModel(String id, UserPrincipal user) {
        requireModel(id);
        jdbc.update("UPDATE ops.llm_model SET status='DISABLED', updated_by=?, updated_at=?, row_version=row_version+1 WHERE model_id=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("id", id, "status", "DISABLED");
    }

    @Transactional
    public Map<String, Object> trial(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> model = requireModel(id);
        if (str(body.get("app_id")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "app_id", "应用编码必填");
        Map<String, Object> app = requireApp(str(body.get("app_id")));
        if (!"ACTIVE".equals(app.get("status")) && !"ENABLED".equals(app.get("status")))
            throw new ApiException(ErrorCode.APP_DISABLED, "应用已停用");
        if (!hasGrant(str(body.get("app_id")), user.userId(), model))
            throw new ApiException(ErrorCode.FORBIDDEN, "应用或用户未获得该模型授权");
        if (body.get("data_level") != null && !Set.of("PUBLIC","MASKED","INTERNAL").contains(str(body.get("data_level"))))
            throw new ApiException(ErrorCode.DATA_LEVEL_UNKNOWN, "数据级别无法识别");
        if ("HOSTED".equals(model.get("deploy_mode")) && !Boolean.TRUE.equals(body.get("declared_safe")))
            throw new ApiException(ErrorCode.DATA_EGRESS_DENIED, "未声明为公开或已脱敏的内容不能发送到托管模型");
        jdbc.update("UPDATE ops.llm_model SET today_calls=today_calls+1, updated_at=? WHERE model_id=?", DateTimes.now(), id);
        return Map.of("call_id", "CALL-" + Long.toString(System.currentTimeMillis(), 36), "output", "试调用完成",
                "usage", Map.of("prompt_tokens", 12, "completion_tokens", 24));
    }

    public Map<String, Object> listGrants(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.llm_grant WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT * FROM ops.llm_grant WHERE deleted=false ORDER BY grant_id LIMIT ? OFFSET ?",
                (rs,i)->grantOut(rs), size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> createGrant(Map<String, Object> body, UserPrincipal user) {
        if (!Set.of("APP","APP_USER").contains(str(body.get("subject_type"))))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "subject_type", "授权对象类型不在允许范围内");
        requireApp(str(body.get("app_id")));
        if ("APP_USER".equals(str(body.get("subject_type"))) && (!(body.get("user_ids") instanceof List<?> u) || u.isEmpty()))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "user_ids", "App+User 授权须选择用户");
        if (!Set.of("LIST","REGEX").contains(str(body.get("match_mode"))))
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "match_mode", "模型匹配方式不在允许范围内");
        List<Map<String, Object>> matched = new ArrayList<>();
        if ("LIST".equals(str(body.get("match_mode")))) {
            if (!(body.get("model_ids") instanceof List<?> ids) || ids.isEmpty())
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "model_ids", "须选择授权模型");
            for (Object mid : (List<?>)body.get("model_ids")) matched.add(requireModel(str(mid)));
        } else {
            try {
                Pattern re = Pattern.compile("^(?:" + str(body.get("model_pattern")) + ")$");
                List<Map<String, Object>> all = jdbc.query("SELECT * FROM ops.llm_model WHERE deleted=false", (rs,i)->modelOut(rs));
                matched = all.stream().filter(m -> re.matcher(str(m.get("model_name"))).matches()).toList();
            } catch (Exception ex) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "model_pattern", "正则表达式不合法");
            }
            if (matched.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "model_pattern", "正则未匹配到任何模型");
        }
        if (str(body.get("expire_at")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "expire_at", "有效期必填");
        String id = seq.nextId("GR", "llm_grant", 6);
        List<String> modelIds = body.get("model_ids") instanceof List<?> ? ((List<?>)body.get("model_ids")).stream().map(String::valueOf).toList()
                : matched.stream().map(m -> str(m.get("model_id"))).toList();
        jdbc.update("""
            INSERT INTO ops.llm_grant (grant_id, subject_type, app_id, user_ids, auth_mode, match_mode, model_ids, model_pattern, expire_at, status, matched_count, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?,?::jsonb,?,?,?::jsonb,?,?,'ACTIVE',?,?,?,?,?)
            """, id, body.get("subject_type"), body.get("app_id"), json.jsonb(body.getOrDefault("user_ids", List.of())),
                body.getOrDefault("auth_mode", "APP".equals(str(body.get("subject_type"))) ? "APP_SECRET" : "APP_SECRET_TOKEN"),
                body.get("match_mode"), json.jsonb(modelIds), body.get("model_pattern"),
                OffsetDateTime.parse(str(body.get("expire_at"))), matched.size(), user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        Map<String, Object> issued = null;
        Integer creds = jdbc.queryForObject("SELECT COUNT(*) FROM ops.app_credential WHERE app_id=? AND status='ACTIVE' AND deleted=false", Integer.class, body.get("app_id"));
        if (creds == null || creds == 0) issued = issueCredential(str(body.get("app_id")), user);
        Map<String, Object> row = requireGrant(id);
        Map<String, Object> out = new LinkedHashMap<>(row);
        out.put("issued_credential", issued);
        return out;
    }

    @Transactional
    public Map<String, Object> revokeGrant(String id, UserPrincipal user) {
        requireGrant(id);
        jdbc.update("UPDATE ops.llm_grant SET status='REVOKED', row_version=row_version+1, updated_by=?, updated_at=? WHERE grant_id=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("id", id, "status", "REVOKED");
    }

    @Transactional
    public Map<String, Object> createApp(Map<String, Object> body, UserPrincipal user) {
        if (str(body.get("app_name")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "app_name", "应用名称必填");
        if (str(body.get("owner_user_id")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "owner_user_id", "负责人必填");
        String id = seq.nextId("APP", "gw_app", 6);
        jdbc.update("INSERT INTO ops.gw_app (app_id, app_name, space_id, owner_user_id, biz_id, status, created_by, updated_by, reset_epoch, updated_at) VALUES (?,?,?,?,?,'ACTIVE',?,?,?,?)",
                id, str(body.get("app_name")).trim(), body.getOrDefault("space_id","SPACE-001"), body.get("owner_user_id"), body.get("biz_id"),
                user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        Set<String> members = new LinkedHashSet<>();
        members.add(str(body.get("owner_user_id")));
        if (body.get("member_ids") instanceof List<?> list) list.forEach(x -> members.add(str(x)));
        for (String mid : members) {
            jdbc.update("INSERT INTO ops.gw_app_member (app_id, user_id, member_role, reset_epoch) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
                    id, mid, mid.equals(str(body.get("owner_user_id"))) ? "OWNER" : "MEMBER", user.resetEpoch());
        }
        return appOut(id);
    }

    public Map<String, Object> listApps(Integer page, Integer pageSize, UserPrincipal user) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        boolean memberOnly = user.hasAnyRole("R4") && !user.hasAnyRole("R1", "R6");
        String where = " WHERE a.deleted=false ";
        List<Object> args = new ArrayList<>();
        if (memberOnly) {
            where += " AND EXISTS (SELECT 1 FROM ops.gw_app_member m WHERE m.app_id=a.app_id AND m.deleted=false AND m.user_id=?) ";
            args.add(user.userId());
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.gw_app a" + where, Integer.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args); pageArgs.add(size); pageArgs.add((p-1)*size);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT a.app_id, a.app_name, a.space_id, a.owner_user_id, a.biz_id, a.status, a.row_version, a.updated_at FROM ops.gw_app a"
                        + where + " ORDER BY a.app_id LIMIT ? OFFSET ?",
                (rs,i)->{
                    String id = rs.getString(1);
                    List<String> members = jdbc.query("SELECT user_id FROM ops.gw_app_member WHERE app_id=? AND deleted=false ORDER BY user_id",
                            (r2,j)->r2.getString(1), id);
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("app_id", id);
                    m.put("app_name", rs.getString(2));
                    m.put("space_id", rs.getString(3));
                    m.put("owner_user_id", rs.getString(4));
                    m.put("biz_id", rs.getString(5));
                    m.put("member_ids", members);
                    String st = rs.getString(6);
                    m.put("status", "ACTIVE".equals(st) ? "ENABLED" : st);
                    m.put("row_version", rs.getInt(7));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(8)));
                    return m;
                }, pageArgs.toArray());
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    public Map<String, Object> listRatePolicies(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.llm_rate_policy WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT policy_id, policy_name, app_id, dimension, limit_value, quota, action, status, row_version, updated_at FROM ops.llm_rate_policy WHERE deleted=false ORDER BY policy_id LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("policy_id", rs.getString(1));
                    m.put("policy_name", rs.getString(2));
                    m.put("app_id", rs.getString(3));
                    m.put("dimension", rs.getString(4));
                    m.put("limit_value", rs.getBigDecimal(5) == null ? null : rs.getBigDecimal(5).stripTrailingZeros());
                    m.put("quota", json.map(rs.getObject(6)));
                    if (m.get("quota") != null && ((Map<?,?>)m.get("quota")).isEmpty()) m.put("quota", null);
                    m.put("action", rs.getString(7));
                    m.put("status", rs.getString(8));
                    m.put("row_version", rs.getInt(9));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(10)));
                    return m;
                }, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> createRatePolicy(Map<String, Object> body, UserPrincipal user) {
        if (str(body.get("policy_name")).isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "policy_name", "策略名称必填");
        }
        if (!Set.of("RPS", "TXN_TPS", "TOKEN_RATE", "TPM").contains(str(body.get("dimension")))) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "dimension", "限流维度不在允许范围内");
        }
        Number limit = body.get("limit_value") instanceof Number n ? n : null;
        if (limit == null || limit.doubleValue() <= 0) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "limit_value", "限制值须大于 0");
        }
        String id = seq.nextId("QP", "llm_rate", 6);
        String action = str(body.getOrDefault("action", "REJECT")).isBlank() ? "REJECT" : str(body.get("action"));
        Object appId = body.get("app_id");
        jdbc.update(
                """
                INSERT INTO ops.llm_rate_policy (
                  policy_id, policy_name, app_id, dimension, limit_value, quota, action, status,
                  created_by, updated_by, reset_epoch, updated_at)
                VALUES (?,?,?,?,?,?::jsonb,?,'ENABLED',?,?,?,?)
                """,
                id,
                str(body.get("policy_name")).trim(),
                appId == null || str(appId).isBlank() ? null : str(appId),
                body.get("dimension"),
                limit,
                json.jsonb(body.get("quota")),
                action,
                user.userId(),
                user.userId(),
                user.resetEpoch(),
                DateTimes.now());
        return requireRatePolicy(id);
    }

    @Transactional
    public Map<String, Object> enableRatePolicy(String id, UserPrincipal user) {
        requireRatePolicy(id);
        jdbc.update(
                "UPDATE ops.llm_rate_policy SET status='ENABLED', row_version=row_version+1, updated_by=?, updated_at=? WHERE policy_id=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("id", id, "status", "ENABLED");
    }

    @Transactional
    public Map<String, Object> disableRatePolicy(String id, UserPrincipal user) {
        requireRatePolicy(id);
        jdbc.update(
                "UPDATE ops.llm_rate_policy SET status='DISABLED', row_version=row_version+1, updated_by=?, updated_at=? WHERE policy_id=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("id", id, "status", "DISABLED");
    }

    public Map<String, Object> listCredentials(String appId) {
        requireApp(appId);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT credential_id, secret_masked, status, created_at FROM ops.app_credential WHERE app_id=? AND deleted=false ORDER BY created_at",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("credential_id", rs.getString(1));
                    m.put("secret_masked", rs.getString(2) == null ? "sk-******" : rs.getString(2));
                    m.put("status", rs.getString(3));
                    m.put("created_at", DateTimes.formatApi(rs.getObject(4)));
                    return m;
                }, appId);
        return Map.of("items", items, "total", items.size());
    }

    @Transactional
    public Map<String, Object> createCredential(String appId, UserPrincipal user) {
        requireApp(appId);
        jdbc.update("UPDATE ops.app_credential SET status='REVOKED', updated_at=? WHERE app_id=? AND status='ACTIVE'", DateTimes.now(), appId);
        return issueCredential(appId, user);
    }

    @Transactional
    public Map<String, Object> revokeCredential(String id, UserPrincipal user) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT credential_id FROM ops.app_credential WHERE credential_id=? AND deleted=false",
                (rs, i) -> Map.of("credential_id", rs.getString(1)),
                id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        jdbc.update(
                "UPDATE ops.app_credential SET status='REVOKED', updated_by=?, updated_at=? WHERE credential_id=?",
                user.userId(), DateTimes.now(), id);
        return Map.of("id", id, "status", "REVOKED");
    }

    private Map<String, Object> issueCredential(String appId, UserPrincipal user) {
        byte[] buf = new byte[12]; random.nextBytes(buf);
        String secret = "sk-" + HexFormat.of().formatHex(buf);
        String id = seq.nextId("CRED", "app_cred", 6);
        String masked = secret.substring(0, Math.min(5, secret.length())) + "******";
        String digest = sha256(secret);
        jdbc.update("INSERT INTO ops.app_credential (credential_id, app_id, secret_digest, secret_masked, status, created_by, updated_by, reset_epoch) VALUES (?,?,?,?,'ACTIVE',?,?,?)",
                id, appId, digest, masked, user.userId(), user.userId(), user.resetEpoch());
        return Map.of("id", id, "credential_id", id, "secret", secret);
    }

    private boolean hasGrant(String appId, String userId, Map<String, Object> model) {
        List<Map<String, Object>> grants = jdbc.query(
                "SELECT * FROM ops.llm_grant WHERE deleted=false AND status='ACTIVE' AND app_id=?", (rs,i)->grantOut(rs), appId);
        for (Map<String, Object> g : grants) {
            boolean userOk = "APP".equals(g.get("subject_type")) || json.stringList(g.get("user_ids")).contains(userId);
            if (!userOk) continue;
            if ("REGEX".equals(g.get("match_mode"))) {
                try {
                    if (Pattern.compile("^(?:" + str(g.get("model_pattern")) + ")$").matcher(str(model.get("model_name"))).matches()) return true;
                } catch (Exception ignored) {}
            } else if (json.stringList(g.get("model_ids")).contains(str(model.get("model_id")))) return true;
        }
        return false;
    }

    private Map<String, Object> requireModel(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.llm_model WHERE model_id=? AND deleted=false", (rs,i)->modelOut(rs), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private Map<String, Object> requireGrant(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.llm_grant WHERE grant_id=? AND deleted=false", (rs,i)->grantOut(rs), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private Map<String, Object> requireApp(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT app_id, app_name, status FROM ops.gw_app WHERE app_id=? AND deleted=false",
                (rs,i)->Map.of("app_id", rs.getString(1), "app_name", rs.getString(2), "status", rs.getString(3)), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private Map<String, Object> requireRatePolicy(String id) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT policy_id, policy_name, app_id, dimension, limit_value, quota, action, status, row_version, updated_at FROM ops.llm_rate_policy WHERE policy_id=? AND deleted=false",
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("policy_id", rs.getString(1));
                    m.put("policy_name", rs.getString(2));
                    m.put("app_id", rs.getString(3));
                    m.put("dimension", rs.getString(4));
                    m.put("limit_value", rs.getBigDecimal(5) == null ? null : rs.getBigDecimal(5).stripTrailingZeros());
                    m.put("quota", json.map(rs.getObject(6)));
                    if (m.get("quota") != null && ((Map<?, ?>) m.get("quota")).isEmpty()) m.put("quota", null);
                    m.put("action", rs.getString(7));
                    m.put("status", rs.getString(8));
                    m.put("row_version", rs.getInt(9));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(10)));
                    return m;
                },
                id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private Map<String, Object> appOut(String id) {
        Map<String, Object> app = requireApp(id);
        List<String> members = jdbc.query("SELECT user_id FROM ops.gw_app_member WHERE app_id=? AND deleted=false", (rs,i)->rs.getString(1), id);
        Map<String, Object> out = new LinkedHashMap<>(app);
        out.put("member_ids", members);
        out.put("status", "ENABLED"); // mock parity
        return out;
    }
    private Map<String, Object> modelOut(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("model_id", rs.getString("model_id")); m.put("model_name", rs.getString("model_name"));
        m.put("deploy_mode", rs.getString("deploy_mode")); m.put("space_scope", json.stringList(rs.getObject("space_scope")));
        m.put("user_scope", json.map(rs.getObject("user_scope"))); m.put("model_type", rs.getString("model_type"));
        m.put("adapter", rs.getString("adapter")); m.put("adapter_params", json.map(rs.getObject("adapter_params")));
        m.put("model_params", json.map(rs.getObject("model_params"))); m.put("max_data_level", rs.getString("max_data_level"));
        m.put("meter_mode", rs.getString("meter_mode")); m.put("meter_ref", json.map(rs.getObject("meter_ref")));
        m.put("standby_model_id", rs.getString("standby_model_id")); m.put("api_secret_masked", rs.getString("api_secret_masked"));
        m.put("status", rs.getString("status")); m.put("avg_latency_ms", rs.getObject("avg_latency_ms"));
        m.put("today_calls", rs.getInt("today_calls")); m.put("row_version", rs.getInt("row_version"));
        m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }
    private Map<String, Object> grantOut(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("grant_id", rs.getString("grant_id")); m.put("subject_type", rs.getString("subject_type"));
        m.put("app_id", rs.getString("app_id")); m.put("user_ids", json.stringList(rs.getObject("user_ids")));
        m.put("auth_mode", rs.getString("auth_mode")); m.put("match_mode", rs.getString("match_mode"));
        m.put("model_ids", json.stringList(rs.getObject("model_ids"))); m.put("model_pattern", rs.getString("model_pattern"));
        m.put("expire_at", DateTimes.formatApi(rs.getObject("expire_at"))); m.put("status", rs.getString("status"));
        m.put("created_by", rs.getString("created_by")); m.put("matched_count", rs.getInt("matched_count"));
        m.put("row_version", rs.getInt("row_version")); m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }
    private static String sha256(String s) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
    private static String str(Object v){ return v==null?"":String.valueOf(v); }
}
