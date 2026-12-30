package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 前端「系统与权限」页面对齐 mock/server.mjs：GET /api/v1/system/{users|roles|audit}。
 */
@RestController
public class SystemController {
    private final RoleMenuService roles;
    private final AuditQueryService audits;
    private final AccessGuard access;

    public SystemController(RoleMenuService roles, AuditQueryService audits, AccessGuard access) {
        this.roles = roles;
        this.audits = audits;
        this.access = access;
    }

    @GetMapping("/api/v1/system/{tab}")
    public ApiResponse<List<Map<String, Object>>> table(@PathVariable String tab, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        return switch (tab) {
            case "users" -> {
                access.requireAdmin(user);
                yield ApiResponse.success(roles.systemUsersView(), request);
            }
            case "roles" -> {
                access.requireAdmin(user);
                yield ApiResponse.success(roles.systemRolesView(), request);
            }
            case "audit" -> {
                access.requireAuditRead(user);
                yield ApiResponse.success(audits.systemAuditView(), request);
            }
            default -> throw new ApiException(ErrorCode.NOT_FOUND);
        };
    }
}
