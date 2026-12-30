package com.centralops.alert;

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
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AlertController {
    private final AlertService alerts;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public AlertController(AlertService alerts, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.alerts = alerts;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/alerts")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) String scope,
            @RequestParam(required = false) String view,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String level,
            @RequestParam(name = "biz_id", required = false) String bizId,
            @RequestParam(name = "ci_id", required = false) String ciId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(
                alerts.list(user, scope, view, keyword, level, bizId, ciId, status, page, pageSize, sort), request);
    }

    @GetMapping("/api/v1/alerts/stats")
    public ApiResponse<Map<String, Object>> stats(HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(alerts.stats(user), request);
    }

    @GetMapping("/api/v1/alerts/unmatched")
    public ApiResponse<Map<String, Object>> unmatched(HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(alerts.unmatched(user), request);
    }

    @GetMapping("/api/v1/alerts/stream")
    public ApiResponse<Map<String, Object>> stream(HttpServletRequest request) {
        read(request);
        return ApiResponse.success(Map.of("items", List.of()), request);
    }

    @GetMapping("/api/v1/alerts/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(alerts.get(id, user), request);
    }

    @GetMapping("/api/v1/alerts/{id}/analysis")
    public ApiResponse<Map<String, Object>> analysis(
            @PathVariable String id,
            @RequestParam(name = "relate_by", required = false) String relateBy,
            @RequestParam(name = "window_min", required = false) String windowMin,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(alerts.analysis(id, relateBy, windowMin), request);
    }

    @GetMapping("/api/v1/alerts/{id}/related-logs")
    public ApiResponse<Map<String, Object>> relatedLogs(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(alerts.relatedLogs(id), request);
    }

    @GetMapping("/api/v1/alerts/{id}/actions")
    public ApiResponse<List<Map<String, Object>>> actions(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(alerts.actions(id), request);
    }

    @PostMapping("/api/v1/alerts/{id}/conclusions")
    public ApiResponse<Map<String, Object>> conclude(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(alerts.conclude(id, body, user), request);
    }

    @PostMapping("/api/v1/alerts/{id}/claim")
    public ApiResponse<Map<String, Object>> claim(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(alerts.claim(id, body, user), request);
    }

    @PostMapping("/api/v1/alerts/{id}/assign")
    public ApiResponse<Map<String, Object>> assign(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(alerts.assign(id, body, user), request);
    }

    @PostMapping("/api/v1/alerts/{id}/start")
    public ApiResponse<Map<String, Object>> start(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(alerts.start(id, body, user), request);
    }

    @PostMapping("/api/v1/alerts/{id}/to-ticket")
    public ApiResponse<Map<String, Object>> toTicket(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(alerts.toTicket(id, body, user), request);
    }

    @PostMapping("/api/v1/alerts/{id}/close")
    public ApiResponse<Map<String, Object>> close(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(alerts.close(id, body, user), request);
    }

    private UserPrincipal read(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAlertsRead(user);
        return user;
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAlertsRead(user);
        return user;
    }
}
