package com.centralops.logcenter;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class LogMonitorController {
    private final LogMonitorService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public LogMonitorController(LogMonitorService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/log/monitor-rules")
    public ApiResponse<Map<String, Object>> list(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        readOps(request); return ApiResponse.success(service.listRules(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/monitor-rules")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeSec(request); return ApiResponse.success(service.createRule(body, u), request);
    }

    @PostMapping("/api/v1/log/monitor-rules/{id}/enable")
    public ApiResponse<Map<String, Object>> enable(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeSec(request); return ApiResponse.success(service.setRuleStatus(id, true, u), request);
    }

    @PostMapping("/api/v1/log/monitor-rules/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeSec(request); return ApiResponse.success(service.setRuleStatus(id, false, u), request);
    }

    @DeleteMapping("/api/v1/log/monitor-rules/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal u = writeSec(request); return ApiResponse.success(service.deleteRule(id, u), request);
    }

    @GetMapping("/api/v1/log/alerts")
    public ApiResponse<Map<String, Object>> alerts(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        readOps(request); return ApiResponse.success(service.listAlerts(page, pageSize), request);
    }

    @GetMapping("/api/v1/alerts/{id}/logs")
    public ApiResponse<Map<String, Object>> alertLogs(@PathVariable String id, HttpServletRequest request) {
        readOps(request); return ApiResponse.success(service.alertLogs(id), request);
    }

    @GetMapping("/api/v1/log/dashboards")
    public ApiResponse<Map<String, Object>> listDashboards(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            HttpServletRequest request) {
        readOps(request);
        return ApiResponse.success(service.listDashboards(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/dashboards")
    public ApiResponse<Map<String, Object>> createDashboard(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeOps(request);
        return ApiResponse.success(service.createDashboard(body, u, request), request);
    }

    @PostMapping("/api/v1/log/dashboards/{id}/query")
    public ApiResponse<Map<String, Object>> dashQuery(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        writeOps(request); return ApiResponse.success(service.queryDashboard(id, body==null?Map.of():body), request);
    }

    private UserPrincipal readOps(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogOpsRead(u); return u;
    }
    private UserPrincipal writeOps(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLogOpsRead(u); return u;
    }
    private UserPrincipal writeSec(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecWrite(u); return u;
    }
}
