package com.centralops.alert;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.fasterxml.jackson.core.type.TypeReference;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EnrichService {
    private static final Set<String> SORT = Set.of("rule_id", "name", "updated_at", "order_no");
    private static final Set<String> PROTECTED = Set.of("ci_id", "card_id", "biz_id", "cluster_id", "module_id",
            "owner_user_id", "claimant_id", "dedup_key", "object_key", "handle_status", "recover_status");
    private static final Set<String> CMDB_MODELS = Set.of("HOST", "NETDEV", "SERVICE");
    private static final Set<String> JSON_FIELDS = Set.of("match", "extract_rules", "match_key", "fill_fields", "replace_rules");
    private static final List<String> FIELDS = List.of(
            "name", "match", "extract_rules", "cmdb_model", "match_key", "fill_fields", "replace_rules", "order_no", "overwrite", "on_miss");

    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public EnrichService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
    }

    /**
     * 按执行顺序把启用规则应用到新告警草稿：可改写 title 与 enrich_attrs。
     *
     * @return 生效的规则编号
     */
    List<String> apply(Map<String, Object> draft, Map<String, Object> attrs) {
        List<String> applied = new ArrayList<>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT * FROM ops.alert_enrich_rule WHERE status = 'ENABLED' AND deleted = false ORDER BY order_no, rule_id")) {
            Map<String, Object> rule = out(row);
            if (!ShieldService.matches(json.map(row.get("match")), draft)) {
                continue;
            }
            Map<String, Object> extracted = extract(rule, draft);
            attrs.putAll(extracted);
            Map<String, Object> host = findHost(rule, extracted, draft);
            fill(rule, host, attrs, "KEEP".equals(rule.get("overwrite")));
            draft.put("title", replaceTitle(rule, String.valueOf(draft.get("title"))));
            jdbc.update("UPDATE ops.alert_enrich_rule SET hits_24h = hits_24h + 1 WHERE rule_id = ?", row.get("rule_id"));
            applied.add((String) row.get("rule_id"));
        }
        return applied;
    }

    /** 规则测试：不落库，返回样例告警丰富前后对比。 */
    public Map<String, Object> test(Map<String, Object> body) {
        Map<String, Object> rule = asMap(body.get("rule"));
        Map<String, Object> sample = asMap(body.get("sample"));
        String raw = AlertValues.text(sample.get("raw_content"));
        if (raw == null) {
            raw = "accel_temp_high host=10.10.8.21 card=2 value=92";
        }
        String title = AlertValues.text(sample.get("title"));
        Map<String, Object> before = new LinkedHashMap<>();
        before.put("title", title == null ? raw : title);
        before.put("raw_content", raw);
        before.put("src_addr", null);

        Map<String, Object> after = new LinkedHashMap<>(before);
        Map<String, Object> attrs = new LinkedHashMap<>();
        after.put("enrich_attrs", attrs);
        Map<String, Object> extracted = extract(rule, before);
        after.putAll(extracted);
        Map<String, Object> host = findHost(rule, extracted, after);
        if (host != null) {
            fill(rule, host, attrs, false);
            after.put("ci_name", host.get("ci_name"));
        }
        after.put("title", replaceTitle(rule, (String) after.get("title")));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("before", before);
        out.put("after", after);
        out.put("matched", host != null);
        return out;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "updated_at", "desc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND lower(name) LIKE ? ");
            args.add("%" + keyword.trim().toLowerCase() + "%");
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.alert_enrich_rule" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.alert_enrich_rule" + where + " ORDER BY " + ss.field() + " " + ss.dir()
                        + ", rule_id ASC LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String id) {
        return out(require(id));
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body);
        String name = AlertValues.text(body.get("name"));
        requireNameFree(name, "");
        String id = seq.nextId("EN", "alert_enrich", 6);
        jdbc.update(
                """
                INSERT INTO ops.alert_enrich_rule (rule_id, status, name, match, extract_rules, cmdb_model, match_key,
                    fill_fields, replace_rules, order_no, overwrite, on_miss, reset_epoch, created_by, updated_by)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                id, "ENABLED".equals(body.get("status")) ? "ENABLED" : "DISABLED", name, json.jsonb(body.get("match")),
                json.jsonb(body.getOrDefault("extract_rules", List.of())), body.get("cmdb_model"), json.jsonb(body.get("match_key")),
                json.jsonb(body.getOrDefault("fill_fields", List.of())), json.jsonb(body.getOrDefault("replace_rules", List.of())),
                body.get("order_no"), body.getOrDefault("overwrite", "KEEP"), body.getOrDefault("on_miss", "MARK_PASS"),
                user.resetEpoch(), user.userId(), user.userId());
        return get(id);
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> row = require(id);
        AlertValues.requireRowVersion(body, row.get("row_version"));
        Map<String, Object> merged = new LinkedHashMap<>(out(row));
        merged.putAll(body);
        validate(merged);
        String name = AlertValues.text(merged.get("name"));
        requireNameFree(name, id);
        List<Object> args = new ArrayList<>();
        for (String f : FIELDS) {
            Object value = "name".equals(f) ? name : merged.get(f);
            args.add(JSON_FIELDS.contains(f) ? json.jsonb(value) : value);
        }
        args.add(user.userId());
        args.add(DateTimes.now());
        args.add(id);
        args.add(row.get("row_version"));
        int updated = jdbc.update(
                "UPDATE ops.alert_enrich_rule SET " + String.join(" = ?, ", FIELDS)
                        + " = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE rule_id = ? AND row_version = ?",
                args.toArray());
        if (updated != 1) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        require(id);
        jdbc.update(
                "UPDATE ops.alert_enrich_rule SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE rule_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> setStatus(String id, String want, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> row = require(id);
        AlertValues.requireRowVersion(body, row.get("row_version"));
        if (want.equals(row.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        int updated = jdbc.update(
                "UPDATE ops.alert_enrich_rule SET status = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE rule_id = ? AND row_version = ?",
                want, user.userId(), DateTimes.now(), id, row.get("row_version"));
        if (updated != 1) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("status", want);
        out.put("row_version", ((Number) row.get("row_version")).intValue() + 1);
        return out;
    }

    @Transactional
    public Map<String, Object> reorder(Map<String, Object> body, UserPrincipal user) {
        if (!(body.get("items") instanceof List<?> items)) {
            throw AlertValues.invalid();
        }
        for (Object o : items) {
            if (!(o instanceof Map<?, ?> it) || AlertValues.text(it.get("rule_id")) == null || !AlertValues.isInt(it.get("order_no"))) {
                throw AlertValues.invalid();
            }
        }
        for (Object o : items) {
            Map<?, ?> it = (Map<?, ?>) o;
            jdbc.update(
                    "UPDATE ops.alert_enrich_rule SET order_no = ?, updated_by = ?, row_version = row_version + 1 WHERE rule_id = ? AND deleted = false",
                    it.get("order_no"), user.userId(), it.get("rule_id"));
        }
        List<Map<String, Object>> sorted = jdbc.queryForList(
                        "SELECT * FROM ops.alert_enrich_rule WHERE deleted = false ORDER BY order_no, rule_id")
                .stream().map(this::out).toList();
        return Map.of("items", sorted);
    }

    static void validate(Map<String, Object> b) {
        if (AlertValues.text(b.get("name")) == null || !AlertValues.isInt(b.get("order_no"))
                || ((Number) b.get("order_no")).longValue() < 1) {
            throw AlertValues.invalid();
        }
        for (Object o : AlertValues.list(b.get("extract_rules"))) {
            if (o instanceof Map<?, ?> x && "REGEX".equals(x.get("method"))) {
                if (!(x.get("pattern") instanceof String pattern)) {
                    throw AlertValues.invalid();
                }
                try {
                    Pattern.compile(pattern);
                } catch (PatternSyntaxException ex) {
                    throw AlertValues.invalid();
                }
            }
        }
        for (Object o : AlertValues.list(b.get("fill_fields"))) {
            if (o instanceof Map<?, ?> x && x.get("target") != null && PROTECTED.contains(String.valueOf(x.get("target")))) {
                throw AlertValues.invalid();
            }
        }
        Object model = b.get("cmdb_model");
        if (model != null && !"".equals(model) && !CMDB_MODELS.contains(String.valueOf(model))) {
            throw AlertValues.invalid();
        }
    }

    static Map<String, Object> extract(Map<String, Object> rule, Map<String, Object> source) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (Object o : AlertValues.list(rule.get("extract_rules"))) {
            if (!(o instanceof Map<?, ?> x) || !"REGEX".equals(x.get("method")) || !(x.get("pattern") instanceof String pattern)) {
                continue;
            }
            Object from = source.get(x.get("source") == null ? "raw_content" : String.valueOf(x.get("source")));
            if (from == null) {
                continue;
            }
            try {
                Matcher m = Pattern.compile(pattern).matcher(String.valueOf(from));
                if (m.find()) {
                    String field = x.get("field") == null ? "src_addr" : String.valueOf(x.get("field"));
                    out.put(field, m.groupCount() > 0 && m.group(1) != null ? m.group(1) : m.group());
                }
            } catch (PatternSyntaxException ex) {
                // 测试中的草稿规则可能尚未通过校验，跳过该提取项。
            }
        }
        return out;
    }

    static String replaceTitle(Map<String, Object> rule, String title) {
        String out = title;
        for (Object o : AlertValues.list(rule.get("replace_rules"))) {
            if (o instanceof Map<?, ?> x && "title".equals(x.get("field")) && x.get("from") instanceof String from && !from.isEmpty()) {
                out = out.replace(from, x.get("to") == null ? "" : String.valueOf(x.get("to")));
            }
        }
        return out;
    }

    private Map<String, Object> findHost(Map<String, Object> rule, Map<String, Object> extracted, Map<String, Object> source) {
        Map<String, Object> key = asMap(rule.get("match_key"));
        String alertField = key.get("alert_field") == null ? "src_addr" : String.valueOf(key.get("alert_field"));
        Object value = extracted.containsKey(alertField) ? extracted.get(alertField) : source.get(alertField);
        if (value == null) {
            return null;
        }
        String column = "hostname".equals(key.get("ci_field")) ? "h.hostname" : "h.intranet_ip";
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT c.ci_name, h.room, b.biz_id, b.biz_name, b.svc_level,
                       (SELECT p.name FROM ops.cmdb_maintainer mt JOIN ops.cmdb_person p ON p.person_id = mt.person_id
                        WHERE mt.ci_id = h.ci_id AND mt.status = 'ACTIVE' AND mt.is_primary AND mt.deleted = false) AS owner_name
                FROM ops.cmdb_host h
                JOIN ops.cmdb_ci c ON c.ci_id = h.ci_id
                JOIN ops.cmdb_module m ON m.module_id = h.module_id
                JOIN ops.cmdb_cluster cl ON cl.cluster_id = m.cluster_id
                JOIN ops.cmdb_biz b ON b.biz_id = cl.biz_id
                WHERE h.deleted = false AND
                """ + column + " = ?",
                String.valueOf(value));
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private static void fill(Map<String, Object> rule, Map<String, Object> host, Map<String, Object> attrs, boolean keep) {
        if (host == null) {
            return;
        }
        for (Object o : AlertValues.list(rule.get("fill_fields"))) {
            if (!(o instanceof Map<?, ?> f) || f.get("attr") == null) {
                continue;
            }
            String attr = String.valueOf(f.get("attr"));
            String target = Objects.toString(f.get("target"), attr);
            if (PROTECTED.contains(target) || (keep && attrs.get(target) != null)) {
                continue;
            }
            attrs.put(target, host.get(attr));
        }
    }

    private static Map<String, Object> asMap(Object value) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (value instanceof Map<?, ?> m) {
            m.forEach((k, v) -> out.put(String.valueOf(k), v));
        }
        return out;
    }

    private void requireNameFree(String name, String selfId) {
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.alert_enrich_rule WHERE name = ? AND rule_id <> ? AND deleted = false",
                Integer.class, name, selfId);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
    }

    private Map<String, Object> out(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("rule_id", r.get("rule_id"));
        m.put("status", r.get("status"));
        for (String f : FIELDS) {
            m.put(f, JSON_FIELDS.contains(f)
                    ? json.read(r.get(f), new TypeReference<Object>() {})
                    : r.get(f));
        }
        m.put("row_version", r.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(r.get("updated_at")));
        m.put("hits_24h", r.get("hits_24h"));
        m.put("match_rate", r.get("match_rate") == null ? null : ((Number) r.get("match_rate")).doubleValue());
        return m;
    }

    private Map<String, Object> require(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.alert_enrich_rule WHERE rule_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }
}
