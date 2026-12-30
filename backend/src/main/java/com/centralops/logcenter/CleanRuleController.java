package com.centralops.logcenter;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class CleanRuleController {
    private final CleanRuleService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public CleanRuleController(CleanRuleService service, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.service = service;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/log/clean-stats")
    public ApiResponse<Map<String, Object>> stats(HttpServletRequest request) {
        readSec(request);
        return ApiResponse.success(service.cleanStats(), request);
    }

    @GetMapping("/api/v1/log/clean-rules")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(name = "log_type", required = false) String logType,
            @RequestParam(required = false) String status,
            HttpServletRequest request) {
        readSec(request);
        return ApiResponse.success(service.list(page, pageSize, keyword, logType, status), request);
    }

    @GetMapping("/api/v1/log/clean-rules/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        readSec(request);
        return ApiResponse.success(service.get(id), request);
    }

    @PostMapping("/api/v1/log/clean-rules/try-parse")
    public ApiResponse<Map<String, Object>> tryParse(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        writeSec(request);
        return ApiResponse.success(service.tryParse(body), request);
    }

    @PostMapping("/api/v1/log/clean-rules")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeSec(request);
        return ApiResponse.success(service.create(body, user, request), request);
    }

    @PutMapping("/api/v1/log/clean-rules/{id}")
    public ApiResponse<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeSec(request);
        return ApiResponse.success(service.update(id, body, user, request), request);
    }

    @PostMapping("/api/v1/log/clean-rules/{id}/enable")
    public ApiResponse<Map<String, Object>> enable(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeSec(request);
        return ApiResponse.success(service.enable(id, user, request), request);
    }

    @PostMapping("/api/v1/log/clean-rules/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeSec(request);
        return ApiResponse.success(service.disable(id, user, request), request);
    }

    @DeleteMapping("/api/v1/log/clean-rules/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = writeSec(request);
        return ApiResponse.success(service.delete(id, user, request), request);
    }

    private UserPrincipal readSec(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireLogSecRead(user);
        return user;
    }

    private UserPrincipal writeSec(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireLogSecWrite(user);
        return user;
    }
}
