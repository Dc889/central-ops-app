package com.centralops.mon;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class MonPolicyController {
    private final MonPolicyService policies;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public MonPolicyController(MonPolicyService policies, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.policies = policies; this.access = access; this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/mon/policies")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesRead(user);
        return ApiResponse.success(policies.list(page, pageSize, keyword, status, sort), request);
    }

    @PostMapping("/api/v1/mon/policies/estimate")
    public ApiResponse<Map<String, Object>> estimate(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesWrite(user);
        return ApiResponse.success(policies.estimate(body), request);
    }

    @PostMapping("/api/v1/mon/policies")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesWrite(user);
        return ApiResponse.success(policies.create(body, user), request);
    }

    @GetMapping("/api/v1/mon/policies/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesRead(user);
        return ApiResponse.success(policies.get(id), request);
    }

    @PutMapping("/api/v1/mon/policies/{id}")
    public ApiResponse<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesWrite(user);
        return ApiResponse.success(policies.update(id, body, user), request);
    }

    @DeleteMapping("/api/v1/mon/policies/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesWrite(user);
        return ApiResponse.success(policies.delete(id, user), request);
    }

    @PostMapping("/api/v1/mon/policies/{id}/enable")
    public ApiResponse<Map<String, Object>> enable(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesWrite(user);
        return ApiResponse.success(policies.setStatus(id, "ENABLED", body, user), request);
    }

    @PostMapping("/api/v1/mon/policies/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonPoliciesWrite(user);
        return ApiResponse.success(policies.setStatus(id, "DISABLED", body, user), request);
    }
}
