package com.centralops.cmdb;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class CmdbService {
    private static final Set<String> SORT_FIELDS = Set.of("ci_id", "ci_name", "updated_at");
    private static final Set<Integer> PAGE_SIZES = Set.of(20, 50, 100);

    private final JdbcTemplate jdbc;

    public CmdbService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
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
        int pageNo = page == null ? 1 : page;
        int size = pageSize == null ? 20 : pageSize;
        if (pageNo < 1) {
            reject();
        }
        if (!PAGE_SIZES.contains(size)) {
            reject();
        }
        String sortField = "updated_at";
        String sortDir = "desc";
        if (sort != null && !sort.isBlank()) {
            String[] parts = sort.split(":", 2);
            if (parts.length != 2 || !SORT_FIELDS.contains(parts[0]) || !("asc".equals(parts[1]) || "desc".equals(parts[1]))) {
                reject();
            }
            sortField = parts[0];
            sortDir = parts[1];
        }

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

        String orderExpr = switch (sortField) {
            case "ci_id" -> "c.ci_id";
            case "ci_name" -> "c.ci_name";
            default -> "c.updated_at";
        };
        String orderBy = " ORDER BY " + orderExpr + " " + sortDir + ", c.ci_id ASC ";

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

        Map<String, Object> pageData = new LinkedHashMap<>();
        pageData.put("items", items);
        pageData.put("total", safeTotal);
        pageData.put("page", pageNo);
        pageData.put("page_size", size);
        return pageData;
    }

    public Map<String, Object> getCi(String ciId) {
        List<Map<String, Object>> found = jdbc.query(
                """
                SELECT c.ci_id, c.ci_type, c.ci_name,
                       COALESCE(h.intranet_ip, n.mgmt_ip, sh.intranet_ip) AS ip,
                       COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AS biz_id,
                       b.biz_name,
                       h.device_model,
                       h.run_status,
                       mp.name AS primary_maintainer,
                       h.hostname, h.bmc_ip, h.vendor, h.os, h.cpu_cores, h.mem_gb, h.disk_gb,
                       h.room, h.rack, h.rack_unit, h.rack_date, h.warranty_date, h.card_count,
                       n.device_name, n.mgmt_ip, n.owner_user_id,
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
                            "process_name", "start_cmd", "protocol", "health_check", "host_ci_id")) {
                        row.put(col, rs.getObject(col));
                    }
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

        Map<String, Object> detail = new LinkedHashMap<>();
        String type = (String) raw.get("ci_type");
        if ("HOST".equals(type)) {
            for (String key : List.of(
                    "hostname", "bmc_ip", "vendor", "device_model", "os", "cpu_cores", "mem_gb", "disk_gb",
                    "room", "rack", "rack_unit", "run_status", "rack_date", "warranty_date", "card_count")) {
                detail.put(key, raw.get(key));
            }
            detail.put("intranet_ip", raw.get("ip"));
        } else if ("NETDEV".equals(type)) {
            for (String key : List.of("device_name", "mgmt_ip", "biz_id", "owner_user_id")) {
                detail.put(key, raw.get(key));
            }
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

    private static void reject() {
        throw new ApiException(ErrorCode.VALIDATION_FAILED);
    }
}
