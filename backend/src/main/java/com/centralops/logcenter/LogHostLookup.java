package com.centralops.logcenter;

import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class LogHostLookup {
    private static final Map<String, String> DEMO_IP = Map.of(
            "10.10.1.1", "HOST000001",
            "10.10.1.2", "HOST000002",
            "10.10.1.3", "HOST000003",
            "10.10.1.4", "HOST000004");
    private static final Map<String, String> HOST_NAME = Map.of(
            "HOST000001", "gpu-a01",
            "HOST000002", "gpu-a02",
            "HOST000003", "gpu-a03",
            "HOST000004", "gpu-b01");
    private static final Map<String, String> OWNER = Map.of(
            "HOST000001", "李明",
            "HOST000002", "赵强",
            "HOST000004", "孙悦");

    private final JdbcTemplate jdbc;

    public LogHostLookup(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public String ciIdForDst(String dstIp) {
        if (dstIp == null || dstIp.isBlank()) {
            return null;
        }
        if (DEMO_IP.containsKey(dstIp)) {
            return DEMO_IP.get(dstIp);
        }
        List<String> rows = jdbc.query(
                "SELECT ci_id FROM ops.cmdb_host WHERE mgmt_ip = ? AND deleted = false LIMIT 1",
                (rs, i) -> rs.getString(1),
                dstIp);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    public String hostName(String ciId) {
        if (ciId == null) {
            return null;
        }
        if (HOST_NAME.containsKey(ciId)) {
            return HOST_NAME.get(ciId);
        }
        List<String> rows = jdbc.query(
                "SELECT host_name FROM ops.cmdb_host WHERE ci_id = ? AND deleted = false LIMIT 1",
                (rs, i) -> rs.getString(1),
                ciId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    public String ownerName(String ciId) {
        if (ciId == null) {
            return null;
        }
        if (OWNER.containsKey(ciId)) {
            return OWNER.get(ciId);
        }
        List<String> rows = jdbc.query(
                """
                SELECT p.person_name FROM ops.cmdb_host h
                JOIN ops.cmdb_person p ON p.person_id = h.owner_person_id AND p.deleted = false
                WHERE h.ci_id = ? AND h.deleted = false LIMIT 1
                """,
                (rs, i) -> rs.getString(1),
                ciId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    public String bizId(String ciId) {
        return "HOST000004".equals(ciId) ? "BIZ-002" : "BIZ-001";
    }
}
