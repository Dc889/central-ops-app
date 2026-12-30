package com.centralops.cmdb;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Queue;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CmdbService {
    private static final Set<String> CI_SORT_FIELDS = Set.of("ci_id", "ci_name", "updated_at");
    private static final Set<String> BIZ_SORT_FIELDS =
            Set.of("biz_id", "biz_name", "updated_at", "biz_level", "lifecycle");
    private static final Set<String> CI_TYPES = Set.of("HOST", "NETDEV", "SERVICE");
    private static final Set<String> REL_TYPES = Set.of("RUNS_ON", "DEPENDS_ON", "CONNECTS_TO");
    private static final Set<String> BIZ_LEVELS = Set.of("L1", "L2", "L3");
    private static final Set<String> LIFECYCLES = Set.of("BUILDING", "RUNNING", "CHANGING", "OFFLINE");
    private static final Set<String> RUN_STATUS = Set.of("ONLINE", "OFFLINE");

    private final JdbcTemplate jdbc;
    private final AuditService audits;
    private final SessionService sessions;

    public CmdbService(JdbcTemplate jdbc, AuditService audits, SessionService sessions) {
        this.jdbc = jdbc;
        this.audits = audits;
        this.sessions = sessions;
    }

    public Map<String, Object> listBiz(Integer page, Integer pageSize, String keyword, String sort, String bizLevel) {
        int pageNo = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec sortSpec = PageSupport.parseSort(sort, BIZ_SORT_FIELDS, "updated_at", "desc");

        StringBuilder where = new StringBuilder(" WHERE b.deleted = false ");
        List<Object> args = new ArrayList<>();
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        if (!kw.isEmpty()) {
            where.append(" AND lower(b.biz_name) LIKE ? ");
            args.add("%" + kw + "%");
        }
        if (bizLevel != null && !bizLevel.isBlank()) {
            where.append(" AND b.biz_level = ? ");
            args.add(bizLevel);
        }
        String orderExpr = switch (sortSpec.field()) {
            case "biz_id" -> "b.biz_id";
            case "biz_name" -> "b.biz_name";
            case "biz_level" -> "b.biz_level";
            case "lifecycle" -> "b.lifecycle";
            default -> "b.updated_at";
        };
        String orderBy = " ORDER BY " + orderExpr + " " + sortSpec.dir() + ", b.biz_id ASC ";
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.cmdb_biz b " + where, Integer.class, args.toArray());
        int safeTotal = total == null ? 0 : total;
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((pageNo - 1) * size);
        List<Map<String, Object>> items = jdbc.query(
                """
                SELECT b.biz_id, b.biz_name, b.org_id, b.project_id, b.supplier_id, b.owner_user_id,
                       b.ops_owner_user_id, b.lifecycle, b.biz_level, b.svc_level, b.row_version, b.updated_at
                FROM ops.cmdb_biz b
                """
                        + where + orderBy + " LIMIT ? OFFSET ?",
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    for (String col : List.of(
                            "biz_id", "biz_name", "org_id", "project_id", "supplier_id", "owner_user_id",
                            "ops_owner_user_id", "lifecycle", "biz_level", "svc_level")) {
                        row.put(col, rs.getObject(col));
                    }
                    row.put("row_version", rs.getInt("row_version"));
                    row.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
                    return row;
                },
                pageArgs.toArray());
        return PageSupport.pageData(items, safeTotal, pageNo, size);
    }

    public Map<String, Object> getTree(String bizId) {
        StringBuilder where = new StringBuilder(" WHERE b.deleted = false ");
        List<Object> args = new ArrayList<>();
        if (bizId != null && !bizId.isBlank()) {
            where.append(" AND b.biz_id = ? ");
            args.add(bizId);
        }
        List<Map<String, Object>> nodes = jdbc.query(
                """
                SELECT b.biz_id, b.biz_name, c.cluster_id, c.cluster_name, m.module_id, m.module_name,
                       h.ci_id AS host_ci_id, ci.ci_name AS host_name
                FROM ops.cmdb_biz b
                LEFT JOIN ops.cmdb_cluster c ON c.biz_id = b.biz_id AND c.deleted = false
                LEFT JOIN ops.cmdb_module m ON m.cluster_id = c.cluster_id AND m.deleted = false
                LEFT JOIN ops.cmdb_host h ON h.module_id = m.module_id AND h.deleted = false
                LEFT JOIN ops.cmdb_ci ci ON ci.ci_id = h.ci_id AND ci.deleted = false
                """
                        + where + " ORDER BY b.biz_id, c.cluster_id, m.module_id, h.ci_id ",
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("biz_id", rs.getString("biz_id"));
                    row.put("biz_name", rs.getString("biz_name"));
                    row.put("cluster_id", rs.getString("cluster_id"));
                    row.put("cluster_name", rs.getString("cluster_name"));
                    row.put("module_id", rs.getString("module_id"));
                    row.put("module_name", rs.getString("module_name"));
                    row.put("host_ci_id", rs.getString("host_ci_id"));
                    row.put("host_name", rs.getString("host_name"));
                    return row;
                },
                args.toArray());
        return Map.of("nodes", nodes);
    }

    @Transactional
    public Map<String, Object> updateBiz(
            String bizId, Map<String, Object> body, UserPrincipal operator, HttpServletRequest request) {
        if (body == null || body.get("row_version") == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Set<String> allowed = Set.of("row_version", "owner_user_id", "ops_owner_user_id", "biz_level", "lifecycle");
        if (!allowed.containsAll(body.keySet())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        int rowVersion = ((Number) body.get("row_version")).intValue();
        List<Map<String, Object>> found = jdbc.queryForList(
                "SELECT * FROM ops.cmdb_biz WHERE biz_id = ? AND deleted = false FOR UPDATE", bizId);
        if (found.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> current = found.getFirst();
        if (((Number) current.get("row_version")).intValue() != rowVersion) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        String owner = body.containsKey("owner_user_id")
                ? stringOrNull(body.get("owner_user_id"))
                : (String) current.get("owner_user_id");
        String opsOwner = body.containsKey("ops_owner_user_id")
                ? stringOrNull(body.get("ops_owner_user_id"))
                : (String) current.get("ops_owner_user_id");
        String level = body.containsKey("biz_level")
                ? stringOrNull(body.get("biz_level"))
                : (String) current.get("biz_level");
        String lifecycle = body.containsKey("lifecycle")
                ? stringOrNull(body.get("lifecycle"))
                : (String) current.get("lifecycle");
        if (owner == null || owner.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (level == null || !BIZ_LEVELS.contains(level) || lifecycle == null || !LIFECYCLES.contains(lifecycle)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        OffsetDateTime now = DateTimes.now();
        int updated = jdbc.update(
                """
                UPDATE ops.cmdb_biz
                SET owner_user_id = ?, ops_owner_user_id = ?, biz_level = ?, lifecycle = ?,
                    updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE biz_id = ? AND row_version = ? AND deleted = false
                """,
                owner, opsOwner, level, lifecycle, now, operator.userId(), bizId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        Map<String, Object> data = jdbc.query(
                        """
                        SELECT biz_id, biz_name, org_id, project_id, supplier_id, owner_user_id,
                               ops_owner_user_id, lifecycle, biz_level, svc_level, row_version, updated_at
                        FROM ops.cmdb_biz WHERE biz_id = ? AND deleted = false
                        """,
                        (rs, i) -> {
                            Map<String, Object> row = new LinkedHashMap<>();
                            for (String col : List.of(
                                    "biz_id", "biz_name", "org_id", "project_id", "supplier_id", "owner_user_id",
                                    "ops_owner_user_id", "lifecycle", "biz_level", "svc_level")) {
                                row.put(col, rs.getObject(col));
                            }
                            row.put("row_version", rs.getInt("row_version"));
                            row.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
                            return row;
                        },
                        bizId)
                .getFirst();
        audits.success(operator, "BIZ", bizId, "UPDATE", data, request);
        return data;
    }

    public Map<String, Object> listCis(
            Integer page,
            Integer pageSize,
            String keyword,
            String sort,
            String ciType,
            String bizId,
            String deviceModel,
            String runStatus) {
        int pageNo = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec sortSpec = PageSupport.parseSort(sort, CI_SORT_FIELDS, "updated_at", "desc");

        StringBuilder where = new StringBuilder(" WHERE c.deleted = false ");
        List<Object> args = new ArrayList<>();
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        if (!kw.isEmpty()) {
            where.append(" AND lower(c.ci_name) LIKE ? ");
            args.add("%" + kw + "%");
        }
        if (ciType != null && !ciType.isBlank()) {
            where.append(" AND c.ci_type = ? ");
            args.add(ciType);
        }
        if (bizId != null && !bizId.isBlank()) {
            where.append(" AND COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) = ? ");
            args.add(bizId);
        }
        if (deviceModel != null && !deviceModel.isBlank()) {
            where.append(" AND h.device_model = ? ");
            args.add(deviceModel);
        }
        if (runStatus != null && !runStatus.isBlank()) {
            where.append(" AND h.run_status = ? ");
            args.add(runStatus);
        }

        String from = """
                FROM ops.cmdb_ci c
                LEFT JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                LEFT JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                LEFT JOIN ops.cmdb_netdev n ON n.ci_id = c.ci_id AND n.deleted = false
                LEFT JOIN ops.cmdb_service s ON s.ci_id = c.ci_id AND s.deleted = false
                LEFT JOIN ops.cmdb_host sh ON sh.ci_id = s.host_ci_id AND sh.deleted = false
                LEFT JOIN ops.v_host_biz svc_biz ON svc_biz.ci_id = s.host_ci_id
                LEFT JOIN ops.cmdb_biz b ON b.biz_id = COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AND b.deleted = false
                LEFT JOIN ops.cmdb_maintainer m ON m.ci_id = c.ci_id AND m.deleted = false
                    AND m.status = 'ACTIVE' AND m.is_primary = true
                LEFT JOIN ops.cmdb_person mp ON mp.person_id = m.person_id AND mp.deleted = false
                """;

        String orderExpr = switch (sortSpec.field()) {
            case "ci_id" -> "c.ci_id";
            case "ci_name" -> "c.ci_name";
            default -> "c.updated_at";
        };
        String orderBy = " ORDER BY " + orderExpr + " " + sortSpec.dir() + ", c.ci_id ASC ";

        Integer total = jdbc.queryForObject("SELECT COUNT(*) " + from + where, Integer.class, args.toArray());
        int safeTotal = total == null ? 0 : total;
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((pageNo - 1) * size);
        List<Map<String, Object>> items = jdbc.query(
                """
                SELECT c.ci_id, c.ci_type, c.ci_name,
                       COALESCE(h.intranet_ip, n.mgmt_ip, sh.intranet_ip) AS ip,
                       COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AS biz_id,
                       b.biz_name,
                       h.device_model,
                       h.run_status,
                       mp.name AS primary_maintainer
                """
                        + from + where + orderBy + " LIMIT ? OFFSET ?",
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("ci_id", rs.getString("ci_id"));
                    row.put("ci_type", rs.getString("ci_type"));
                    row.put("ci_name", rs.getString("ci_name"));
                    row.put("ip", rs.getString("ip"));
                    row.put("biz_id", rs.getString("biz_id"));
                    row.put("biz_name", rs.getString("biz_name"));
                    row.put("device_model", rs.getString("device_model"));
                    row.put("run_status", rs.getString("run_status"));
                    row.put("primary_maintainer", rs.getString("primary_maintainer"));
                    return row;
                },
                pageArgs.toArray());
        return PageSupport.pageData(items, safeTotal, pageNo, size);
    }

    public Map<String, Object> getCi(String ciId) {
        List<Map<String, Object>> found = jdbc.query(
                """
                SELECT c.ci_id, c.ci_type, c.ci_name, c.row_version,
                       COALESCE(h.intranet_ip, n.mgmt_ip, sh.intranet_ip) AS ip,
                       COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AS biz_id,
                       b.biz_name,
                       h.device_model,
                       h.run_status,
                       mp.name AS primary_maintainer,
                       h.hostname, h.bmc_ip, h.vendor, h.os, h.cpu_cores, h.mem_gb, h.disk_gb,
                       h.room, h.rack, h.rack_unit, h.rack_date, h.warranty_date, h.card_count, h.module_id,
                       n.device_name, n.mgmt_ip, n.owner_user_id, n.row_version AS netdev_row_version,
                       s.process_name, s.start_cmd, s.port, s.protocol, s.health_check, s.host_ci_id
                FROM ops.cmdb_ci c
                LEFT JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                LEFT JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                LEFT JOIN ops.cmdb_netdev n ON n.ci_id = c.ci_id AND n.deleted = false
                LEFT JOIN ops.cmdb_service s ON s.ci_id = c.ci_id AND s.deleted = false
                LEFT JOIN ops.cmdb_host sh ON sh.ci_id = s.host_ci_id AND sh.deleted = false
                LEFT JOIN ops.v_host_biz svc_biz ON svc_biz.ci_id = s.host_ci_id
                LEFT JOIN ops.cmdb_biz b ON b.biz_id = COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AND b.deleted = false
                LEFT JOIN ops.cmdb_maintainer m ON m.ci_id = c.ci_id AND m.deleted = false
                    AND m.status = 'ACTIVE' AND m.is_primary = true
                LEFT JOIN ops.cmdb_person mp ON mp.person_id = m.person_id AND mp.deleted = false
                WHERE c.ci_id = ? AND c.deleted = false
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    for (String col : List.of(
                            "ci_id", "ci_type", "ci_name", "ip", "biz_id", "biz_name", "device_model",
                            "run_status", "primary_maintainer", "hostname", "bmc_ip", "vendor", "os",
                            "room", "rack", "rack_unit", "device_name", "mgmt_ip", "owner_user_id",
                            "process_name", "start_cmd", "protocol", "health_check", "host_ci_id", "module_id")) {
                        row.put(col, rs.getObject(col));
                    }
                    row.put("row_version", rs.getObject("row_version"));
                    row.put("netdev_row_version", rs.getObject("netdev_row_version"));
                    row.put("cpu_cores", rs.getObject("cpu_cores"));
                    row.put("mem_gb", rs.getObject("mem_gb"));
                    row.put("disk_gb", rs.getObject("disk_gb"));
                    row.put("rack_date", rs.getObject("rack_date"));
                    row.put("warranty_date", rs.getObject("warranty_date"));
                    row.put("card_count", rs.getObject("card_count"));
                    row.put("port", rs.getObject("port"));
                    return row;
                },
                ciId);
        if (found.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> raw = found.getFirst();
        Map<String, Object> ci = new LinkedHashMap<>();
        for (String key : List.of(
                "ci_id", "ci_type", "ci_name", "ip", "biz_id", "biz_name", "device_model", "run_status", "primary_maintainer")) {
            ci.put(key, raw.get(key));
        }
        ci.put("row_version", raw.get("row_version"));

        Map<String, Object> detail = new LinkedHashMap<>();
        String type = (String) raw.get("ci_type");
        if ("HOST".equals(type)) {
            for (String key : List.of(
                    "hostname", "bmc_ip", "vendor", "device_model", "os", "cpu_cores", "mem_gb", "disk_gb",
                    "room", "rack", "rack_unit", "run_status", "rack_date", "warranty_date", "card_count", "module_id")) {
                detail.put(key, raw.get(key));
            }
            detail.put("intranet_ip", raw.get("ip"));
        } else if ("NETDEV".equals(type)) {
            for (String key : List.of("device_name", "mgmt_ip", "biz_id", "owner_user_id")) {
                detail.put(key, raw.get(key));
            }
            detail.put("row_version", raw.get("netdev_row_version"));
        } else if ("SERVICE".equals(type)) {
            for (String key : List.of("process_name", "start_cmd", "port", "protocol", "health_check", "host_ci_id")) {
                detail.put(key, raw.get(key));
            }
        }

        List<Map<String, Object>> cards = jdbc.query(
                """
                SELECT card_id, slot_no, chip_model, vram_gb, rated_watt, driver_ver, firmware_ver, health_status
                FROM ops.cmdb_card
                WHERE ci_id = ? AND deleted = false
                ORDER BY slot_no
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("card_id", rs.getString("card_id"));
                    row.put("slot_no", rs.getInt("slot_no"));
                    row.put("chip_model", rs.getString("chip_model"));
                    row.put("vram_gb", rs.getObject("vram_gb"));
                    row.put("rated_watt", rs.getObject("rated_watt"));
                    row.put("driver_ver", rs.getString("driver_ver"));
                    row.put("firmware_ver", rs.getString("firmware_ver"));
                    row.put("health_status", rs.getString("health_status"));
                    return row;
                },
                ciId);

        List<Map<String, Object>> ports = jdbc.query(
                """
                SELECT port_id, port_no, bandwidth, host_ci_id
                FROM ops.cmdb_net_port
                WHERE netdev_ci_id = ? AND deleted = false
                ORDER BY port_no
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("port_id", rs.getString("port_id"));
                    row.put("port_no", rs.getString("port_no"));
                    row.put("bandwidth", rs.getString("bandwidth"));
                    row.put("host_ci_id", rs.getString("host_ci_id"));
                    return row;
                },
                ciId);

        List<Map<String, Object>> maintainers = jdbc.query(
                """
                SELECT p.name, CASE WHEN m.is_primary THEN 'PRIMARY' ELSE 'SECONDARY' END AS role
                FROM ops.cmdb_maintainer m
                JOIN ops.cmdb_person p ON p.person_id = m.person_id AND p.deleted = false
                WHERE m.ci_id = ? AND m.deleted = false AND m.status = 'ACTIVE'
                ORDER BY m.is_primary DESC, p.name
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("name", rs.getString("name"));
                    row.put("role", rs.getString("role"));
                    return row;
                },
                ciId);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("ci", ci);
        data.put("detail", detail);
        data.put("cards", cards);
        data.put("ports", ports);
        data.put("maintainers", maintainers);
        return data;
    }

    public Map<String, Object> getRelations(String ciId, Integer depth) {
        ensureCiExists(ciId);
        int d = depth == null ? 2 : depth;
        if (d < 1 || d > 3) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Set<String> visited = new LinkedHashSet<>();
        Map<String, Map<String, Object>> nodes = new LinkedHashMap<>();
        List<Map<String, Object>> edges = new ArrayList<>();
        Queue<String> queue = new ArrayDeque<>();
        Map<String, Integer> dist = new HashMap<>();
        queue.add(ciId);
        dist.put(ciId, 0);
        visited.add(ciId);
        addNode(nodes, ciId);

        while (!queue.isEmpty()) {
            String current = queue.poll();
            int curDist = dist.get(current);
            if (curDist >= d) {
                continue;
            }
            List<Map<String, Object>> rels = jdbc.queryForList(
                    """
                    SELECT rel_id, src_ci_id, dst_ci_id, rel_type
                    FROM ops.cmdb_relation
                    WHERE deleted = false AND valid_to IS NULL
                      AND (src_ci_id = ? OR dst_ci_id = ?)
                    """,
                    current,
                    current);
            for (Map<String, Object> rel : rels) {
                String src = (String) rel.get("src_ci_id");
                String dst = (String) rel.get("dst_ci_id");
                String other = current.equals(src) ? dst : src;
                Map<String, Object> edge = new LinkedHashMap<>();
                edge.put("rel_id", rel.get("rel_id"));
                edge.put("src_ci_id", src);
                edge.put("dst_ci_id", dst);
                edge.put("rel_type", rel.get("rel_type"));
                edge.put("derived", false);
                edges.add(edge);
                if (!visited.contains(other)) {
                    visited.add(other);
                    dist.put(other, curDist + 1);
                    queue.add(other);
                    addNode(nodes, other);
                }
            }
            // 派生包含关系：SERVICE RUNS_ON HOST 已在关系表；HOST 归属业务通过拓扑派生 CONTAINS
            List<Map<String, Object>> hostBiz = jdbc.queryForList(
                    """
                    SELECT h.ci_id, hb.biz_id
                    FROM ops.cmdb_host h
                    JOIN ops.v_host_biz hb ON hb.ci_id = h.ci_id
                    WHERE h.ci_id = ? AND h.deleted = false
                    """,
                    current);
            for (Map<String, Object> hb : hostBiz) {
                String biz = (String) hb.get("biz_id");
                if (biz == null) {
                    continue;
                }
                Map<String, Object> edge = new LinkedHashMap<>();
                edge.put("rel_id", "DERIVED-" + biz + "-" + current);
                edge.put("src_ci_id", current);
                edge.put("dst_ci_id", biz);
                edge.put("rel_type", "BELONGS_TO");
                edge.put("derived", true);
                edges.add(edge);
            }
        }

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("nodes", new ArrayList<>(nodes.values()));
        data.put("edges", edges);
        return data;
    }

    @Transactional
    public Map<String, Object> createCi(Map<String, Object> body, UserPrincipal operator, HttpServletRequest request) {
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String ciType = stringOrNull(body.get("ci_type"));
        String ciName = stringOrNull(body.get("ci_name"));
        if (ciType == null || !CI_TYPES.contains(ciType) || ciName == null || ciName.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String ciId = stringOrNull(body.get("ci_id"));
        if (ciId == null || ciId.isBlank()) {
            ciId = ciType.substring(0, 1) + UUID.randomUUID().toString().replace("-", "").substring(0, 11).toUpperCase();
        }
        Integer exists = jdbc.query(
                "SELECT 1 FROM ops.cmdb_ci WHERE ci_id = ?",
                rs -> rs.next() ? 1 : null,
                ciId);
        if (exists != null) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        int epoch = sessions.currentResetEpoch();
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.cmdb_ci (ci_id, ci_type, ci_name, reset_epoch, created_by, updated_by, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                ciId, ciType, ciName, epoch, operator.userId(), operator.userId(), now);
        switch (ciType) {
            case "HOST" -> insertHost(ciId, body, epoch, operator.userId());
            case "NETDEV" -> insertNetdev(ciId, body, epoch, operator.userId());
            case "SERVICE" -> insertService(ciId, body, epoch, operator.userId());
            default -> throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Map<String, Object> data = getCi(ciId);
        audits.success(operator, "CI", ciId, "CREATE", Map.of("ci_type", ciType, "ci_name", ciName), request);
        return data;
    }

    @Transactional
    public Map<String, Object> updateCi(
            String ciId, Map<String, Object> body, UserPrincipal operator, HttpServletRequest request) {
        if (body == null || body.get("row_version") == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        int rowVersion = ((Number) body.get("row_version")).intValue();
        List<Map<String, Object>> found = jdbc.queryForList(
                "SELECT ci_id, ci_type, ci_name, row_version FROM ops.cmdb_ci WHERE ci_id = ? AND deleted = false FOR UPDATE",
                ciId);
        if (found.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> current = found.getFirst();
        if (((Number) current.get("row_version")).intValue() != rowVersion) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        String ciType = (String) current.get("ci_type");
        String ciName = body.containsKey("ci_name") ? stringOrNull(body.get("ci_name")) : (String) current.get("ci_name");
        if (ciName == null || ciName.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        OffsetDateTime now = DateTimes.now();
        int updated = jdbc.update(
                """
                UPDATE ops.cmdb_ci
                SET ci_name = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE ci_id = ? AND row_version = ? AND deleted = false
                """,
                ciName, now, operator.userId(), ciId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        switch (ciType) {
            case "HOST" -> updateHost(ciId, body, operator.userId(), now);
            case "NETDEV" -> updateNetdevFields(ciId, body, operator.userId(), now);
            case "SERVICE" -> updateService(ciId, body, operator.userId(), now);
            default -> {
            }
        }
        Map<String, Object> data = getCi(ciId);
        audits.success(operator, "CI", ciId, "UPDATE", Map.of("ci_name", ciName), request);
        return data;
    }

    @Transactional
    public Map<String, Object> deleteOrOfflineCi(
            String ciId, Map<String, Object> body, UserPrincipal operator, HttpServletRequest request) {
        if (body == null || body.get("row_version") == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        int rowVersion = ((Number) body.get("row_version")).intValue();
        String mode = body.get("mode") == null ? "OFFLINE" : String.valueOf(body.get("mode"));
        List<Map<String, Object>> found = jdbc.queryForList(
                "SELECT ci_id, ci_type, row_version FROM ops.cmdb_ci WHERE ci_id = ? AND deleted = false FOR UPDATE",
                ciId);
        if (found.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> current = found.getFirst();
        if (((Number) current.get("row_version")).intValue() != rowVersion) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        OffsetDateTime now = DateTimes.now();
        String ciType = (String) current.get("ci_type");
        if ("OFFLINE".equalsIgnoreCase(mode) && "HOST".equals(ciType)) {
            jdbc.update(
                    """
                    UPDATE ops.cmdb_host
                    SET run_status = 'OFFLINE', updated_at = ?, updated_by = ?, row_version = row_version + 1
                    WHERE ci_id = ? AND deleted = false
                    """,
                    now, operator.userId(), ciId);
            jdbc.update(
                    """
                    UPDATE ops.cmdb_ci
                    SET updated_at = ?, updated_by = ?, row_version = row_version + 1
                    WHERE ci_id = ? AND row_version = ? AND deleted = false
                    """,
                    now, operator.userId(), ciId, rowVersion);
            Map<String, Object> data = Map.of("id", ciId, "status", "OFFLINE", "row_version", rowVersion + 1);
            audits.success(operator, "CI", ciId, "OFFLINE", data, request);
            return data;
        }
        if (!"DELETE".equalsIgnoreCase(mode)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        int updated = jdbc.update(
                """
                UPDATE ops.cmdb_ci
                SET deleted = true, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE ci_id = ? AND row_version = ? AND deleted = false
                """,
                now, operator.userId(), ciId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        jdbc.update(
                "UPDATE ops.cmdb_host SET deleted = true, updated_at = ?, updated_by = ? WHERE ci_id = ? AND deleted = false",
                now, operator.userId(), ciId);
        jdbc.update(
                "UPDATE ops.cmdb_netdev SET deleted = true, updated_at = ?, updated_by = ? WHERE ci_id = ? AND deleted = false",
                now, operator.userId(), ciId);
        jdbc.update(
                "UPDATE ops.cmdb_service SET deleted = true, updated_at = ?, updated_by = ? WHERE ci_id = ? AND deleted = false",
                now, operator.userId(), ciId);
        jdbc.update(
                """
                UPDATE ops.cmdb_relation
                SET valid_to = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE valid_to IS NULL AND deleted = false AND (src_ci_id = ? OR dst_ci_id = ?)
                """,
                now, now, operator.userId(), ciId, ciId);
        Map<String, Object> data = Map.of("deleted", true, "id", ciId, "row_version", rowVersion + 1);
        audits.success(operator, "CI", ciId, "DELETE", data, request);
        return data;
    }

    @Transactional
    public Map<String, Object> updateNetdevOwner(
            String ciId, Integer rowVersion, String ownerUserId, UserPrincipal operator, HttpServletRequest request) {
        if (rowVersion == null || ownerUserId == null || ownerUserId.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        List<Map<String, Object>> found = jdbc.queryForList(
                """
                SELECT n.ci_id, n.row_version, c.ci_type
                FROM ops.cmdb_netdev n
                JOIN ops.cmdb_ci c ON c.ci_id = n.ci_id AND c.deleted = false
                WHERE n.ci_id = ? AND n.deleted = false
                FOR UPDATE OF n
                """,
                ciId);
        if (found.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        if (((Number) found.getFirst().get("row_version")).intValue() != rowVersion) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        ensureUserExists(ownerUserId);
        OffsetDateTime now = DateTimes.now();
        int updated = jdbc.update(
                """
                UPDATE ops.cmdb_netdev
                SET owner_user_id = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE ci_id = ? AND row_version = ? AND deleted = false
                """,
                ownerUserId, now, operator.userId(), ciId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        Map<String, Object> data = Map.of("id", ciId, "status", "UPDATED", "row_version", rowVersion + 1);
        audits.success(operator, "NETDEV", ciId, "UPDATE", Map.of("owner_user_id", ownerUserId), request);
        return data;
    }

    @Transactional
    public Map<String, Object> createRelation(Map<String, Object> body, UserPrincipal operator, HttpServletRequest request) {
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String src = stringOrNull(body.get("src_ci_id"));
        String dst = stringOrNull(body.get("dst_ci_id"));
        String relType = stringOrNull(body.get("rel_type"));
        if (src == null || dst == null || relType == null || !REL_TYPES.contains(relType) || src.equals(dst)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        ensureCiExists(src);
        ensureCiExists(dst);
        Integer dup = jdbc.query(
                """
                SELECT 1 FROM ops.cmdb_relation
                WHERE src_ci_id = ? AND dst_ci_id = ? AND rel_type = ? AND valid_to IS NULL AND deleted = false
                """,
                rs -> rs.next() ? 1 : null,
                src,
                dst,
                relType);
        if (dup != null) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        String relId = "REL-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.cmdb_relation (
                    rel_id, src_ci_id, dst_ci_id, rel_type, valid_from, source, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, ?, ?, 'MANUAL', ?, ?, ?)
                """,
                relId, src, dst, relType, now, sessions.currentResetEpoch(), operator.userId(), operator.userId());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("rel_id", relId);
        data.put("src_ci_id", src);
        data.put("dst_ci_id", dst);
        data.put("rel_type", relType);
        audits.success(operator, "RELATION", relId, "CREATE", data, request);
        return data;
    }

    @Transactional
    public Map<String, Object> deleteRelation(String relId, UserPrincipal operator, HttpServletRequest request) {
        List<Map<String, Object>> found = jdbc.queryForList(
                """
                SELECT rel_id FROM ops.cmdb_relation
                WHERE rel_id = ? AND deleted = false AND valid_to IS NULL
                FOR UPDATE
                """,
                relId);
        if (found.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                UPDATE ops.cmdb_relation
                SET valid_to = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE rel_id = ?
                """,
                now, now, operator.userId(), relId);
        Map<String, Object> data = Map.of("deleted", true, "rel_id", relId);
        audits.success(operator, "RELATION", relId, "DELETE", data, request);
        return data;
    }

    public Map<String, Object> getQuality(String bizId, String from, String to) {
        StringBuilder where = new StringBuilder(" WHERE c.deleted = false ");
        List<Object> args = new ArrayList<>();
        if (bizId != null && !bizId.isBlank()) {
            where.append(" AND COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) = ? ");
            args.add(bizId);
        }
        // from/to 预留给后续时间窗质量统计；当前口径按存量配置项计算。
        Objects.requireNonNullElse(from, "");
        Objects.requireNonNullElse(to, "");
        Integer total = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM ops.cmdb_ci c
                LEFT JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                LEFT JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                LEFT JOIN ops.cmdb_netdev n ON n.ci_id = c.ci_id AND n.deleted = false
                LEFT JOIN ops.cmdb_service s ON s.ci_id = c.ci_id AND s.deleted = false
                LEFT JOIN ops.v_host_biz svc_biz ON svc_biz.ci_id = s.host_ci_id
                """
                        + where,
                Integer.class,
                args.toArray());
        if (total == null || total == 0) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("completeness", null);
            empty.put("match_rate", null);
            empty.put("coverage", null);
            return empty;
        }
        Integer complete = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM ops.cmdb_ci c
                LEFT JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                LEFT JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                LEFT JOIN ops.cmdb_netdev n ON n.ci_id = c.ci_id AND n.deleted = false
                LEFT JOIN ops.cmdb_service s ON s.ci_id = c.ci_id AND s.deleted = false
                LEFT JOIN ops.v_host_biz svc_biz ON svc_biz.ci_id = s.host_ci_id
                LEFT JOIN ops.cmdb_maintainer m ON m.ci_id = c.ci_id AND m.deleted = false
                    AND m.status = 'ACTIVE' AND m.is_primary = true
                """
                        + where
                        + """
                 AND (
                    (c.ci_type = 'HOST' AND h.intranet_ip IS NOT NULL AND hb.biz_id IS NOT NULL AND m.person_id IS NOT NULL)
                    OR (c.ci_type = 'NETDEV' AND n.mgmt_ip IS NOT NULL AND n.biz_id IS NOT NULL)
                    OR (c.ci_type = 'SERVICE' AND s.host_ci_id IS NOT NULL)
                 )
                """,
                Integer.class,
                args.toArray());
        Integer withMaintainer = jdbc.queryForObject(
                """
                SELECT COUNT(DISTINCT c.ci_id)
                FROM ops.cmdb_ci c
                LEFT JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                LEFT JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                LEFT JOIN ops.cmdb_netdev n ON n.ci_id = c.ci_id AND n.deleted = false
                LEFT JOIN ops.cmdb_service s ON s.ci_id = c.ci_id AND s.deleted = false
                LEFT JOIN ops.v_host_biz svc_biz ON svc_biz.ci_id = s.host_ci_id
                JOIN ops.cmdb_maintainer m ON m.ci_id = c.ci_id AND m.deleted = false AND m.status = 'ACTIVE'
                """
                        + where,
                Integer.class,
                args.toArray());
        double completeness = round((complete == null ? 0 : complete) * 1.0 / total);
        double coverage = round((withMaintainer == null ? 0 : withMaintainer) * 1.0 / total);
        // 告警资产匹配率依赖告警表；P1 无无告警流水时按覆盖率同口径返回。
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("completeness", completeness);
        data.put("match_rate", coverage);
        data.put("coverage", coverage);
        return data;
    }

    public List<Map<String, Object>> listOptions(String kind, String catalogId, String bizId) {
        if (kind == null || kind.isBlank() || (!"BIZ".equals(kind) && !"HOST".equals(kind))) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Objects.requireNonNullElse(catalogId, "");
        if ("HOST".equals(kind) && (bizId == null || bizId.isBlank())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if ("BIZ".equals(kind)) {
            return jdbc.query(
                    """
                    SELECT b.biz_id AS id, b.biz_name AS label, b.biz_level, p.name AS owner_name
                    FROM ops.cmdb_biz b
                    LEFT JOIN ops.sys_user u ON u.user_id = b.owner_user_id AND u.deleted = false
                    LEFT JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                    WHERE b.deleted = false
                    ORDER BY b.biz_id
                    """,
                    (rs, i) -> {
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("id", rs.getString("id"));
                        row.put("label", rs.getString("label"));
                        row.put("biz_level", rs.getString("biz_level"));
                        row.put("owner_name", rs.getString("owner_name"));
                        return row;
                    });
        }
        return jdbc.query(
                """
                SELECT c.ci_id AS id, c.ci_name AS label, b.biz_level, mp.name AS owner_name
                FROM ops.cmdb_ci c
                JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                JOIN ops.cmdb_biz b ON b.biz_id = hb.biz_id AND b.deleted = false
                LEFT JOIN ops.cmdb_maintainer m ON m.ci_id = c.ci_id AND m.deleted = false
                    AND m.status = 'ACTIVE' AND m.is_primary = true
                LEFT JOIN ops.cmdb_person mp ON mp.person_id = m.person_id AND mp.deleted = false
                WHERE c.deleted = false AND c.ci_type = 'HOST' AND hb.biz_id = ?
                ORDER BY c.ci_id
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("id", rs.getString("id"));
                    row.put("label", rs.getString("label"));
                    row.put("biz_level", rs.getString("biz_level"));
                    row.put("owner_name", rs.getString("owner_name"));
                    return row;
                },
                bizId);
    }

    private void insertHost(String ciId, Map<String, Object> body, int epoch, String operatorId) {
        String moduleId = stringOrNull(body.get("module_id"));
        String hostname = stringOrNull(body.get("hostname"));
        String intranetIp = stringOrNull(body.get("intranet_ip"));
        String deviceModel = stringOrNull(body.get("device_model"));
        String os = stringOrNull(body.get("os"));
        String runStatus = stringOrNull(body.get("run_status"));
        if (moduleId == null || hostname == null || intranetIp == null || deviceModel == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (os == null) {
            os = "Linux";
        }
        if (runStatus == null) {
            runStatus = "ONLINE";
        }
        if (!RUN_STATUS.contains(runStatus)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        ensureModule(moduleId);
        ensureDeviceModel(deviceModel);
        jdbc.update(
                """
                INSERT INTO ops.cmdb_host (
                    ci_id, module_id, hostname, intranet_ip, device_model, os, run_status, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                ciId, moduleId, hostname, intranetIp, deviceModel, os, runStatus, epoch, operatorId, operatorId);
    }

    private void insertNetdev(String ciId, Map<String, Object> body, int epoch, String operatorId) {
        String deviceName = stringOrNull(body.get("device_name"));
        String mgmtIp = stringOrNull(body.get("mgmt_ip"));
        String bizId = stringOrNull(body.get("biz_id"));
        String owner = stringOrNull(body.get("owner_user_id"));
        if (deviceName == null || mgmtIp == null || bizId == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        ensureBiz(bizId);
        if (owner != null) {
            ensureUserExists(owner);
        }
        jdbc.update(
                """
                INSERT INTO ops.cmdb_netdev (
                    ci_id, device_name, mgmt_ip, biz_id, owner_user_id, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                ciId, deviceName, mgmtIp, bizId, owner, epoch, operatorId, operatorId);
    }

    private void insertService(String ciId, Map<String, Object> body, int epoch, String operatorId) {
        String processName = stringOrNull(body.get("process_name"));
        String startCmd = stringOrNull(body.get("start_cmd"));
        Object portObj = body.get("port");
        String hostCiId = stringOrNull(body.get("host_ci_id"));
        if (processName == null || startCmd == null || portObj == null || hostCiId == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        ensureCiExists(hostCiId);
        int port = ((Number) portObj).intValue();
        String protocol = stringOrNull(body.get("protocol"));
        String health = stringOrNull(body.get("health_check"));
        if (protocol == null) {
            protocol = "TCP";
        }
        if (health == null) {
            health = "/health";
        }
        jdbc.update(
                """
                INSERT INTO ops.cmdb_service (
                    ci_id, process_name, start_cmd, port, protocol, health_check, host_ci_id, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                ciId, processName, startCmd, port, protocol, health, hostCiId, epoch, operatorId, operatorId);
        // 默认建立 RUNS_ON 关系
        jdbc.update(
                """
                INSERT INTO ops.cmdb_relation (
                    rel_id, src_ci_id, dst_ci_id, rel_type, valid_from, source, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, 'RUNS_ON', ?, 'SYNC', ?, ?, ?)
                """,
                "REL-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                ciId,
                hostCiId,
                DateTimes.now(),
                epoch,
                operatorId,
                operatorId);
    }

    private void updateHost(String ciId, Map<String, Object> body, String operatorId, OffsetDateTime now) {
        Map<String, Object> host = jdbc.queryForList(
                        "SELECT * FROM ops.cmdb_host WHERE ci_id = ? AND deleted = false FOR UPDATE", ciId)
                .stream()
                .findFirst()
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND));
        String runStatus = body.containsKey("run_status")
                ? stringOrNull(body.get("run_status"))
                : (String) host.get("run_status");
        String deviceModel = body.containsKey("device_model")
                ? stringOrNull(body.get("device_model"))
                : (String) host.get("device_model");
        String os = body.containsKey("os") ? stringOrNull(body.get("os")) : (String) host.get("os");
        String hostname = body.containsKey("hostname")
                ? stringOrNull(body.get("hostname"))
                : body.containsKey("ci_name")
                        ? stringOrNull(body.get("ci_name"))
                        : (String) host.get("hostname");
        if (runStatus == null || !RUN_STATUS.contains(runStatus) || deviceModel == null || os == null
                || hostname == null || hostname.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        jdbc.update(
                """
                UPDATE ops.cmdb_host
                SET hostname = ?, run_status = ?, device_model = ?, os = ?,
                    updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE ci_id = ? AND deleted = false
                """,
                hostname, runStatus, deviceModel, os, now, operatorId, ciId);
    }

    private void updateNetdevFields(String ciId, Map<String, Object> body, String operatorId, OffsetDateTime now) {
        if (body.containsKey("owner_user_id")) {
            String owner = stringOrNull(body.get("owner_user_id"));
            if (owner != null) {
                ensureUserExists(owner);
            }
            jdbc.update(
                    """
                    UPDATE ops.cmdb_netdev
                    SET owner_user_id = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                    WHERE ci_id = ? AND deleted = false
                    """,
                    owner, now, operatorId, ciId);
        }
        if (body.containsKey("device_name")) {
            String name = stringOrNull(body.get("device_name"));
            if (name == null || name.isBlank()) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED);
            }
            jdbc.update(
                    """
                    UPDATE ops.cmdb_netdev
                    SET device_name = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                    WHERE ci_id = ? AND deleted = false
                    """,
                    name, now, operatorId, ciId);
        }
    }

    private void updateService(String ciId, Map<String, Object> body, String operatorId, OffsetDateTime now) {
        if (body.containsKey("health_check") || body.containsKey("start_cmd") || body.containsKey("port")) {
            Map<String, Object> svc = jdbc.queryForList(
                            "SELECT * FROM ops.cmdb_service WHERE ci_id = ? AND deleted = false FOR UPDATE", ciId)
                    .stream()
                    .findFirst()
                    .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND));
            String health = body.containsKey("health_check")
                    ? stringOrNull(body.get("health_check"))
                    : (String) svc.get("health_check");
            String start = body.containsKey("start_cmd")
                    ? stringOrNull(body.get("start_cmd"))
                    : (String) svc.get("start_cmd");
            int port = body.containsKey("port")
                    ? ((Number) body.get("port")).intValue()
                    : ((Number) svc.get("port")).intValue();
            jdbc.update(
                    """
                    UPDATE ops.cmdb_service
                    SET health_check = ?, start_cmd = ?, port = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                    WHERE ci_id = ? AND deleted = false
                    """,
                    health, start, port, now, operatorId, ciId);
        }
    }

    private void addNode(Map<String, Map<String, Object>> nodes, String ciId) {
        if (nodes.containsKey(ciId)) {
            return;
        }
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT ci_id, ci_type, ci_name FROM ops.cmdb_ci WHERE ci_id = ? AND deleted = false",
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("ci_id", rs.getString("ci_id"));
                    row.put("ci_type", rs.getString("ci_type"));
                    row.put("ci_name", rs.getString("ci_name"));
                    return row;
                },
                ciId);
        if (!rows.isEmpty()) {
            nodes.put(ciId, rows.getFirst());
        }
    }

    private void ensureCiExists(String ciId) {
        Integer hit = jdbc.query(
                "SELECT 1 FROM ops.cmdb_ci WHERE ci_id = ? AND deleted = false",
                rs -> rs.next() ? 1 : null,
                ciId);
        if (hit == null) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
    }

    private void ensureBiz(String bizId) {
        Integer hit = jdbc.query(
                "SELECT 1 FROM ops.cmdb_biz WHERE biz_id = ? AND deleted = false",
                rs -> rs.next() ? 1 : null,
                bizId);
        if (hit == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
    }

    private void ensureModule(String moduleId) {
        Integer hit = jdbc.query(
                "SELECT 1 FROM ops.cmdb_module WHERE module_id = ? AND deleted = false",
                rs -> rs.next() ? 1 : null,
                moduleId);
        if (hit == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
    }

    private void ensureDeviceModel(String model) {
        Integer hit = jdbc.query(
                "SELECT 1 FROM ops.cmdb_device_model WHERE device_model = ? AND deleted = false",
                rs -> rs.next() ? 1 : null,
                model);
        if (hit == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
    }

    private void ensureUserExists(String userId) {
        Integer hit = jdbc.query(
                "SELECT 1 FROM ops.sys_user WHERE user_id = ? AND deleted = false",
                rs -> rs.next() ? 1 : null,
                userId);
        if (hit == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
    }

    private static String stringOrNull(Object value) {
        if (value == null) {
            return null;
        }
        String text = String.valueOf(value).trim();
        return text.isEmpty() ? null : text;
    }

    private static double round(double value) {
        return Math.round(value * 10000.0) / 10000.0;
    }
}
