package com.centralops.mon;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class MonPluginController {
    private final MonPluginService plugins;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public MonPluginController(MonPluginService plugins, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.plugins = plugins; this.access = access; this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/mon/plugins")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(name = "device_model", required = false) String deviceModel,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsRead(user);
        return ApiResponse.success(plugins.list(page, pageSize, keyword, deviceModel, sort), request);
    }

    @PostMapping("/api/v1/mon/plugins")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsWrite(user);
        return ApiResponse.success(plugins.create(body, user), request);
    }

    @GetMapping("/api/v1/mon/plugins/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsRead(user);
        return ApiResponse.success(plugins.get(id), request);
    }

    @DeleteMapping("/api/v1/mon/plugins/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsWrite(user);
        return ApiResponse.success(plugins.delete(id, user), request);
    }

    @PostMapping("/api/v1/mon/plugins/{id}/versions")
    public ApiResponse<Map<String, Object>> addVersion(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsWrite(user);
        return ApiResponse.success(plugins.addVersion(id, body, user), request);
    }

    @PutMapping("/api/v1/mon/plugins/{id}/versions/{version}")
    public ApiResponse<Map<String, Object>> updateVersion(@PathVariable String id, @PathVariable String version,
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsWrite(user);
        return ApiResponse.success(plugins.updateVersion(id, version, body, user), request);
    }

    @PostMapping("/api/v1/mon/plugins/{id}/versions/{version}/deploy")
    public ApiResponse<Map<String, Object>> deploy(@PathVariable String id, @PathVariable String version,
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsWrite(user);
        return ApiResponse.success(plugins.deploy(id, version, body, user), request);
    }

    @PostMapping("/api/v1/mon/plugins/{id}/versions/{version}/disable")
    public ApiResponse<Map<String, Object>> disable(@PathVariable String id, @PathVariable String version,
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsWrite(user);
        return ApiResponse.success(plugins.disable(id, version, body, user), request);
    }

    @PostMapping("/api/v1/mon/plugins/{id}/versions/{version}/try-collect")
    public ApiResponse<Map<String, Object>> tryCollect(@PathVariable String id, @PathVariable String version,
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPluginsWrite(user);
        return ApiResponse.success(plugins.tryCollect(id, version, body), request);
    }
}
