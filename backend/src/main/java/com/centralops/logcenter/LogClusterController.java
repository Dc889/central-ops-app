package com.centralops.logcenter;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class LogClusterController {
    private final LogClusterService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public LogClusterController(LogClusterService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/log/cluster-rules")
    public ApiResponse<Map<String, Object>> list(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listRules(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/cluster-rules")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.createRule(body, u), request);
    }

    @PostMapping("/api/v1/log/cluster-rules/{id}/runs")
    public ApiResponse<Map<String, Object>> run(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.run(id, body==null?Map.of():body, u), request);
    }

    @GetMapping("/api/v1/log/cluster-runs")
    public ApiResponse<Map<String, Object>> listRuns(@RequestParam(required=false) Integer page,
                                                     @RequestParam(name="page_size", required=false) Integer pageSize,
                                                     @RequestParam(required=false) Boolean saved,
                                                     HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listRuns(page, pageSize, saved), request);
    }

    @GetMapping("/api/v1/log/cluster-runs/{id}")
    public ApiResponse<Map<String, Object>> getRun(@PathVariable String id, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.getRun(id), request);
    }

    @PostMapping("/api/v1/log/cluster-runs/{id}/save")
    public ApiResponse<Map<String, Object>> save(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.saveRun(id, u), request);
    }

    @PostMapping("/api/v1/log/cluster-groups/{id}/to-monitor")
    public ApiResponse<Map<String, Object>> toMonitor(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.toMonitor(id), request);
    }

    private UserPrincipal read(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogOpsRead(u); return u;
    }
    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecWrite(u); return u;
    }
}
