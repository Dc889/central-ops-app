package com.centralops.mon;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class MonTaskController {
    private final MonTaskService tasks;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public MonTaskController(MonTaskService tasks, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.tasks = tasks; this.access = access; this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/mon/task-stats")
    public ApiResponse<Map<String, Object>> stats(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksRead(user);
        return ApiResponse.success(tasks.stats(), request);
    }

    @GetMapping("/api/v1/mon/hosts/{ciId}")
    public ApiResponse<Map<String, Object>> host(@PathVariable String ciId, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksRead(user);
        return ApiResponse.success(tasks.hostDetail(ciId), request);
    }

    @GetMapping("/api/v1/mon/tasks")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(name = "deploy_status", required = false) String deployStatus,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksRead(user);
        return ApiResponse.success(tasks.list(page, pageSize, keyword, deployStatus, sort), request);
    }

    @PostMapping("/api/v1/mon/tasks")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksWrite(user);
        return ApiResponse.success(tasks.create(body, user), request);
    }

    @GetMapping("/api/v1/mon/tasks/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksRead(user);
        return ApiResponse.success(tasks.get(id), request);
    }

    @PutMapping("/api/v1/mon/tasks/{id}")
    public ApiResponse<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksWrite(user);
        return ApiResponse.success(tasks.update(id, body, user), request);
    }

    @DeleteMapping("/api/v1/mon/tasks/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksWrite(user);
        return ApiResponse.success(tasks.delete(id, user), request);
    }

    @PostMapping("/api/v1/mon/tasks/{id}/dispatch")
    public ApiResponse<Map<String, Object>> dispatch(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksWrite(user);
        return ApiResponse.success(tasks.dispatch(id, body, user), request);
    }

    @PostMapping("/api/v1/mon/tasks/{id}/retry")
    public ApiResponse<Map<String, Object>> retry(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksWrite(user);
        return ApiResponse.success(tasks.retry(id, body, user), request);
    }

    @PostMapping("/api/v1/mon/tasks/{id}/stop")
    public ApiResponse<Map<String, Object>> stop(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonTasksWrite(user);
        return ApiResponse.success(tasks.stop(id, body, user), request);
    }
}
