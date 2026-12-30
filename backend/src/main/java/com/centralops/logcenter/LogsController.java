package com.centralops.logcenter;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class LogsController {
    private final LogSearchService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public LogsController(LogSearchService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @PostMapping("/api/v1/logs/search")
    public ApiResponse<Map<String, Object>> search(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeOps(request); return ApiResponse.success(service.search(body, u), request);
    }

    @PostMapping("/api/v1/logs/aggregate")
    public ApiResponse<Map<String, Object>> aggregate(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        writeOps(request); return ApiResponse.success(service.aggregate(body), request);
    }

    @GetMapping("/api/v1/logs/{id}")
    public ApiResponse<Map<String, Object>> detail(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal u = readOps(request); return ApiResponse.success(service.detail(id, u), request);
    }

    @PostMapping("/api/v1/logs/{id}/plain-access")
    public ApiResponse<Map<String, Object>> plain(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request);
        access.requireLogSecRead(u); // R1,R6 — ops01 denied
        return ApiResponse.success(service.plainAccess(id, body, u), request);
    }

    private UserPrincipal readOps(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogOpsRead(u); return u;
    }
    private UserPrincipal writeOps(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLogOpsRead(u); return u;
    }
}
