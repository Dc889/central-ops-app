package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class DictService {
    private static final Set<String> KINDS = Set.of(
            "DEPT", "COMPANY", "FUNC_GROUP", "ROLE", "DEVICE_MODEL", "SERVICE_LEVEL", "PROJECT", "ORG");

    private final JdbcTemplate jdbc;

    public DictService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Map<String, Object>> list(String kind) {
        if (kind == null || kind.isBlank() || !KINDS.contains(kind)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return switch (kind) {
            case "ROLE" -> jdbc.query(
                    """
                    SELECT role_code AS code, role_name AS label
                    FROM ops.sys_role
                    WHERE deleted = false
                    ORDER BY role_code
                    """,
                    (rs, i) -> item(rs.getString("code"), rs.getString("label")));
            case "COMPANY" -> jdbc.query(
                    """
                    SELECT company_id AS code, company_name AS label
                    FROM ops.cmdb_company
                    WHERE deleted = false
                    ORDER BY company_id
                    """,
                    (rs, i) -> item(rs.getString("code"), rs.getString("label")));
            case "FUNC_GROUP" -> jdbc.query(
                    """
                    SELECT func_group_id AS code, group_name AS label
                    FROM ops.cmdb_func_group
                    WHERE deleted = false
                    ORDER BY func_group_id
                    """,
                    (rs, i) -> item(rs.getString("code"), rs.getString("label")));
            case "DEVICE_MODEL" -> jdbc.query(
                    """
                    SELECT device_model AS code, device_model AS label
                    FROM ops.cmdb_device_model
                    WHERE deleted = false
                    ORDER BY device_model
                    """,
                    (rs, i) -> item(rs.getString("code"), rs.getString("label")));
            case "PROJECT" -> jdbc.query(
                    """
                    SELECT project_id AS code, biz_name AS label
                    FROM ops.cmdb_biz
                    WHERE deleted = false
                    ORDER BY project_id
                    """,
                    (rs, i) -> item(rs.getString("code"), rs.getString("label")));
            case "ORG" -> jdbc.query(
                    """
                    SELECT org_id AS code, org_name AS label
                    FROM ops.cmdb_org
                    WHERE deleted = false
                    ORDER BY org_id
                    """,
                    (rs, i) -> item(rs.getString("code"), rs.getString("label")));
            case "DEPT", "SERVICE_LEVEL" -> List.of();
            default -> throw new ApiException(ErrorCode.VALIDATION_FAILED);
        };
    }

    private static Map<String, Object> item(String code, String label) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("code", code);
        row.put("label", label);
        return row;
    }
}
