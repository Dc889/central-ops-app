package com.centralops.alert;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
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
public class EnrichController {
    private final EnrichService enrich;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public EnrichController(EnrichService enrich, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.enrich = enrich;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/alert-enrich-rules")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(enrich.list(page, pageSize, keyword, sort), request);
    }

    @PostMapping("/api/v1/alert-enrich-rules")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(enrich.create(body, user), request);
    }

    @PostMapping("/api/v1/alert-enrich-rules/test")
    public ApiResponse<Map<String, Object>> test(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        write(request);
        return ApiResponse.success(enrich.test(body), request);
    }

    @PutMapping("/api/v1/alert-enrich-rules/order")
    public ApiResponse<Map<String, Object>> reorder(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(enrich.reorder(body, user), request);
    }

    @GetMapping("/api/v1/alert-enrich-rules/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(enrich.get(id), request);
    }

    @PutMapping("/api/v1/alert-enrich-rules/{id}")
    public ApiResponse<Map<String, Object>> update(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(enrich.update(id, body, user), request);
    }

    @DeleteMapping("/api/v1/alert-enrich-rules/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(enrich.delete(id, user), request);
    }

    @PostMapping("/api/v1/alert-enrich-rules/{id}/enable")
    public ApiResponse<Map<String, Object>> enable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(enrich.setStatus(id, "ENABLED", body, user), request);
    }

    @PostMapping("/api/v1/alert-enrich-rules/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(enrich.setStatus(id, "DISABLED", body, user), request);
    }

    private void read(HttpServletRequest request) {
        RequestContext.read(request);
        access.requireEnrichRead(AuthSupport.requireUser(request));
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireEnrichWrite(user);
        return user;
    }
}
