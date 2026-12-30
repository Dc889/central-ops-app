package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.fasterxml.jackson.core.type.TypeReference;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CatalogService {
    private static final TypeReference<Object> ANY = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final P3Json json;
    private final SeqSupport seq;
    private final AccessGuard access;

    public CatalogService(JdbcTemplate jdbc, P3Json json, SeqSupport seq, AccessGuard access) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.access = access;
    }

    public List<Map<String, Object>> templates() {
        return P3Values.CATALOG_TEMPLATES;
    }

    public Map<String, Object> tree() {
        return Map.of("nodes", treeOf(treeRows()));
    }

    public Map<String, Object> get(String id) {
        return out(require(id));
    }

    public Map<String, Object> portalTree(UserPrincipal user) {
        List<Map<String, Object>> visible = treeRows().stream()
                .filter(c -> "ONLINE".equals(c.get("status")))
                .filter(c -> "CATEGORY".equals(c.get("node_type")) || visible(c, user))
                .toList();
        return Map.of("nodes", prune(treeOf(visible)));
    }

    public Map<String, Object> portalItem(String id, UserPrincipal user) {
        Map<String, Object> c = require(id);
        if (!"ONLINE".equals(c.get("status")) || !visible(c, user)) {
            access.denyWithMessage(user, "您没有该服务项的访问权限");
        }
        Map<String, Object> m = out(c);
        m.put("can_submit", true);
        return m;
    }

    public Map<String, Object> stats(String catalogId) {
        boolean all = catalogId == null || catalogId.isEmpty();
        Map<String, Object> counts = jdbc.queryForMap(
                """
                SELECT COUNT(*) AS apply_count,
                       COUNT(*) FILTER (WHERE status IN ('FINISHED', 'CLOSED')) AS finished_count
                FROM ops.ticket
                WHERE deleted = false
                """
                        + (all ? "" : " AND catalog_id = ?"),
                all ? new Object[0] : new Object[] {catalogId});
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("catalog_id", catalogId);
        m.put("apply_count", counts.get("apply_count"));
        m.put("finished_count", counts.get("finished_count"));
        return m;
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body, null);
        String name = P3Values.text(body.get("name"));
        String nodeType = P3Values.text(body.get("node_type"));
        boolean item = "ITEM".equals(nodeType);
        String parentId = idOf(body.get("parent_id"));
        requireUniqueName(parentId, name, null);
        Integer siblings = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.svc_catalog WHERE parent_id IS NOT DISTINCT FROM ?::varchar AND deleted = false",
                Integer.class, parentId);
        int sortNo = body.get("sort_no") == null
                ? (siblings == null ? 0 : siblings) + 1
                : P3Values.asInt(body.get("sort_no"));
        String id = seq.nextId("CAT", "catalog", 6);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.svc_catalog (
                    catalog_id, parent_id, node_type, name, template_id, flow_id, sla_id, biz_scope, acl,
                    status, sort_no, description, icon, reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,?,?,?,?,?,'OFFLINE',?,?,?,?,?,?,?,?)
                """,
                id, parentId, nodeType, name, idOf(body.get("template_id")),
                item ? idOf(body.get("flow_id")) : null, item ? idOf(body.get("sla_id")) : null,
                json.jsonb(body.get("biz_scope") == null ? List.of() : body.get("biz_scope")),
                json.jsonb(body.get("acl")), sortNo,
                P3Values.text(body.get("description")), P3Values.text(body.get("icon")),
                user.resetEpoch(), user.userId(), user.userId(), now, now);
        return get(id);
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> c = require(id);
        int rv = requireVersion(body, c);
        if (body.containsKey("node_type") && !c.get("node_type").equals(body.get("node_type"))) {
            P3Values.invalid("node_type", "节点类型创建后不可修改");
        }
        validate(body, c);
        if (body.containsKey("name")) {
            c.put("name", P3Values.text(body.get("name")));
        }
        for (String f : List.of("parent_id", "template_id", "flow_id", "sla_id")) {
            if (body.containsKey(f)) {
                c.put(f, idOf(body.get(f)));
            }
        }
        for (String f : List.of("description", "icon")) {
            if (body.containsKey(f)) {
                c.put(f, P3Values.text(body.get(f)));
            }
        }
        if (body.containsKey("name") || body.containsKey("parent_id")) {
            requireUniqueName((String) c.get("parent_id"), (String) c.get("name"), id);
        }
        if (body.containsKey("biz_scope")) {
            c.put("biz_scope", body.get("biz_scope") == null ? List.of() : body.get("biz_scope"));
        }
        if (body.containsKey("acl")) {
            c.put("acl", body.get("acl"));
        }
        if (body.get("sort_no") != null) {
            c.put("sort_no", P3Values.asInt(body.get("sort_no")));
        }
        int updated = jdbc.update(
                """
                UPDATE ops.svc_catalog
                SET parent_id = ?, name = ?, template_id = ?, flow_id = ?, sla_id = ?, biz_scope = ?, acl = ?,
                    sort_no = ?, description = ?, icon = ?, updated_by = ?, updated_at = ?,
                    row_version = row_version + 1
                WHERE catalog_id = ? AND row_version = ? AND deleted = false
                """,
                c.get("parent_id"), c.get("name"), c.get("template_id"), c.get("flow_id"), c.get("sla_id"),
                json.jsonb(json.read(c.get("biz_scope"), ANY)), json.jsonb(json.read(c.get("acl"), ANY)),
                c.get("sort_no"), c.get("description"), c.get("icon"), user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        Map<String, Object> c = require(id);
        if ("ONLINE".equals(c.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "已上架的目录须先下架再删除");
        }
        Integer children = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.svc_catalog WHERE parent_id = ? AND deleted = false", Integer.class, id);
        if (children != null && children > 0) {
            throw new ApiException(ErrorCode.IN_USE, "分类下仍有子节点，不能删除");
        }
        jdbc.update(
                "UPDATE ops.svc_catalog SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE catalog_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> online(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> c = require(id);
        int rv = requireVersion(body, c);
        if ("ONLINE".equals(c.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "目录已上架");
        }
        if (c.get("parent_id") != null) {
            Map<String, Object> parent = find((String) c.get("parent_id"));
            if (parent != null && !"ONLINE".equals(parent.get("status"))) {
                throw new ApiException(ErrorCode.STATE_CONFLICT, "上级分类未上架");
            }
        }
        if ("ITEM".equals(c.get("node_type")) && !flowPublished((String) c.get("flow_id"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "绑定流程不可用");
        }
        return changeStatus(id, rv, "ONLINE", user);
    }

    @Transactional
    public Map<String, Object> offline(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> c = require(id);
        int rv = requireVersion(body, c);
        if (!"ONLINE".equals(c.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "目录已下架");
        }
        return changeStatus(id, rv, "OFFLINE", user);
    }

    /** 目录访问权限判定，提单与门户共用。用户组授权按申请人角色 R7 放行。 */
    boolean visible(Map<String, Object> catalog, UserPrincipal user) {
        if (user.hasAnyRole("R1")) {
            return true;
        }
        for (Map<String, Object> a : json.mapList(catalog.get("acl"))) {
            boolean hit = switch (String.valueOf(a.get("subject_type"))) {
                case "ALL" -> true;
                case "ROLE" -> user.hasAnyRole(String.valueOf(a.get("subject_id")));
                case "USER" -> user.userId().equals(a.get("subject_id"));
                case "GROUP" -> user.hasAnyRole("R7");
                default -> false;
            };
            if (hit) {
                return true;
            }
        }
        return false;
    }

    private Map<String, Object> changeStatus(String id, int rv, String status, UserPrincipal user) {
        int updated = jdbc.update(
                """
                UPDATE ops.svc_catalog
                SET status = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE catalog_id = ? AND row_version = ? AND deleted = false
                """,
                status, user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return Map.of("id", id, "status", status, "row_version", rv + 1);
    }

    /** self 为空表示新建，否则为修改，仅校验请求中出现的字段。 */
    private void validate(Map<String, Object> body, Map<String, Object> self) {
        boolean create = self == null;
        if (create || body.containsKey("name")) {
            String name = P3Values.text(body.get("name"));
            if (name == null || name.isEmpty() || name.length() > 50) {
                P3Values.invalid("name", "请填写目录名称（不超过 50 字）");
            }
        }
        Object nodeType = create ? body.get("node_type") : self.get("node_type");
        if (!"CATEGORY".equals(nodeType) && !"ITEM".equals(nodeType)) {
            P3Values.invalid("node_type", "节点类型须为分类或服务项");
        }
        if (create || body.containsKey("acl")) {
            boolean wellFormed = body.get("acl") instanceof List<?> acl
                    && !(create && acl.isEmpty())
                    && acl.stream().allMatch(Map.class::isInstance);
            if (!wellFormed) {
                P3Values.invalid("acl", "请设置访问权限");
            }
        }
        String parentId = idOf(body.get("parent_id"));
        if (parentId != null) {
            Map<String, Object> parent = find(parentId);
            if (parent == null) {
                P3Values.invalid("parent_id", "上级目录不存在");
            }
            if (!"CATEGORY".equals(parent.get("node_type"))) {
                P3Values.invalid("parent_id", "上级只能是分类");
            }
            if (!create && parentId.equals(self.get("catalog_id"))) {
                P3Values.invalid("parent_id", "上级不能是自己");
            }
        }
        if ("ITEM".equals(nodeType)
                && (create || body.containsKey("flow_id"))
                && !flowPublished(idOf(body.get("flow_id")))) {
            P3Values.invalid("flow_id", "服务项须绑定已发布流程");
        }
        String slaId = idOf(body.get("sla_id"));
        if (slaId != null) {
            Integer enabled = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.sla_policy WHERE sla_id = ? AND status = 'ENABLED' AND deleted = false",
                    Integer.class, slaId);
            if (enabled == null || enabled == 0) {
                P3Values.invalid("sla_id", "只能关联启用中的 SLA");
            }
        }
        if (body.get("description") != null && String.valueOf(body.get("description")).length() > 200) {
            P3Values.invalid("description", "服务说明不超过 200 字");
        }
        if (body.get("biz_scope") != null && !(body.get("biz_scope") instanceof List<?>)) {
            P3Values.invalid("biz_scope", "适用业务系统格式不正确");
        }
        if (body.get("sort_no") != null) {
            P3Values.requireInt(body.get("sort_no"), "sort_no", "排序号须为整数");
        }
    }

    private boolean flowPublished(String flowId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.flow_def WHERE flow_id = ? AND status = 'PUBLISHED' AND deleted = false",
                Integer.class, flowId);
        return n != null && n > 0;
    }

    private void requireUniqueName(String parentId, String name, String selfId) {
        Integer dup = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.svc_catalog
                WHERE parent_id IS NOT DISTINCT FROM ?::varchar AND name = ? AND catalog_id <> ? AND deleted = false
                """,
                Integer.class, parentId, name, selfId == null ? "" : selfId);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
    }

    private static int requireVersion(Map<String, Object> body, Map<String, Object> row) {
        Object supplied = body.get("row_version");
        if (!P3Values.isInt(supplied)) {
            P3Values.invalid("row_version", "须携带并发版本");
        }
        int current = ((Number) row.get("row_version")).intValue();
        if (((Number) supplied).longValue() != current) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return current;
    }

    private static String idOf(Object value) {
        String id = P3Values.text(value);
        return id == null || id.isEmpty() ? null : id;
    }

    private List<Map<String, Object>> treeRows() {
        return jdbc.queryForList(
                """
                SELECT c.*, f.flow_name, s.sla_name
                FROM ops.svc_catalog c
                LEFT JOIN ops.flow_def f ON f.flow_id = c.flow_id AND f.deleted = false
                LEFT JOIN ops.sla_policy s ON s.sla_id = c.sla_id AND s.deleted = false
                WHERE c.deleted = false
                ORDER BY c.sort_no, c.catalog_id
                """);
    }

    private List<Map<String, Object>> treeOf(List<Map<String, Object>> rows) {
        Map<String, List<Map<String, Object>>> byParent = new HashMap<>();
        for (Map<String, Object> row : rows) {
            byParent.computeIfAbsent((String) row.get("parent_id"), k -> new ArrayList<>()).add(row);
        }
        return children(null, byParent);
    }

    private List<Map<String, Object>> children(String parentId, Map<String, List<Map<String, Object>>> byParent) {
        List<Map<String, Object>> nodes = new ArrayList<>();
        for (Map<String, Object> row : byParent.getOrDefault(parentId, List.of())) {
            Map<String, Object> node = out(row);
            node.put("flow_name", row.get("flow_name"));
            node.put("sla_name", row.get("sla_name"));
            node.put("children", children((String) row.get("catalog_id"), byParent));
            nodes.add(node);
        }
        return nodes;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> prune(List<Map<String, Object>> nodes) {
        List<Map<String, Object>> kept = new ArrayList<>();
        for (Map<String, Object> node : nodes) {
            boolean item = "ITEM".equals(node.get("node_type"));
            List<Map<String, Object>> children = prune((List<Map<String, Object>>) node.get("children"));
            if (item || !children.isEmpty()) {
                node.put("can_submit", item);
                node.put("children", children);
                kept.add(node);
            }
        }
        return kept;
    }

    private Map<String, Object> find(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.svc_catalog WHERE catalog_id = ? AND deleted = false", id);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private Map<String, Object> require(String id) {
        Map<String, Object> row = find(id);
        if (row == null) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return row;
    }

    private Map<String, Object> out(Map<String, Object> row) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String f : List.of("catalog_id", "parent_id", "node_type", "name", "template_id", "flow_id", "sla_id")) {
            m.put(f, row.get(f));
        }
        m.put("biz_scope", json.read(row.get("biz_scope"), ANY));
        m.put("acl", json.read(row.get("acl"), ANY));
        for (String f : List.of("status", "sort_no", "description", "icon", "row_version")) {
            m.put(f, row.get(f));
        }
        m.put("updated_at", DateTimes.formatApi(row.get("updated_at")));
        return m;
    }
}
