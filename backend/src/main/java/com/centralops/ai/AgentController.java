package com.centralops.ai;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class AgentController {
    private final AgentService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public AgentController(AgentService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/agent-templates")
    public ApiResponse<Map<String, Object>> templates(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentWrite(u);
        return ApiResponse.success(service.templates(), request);
    }

    @GetMapping("/api/v1/agents")
    public ApiResponse<Map<String, Object>> list(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentRead(u);
        return ApiResponse.success(service.list(page, pageSize, u), request);
    }

    @PostMapping("/api/v1/agents")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.create(body, u), request);
    }

    @GetMapping("/api/v1/agents/{key}/versions/{ver}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String key, @PathVariable String ver, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentRead(u);
        return ApiResponse.success(service.getVersion(key, ver, u), request);
    }

    @PutMapping("/api/v1/agents/{key}/versions/{ver}")
    public ApiResponse<Map<String, Object>> update(@PathVariable String key, @PathVariable String ver, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.updateVersion(key, ver, body, u), request);
    }

    @PostMapping("/api/v1/agents/{key}/versions/{ver}/publish")
    public ApiResponse<Map<String, Object>> publish(@PathVariable String key, @PathVariable String ver, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.publish(key, ver, body, u), request);
    }

    @PostMapping("/api/v1/agents/{key}/versions/{ver}/offline")
    public ApiResponse<Map<String, Object>> offline(@PathVariable String key, @PathVariable String ver, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.offline(key, ver, body == null ? Map.of() : body, u), request);
    }

    @GetMapping("/api/v1/agents/{key}/versions/{ver}/download")
    public ApiResponse<Map<String, Object>> download(@PathVariable String key, @PathVariable String ver, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentWrite(u);
        return ApiResponse.success(service.download(key, ver), request);
    }

    @PostMapping("/api/v1/agents/{key}/versions/{ver}/runs")
    public ApiResponse<Map<String, Object>> run(@PathVariable String key, @PathVariable String ver, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentRun(u);
        return ApiResponse.success(service.run(key, ver, body, u), request);
    }

    @GetMapping("/api/v1/agent-runs")
    public ApiResponse<Map<String, Object>> listRuns(@RequestParam(required=false) Integer page,
                                                     @RequestParam(name="page_size", required=false) Integer pageSize,
                                                     @RequestParam(name="alert_id", required=false) String alertId,
                                                     HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentRead(u);
        return ApiResponse.success(service.listRuns(page, pageSize, alertId, u), request);
    }

    @GetMapping("/api/v1/agent-runs/{id}")
    public ApiResponse<Map<String, Object>> getRun(@PathVariable String id, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentRead(u);
        Map<String, Object> run = service.getRun(id);
        boolean ownOnly = u.hasAnyRole("R4") && !u.hasAnyRole("R1", "R6");
        if (ownOnly && !u.userId().equals(String.valueOf(run.get("user_id")))) {
            access.denyWithMessage(u, "只能查看本人的运行记录");
        }
        return ApiResponse.success(run, request);
    }

    @PostMapping("/api/v1/agent-runs/{id}/feedback")
    public ApiResponse<Map<String, Object>> feedback(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentRun(u);
        return ApiResponse.success(service.feedback(id, body, u), request);
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireAgentWrite(u); return u;
    }
}
