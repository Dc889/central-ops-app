package com.centralops.sys;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class RoleController {
    private final RoleMenuService roles;
    private final AccessGuard access;

    public RoleController(RoleMenuService roles, AccessGuard access) {
        this.roles = roles;
        this.access = access;
    }

    @GetMapping("/api/v1/roles")
    public ApiResponse<List<Map<String, Object>>> list(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(roles.listRoles(), request);
    }

    @GetMapping("/api/v1/roles/{roleCode}")
    public ApiResponse<Map<String, Object>> detail(@PathVariable String roleCode, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(roles.getRole(roleCode), request);
    }

    @GetMapping("/api/v1/roles/{roleCode}/menus")
    public ApiResponse<List<Map<String, Object>>> roleMenus(
            @PathVariable String roleCode, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(roles.menusForRole(roleCode), request);
    }

    @GetMapping("/api/v1/menus")
    public ApiResponse<List<Map<String, Object>>> menus(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(roles.fullMenuCatalog(), request);
    }
}
