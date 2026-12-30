package com.centralops.ticket;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CatalogController {
    private final CatalogService catalogs;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public CatalogController(
            CatalogService catalogs,
            AccessGuard access,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.catalogs = catalogs;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/catalog/templates")
    public ApiResponse<List<Map<String, Object>>> templates(HttpServletRequest request) {
        read(request);
        return ApiResponse.success(catalogs.templates(), request);
    }

    /** 门户对全部登录用户开放，可见范围由目录访问权限决定。 */
    @GetMapping("/api/v1/portal/catalogs")
    public ApiResponse<Map<String, Object>> portal(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        return ApiResponse.success(catalogs.portalTree(user), request);
    }

    @GetMapping("/api/v1/portal/catalogs/{id}")
    public ApiResponse<Map<String, Object>> portalItem(@PathVariable String id, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        return ApiResponse.success(catalogs.portalItem(id, user), request);
    }

    @GetMapping("/api/v1/catalog-stats")
    public ApiResponse<Map<String, Object>> stats(
            @RequestParam(name = "catalog_id", required = false) String catalogId, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(catalogs.stats(catalogId), request);
    }

    @GetMapping("/api/v1/catalogs")
    public ApiResponse<Map<String, Object>> tree(HttpServletRequest request) {
        read(request);
        return ApiResponse.success(catalogs.tree(), request);
    }

    @GetMapping("/api/v1/catalogs/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(catalogs.get(id), request);
    }

    @PostMapping("/api/v1/catalogs")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(catalogs.create(body, user), request);
    }

    @PutMapping("/api/v1/catalogs/{id}")
    public ApiResponse<Map<String, Object>> update(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(catalogs.update(id, body, user), request);
    }

    @DeleteMapping("/api/v1/catalogs/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(catalogs.delete(id, user), request);
    }

    @PostMapping("/api/v1/catalogs/{id}/online")
    public ApiResponse<Map<String, Object>> online(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(catalogs.online(id, body, user), request);
    }

    @PostMapping("/api/v1/catalogs/{id}/offline")
    public ApiResponse<Map<String, Object>> offline(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(catalogs.offline(id, body, user), request);
    }

    private void read(HttpServletRequest request) {
        RequestContext.read(request);
        access.requireCatalogsRead(AuthSupport.requireUser(request));
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCatalogsWrite(user);
        return user;
    }
}
