package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class RoleMenuService {
    private static final Map<String, String[]> ROLE_META = Map.of(
            "R1", new String[] {"运维管理员", "流程、服务目录、监控与告警规则、接口审批"},
            "R4", new String[] {"一线运维工程师", "本组告警、脱敏日志、智能体运行"},
            "R5", new String[] {"服务台坐席", "工单受理、告警分派、回访跟进"},
            "R6", new String[] {"安全与数据管理员", "日志治理、模型授权、知识库与数据集"},
            "R7", new String[] {"普通运维", "受限运维操作"},
            "R8", new String[] {"只读访客", "公开菜单查看"},
            "R2", new String[] {"业务负责人", "业务侧审批与确认"},
            "R3", new String[] {"项目经理", "项目侧审批与确认"});

    private final JdbcTemplate jdbc;

    public RoleMenuService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Map<String, Object>> listRoles() {
        List<Map<String, Object>> roles = jdbc.query(
                """
                SELECT role_code, role_name
                FROM ops.sys_role
                WHERE deleted = false
                ORDER BY role_code
                """,
                (rs, i) -> {
                    String code = rs.getString("role_code");
                    String[] meta = ROLE_META.getOrDefault(code, new String[] {rs.getString("role_name"), ""});
                    Integer count = jdbc.queryForObject(
                            """
                            SELECT COUNT(*) FROM ops.sys_user_role ur
                            JOIN ops.sys_user u ON u.user_id = ur.user_id AND u.deleted = false
                            WHERE ur.role_code = ? AND ur.deleted = false
                            """,
                            Integer.class,
                            code);
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("role", code);
                    row.put("role_code", code);
                    row.put("name", meta[0]);
                    row.put("role_name", meta[0]);
                    row.put("scope", meta[1]);
                    row.put("count", count == null ? 0 : count);
                    row.put("menus", menusForRole(code));
                    row.put("perms", permsForRole(code));
                    return row;
                });
        return roles;
    }

    public Map<String, Object> getRole(String roleCode) {
        ensureRole(roleCode);
        return listRoles().stream()
                .filter(r -> roleCode.equals(r.get("role_code")))
                .findFirst()
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND));
    }

    public List<Map<String, Object>> menusForRole(String roleCode) {
        ensureRole(roleCode);
        UserPrincipal probe = new UserPrincipal(
                "probe", "probe", "probe", "probe", List.of(roleCode), false, 0, 1);
        return MenuCatalog.menusFor(probe);
    }

    public List<String> permsForRole(String roleCode) {
        ensureRole(roleCode);
        UserPrincipal probe = new UserPrincipal(
                "probe", "probe", "probe", "probe", List.of(roleCode), false, 0, 1);
        return MenuCatalog.permsFor(probe);
    }

    public List<Map<String, Object>> fullMenuCatalog() {
        return MenuCatalog.menusFor(new UserPrincipal(
                "admin", "admin", "admin", "admin", List.of("R1"), true, 0, 1));
    }

    private void ensureRole(String roleCode) {
        if (roleCode == null || roleCode.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Integer hit = jdbc.query(
                "SELECT 1 FROM ops.sys_role WHERE role_code = ? AND deleted = false",
                rs -> rs.next() ? 1 : null,
                roleCode);
        if (hit == null) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
    }

    public List<Map<String, Object>> systemUsersView() {
        return jdbc.query(
                """
                SELECT u.user_id, u.person_id, p.name, u.status,
                       (SELECT ur.role_code FROM ops.sys_user_role ur
                        WHERE ur.user_id = u.user_id AND ur.deleted = false
                        ORDER BY ur.role_code LIMIT 1) AS role_code
                FROM ops.sys_user u
                JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                WHERE u.deleted = false
                ORDER BY u.user_id
                """,
                (rs, i) -> {
                    String roleCode = rs.getString("role_code");
                    String roleName = ROLE_META.containsKey(roleCode) ? ROLE_META.get(roleCode)[0] : roleCode;
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("user_id", rs.getString("user_id"));
                    row.put("person_id", rs.getString("person_id"));
                    row.put("name", rs.getString("name"));
                    row.put("role", roleName);
                    row.put("status", rs.getString("status"));
                    return row;
                });
    }

    public List<Map<String, Object>> systemRolesView() {
        Set<String> shown = Set.of("R1", "R4", "R5", "R6", "R8", "R7");
        List<Map<String, Object>> rows = new ArrayList<>();
        for (String code : List.of("R1", "R4", "R5", "R6", "R8", "R7")) {
            if (!shown.contains(code)) {
                continue;
            }
            String[] meta = ROLE_META.get(code);
            Integer count = jdbc.queryForObject(
                    """
                    SELECT COUNT(*) FROM ops.sys_user_role ur
                    JOIN ops.sys_user u ON u.user_id = ur.user_id AND u.deleted = false
                    WHERE ur.role_code = ? AND ur.deleted = false
                    """,
                    Integer.class,
                    code);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("role", code);
            row.put("name", meta[0]);
            row.put("scope", meta[1]);
            row.put("count", count == null ? 0 : count);
            rows.add(row);
        }
        return rows;
    }
}
