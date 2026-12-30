package com.centralops.mon;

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
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MonMetricController {
    private final MonMetricService metrics;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public MonMetricController(
            MonMetricService metrics,
            AccessGuard access,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.metrics = metrics;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/mon/object-models")
    public ApiResponse<List<Map<String, Object>>> objectModels(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsRead(user);
        return ApiResponse.success(metrics.objectModels(), request);
    }

    @GetMapping("/api/v1/mon/series")
    public ApiResponse<Map<String, Object>> series(
            @RequestParam(name = "metric_code") String metricCode,
            @RequestParam(name = "ci_id", required = false) String ciId,
            @RequestParam(name = "slot_no", required = false) Integer slotNo,
            @RequestParam(name = "card_id", required = false) String cardId,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsRead(user);
        return ApiResponse.success(metrics.series(metricCode, ciId, slotNo, cardId), request);
    }

    @GetMapping("/api/v1/mon/cards/latest")
    public ApiResponse<Map<String, Object>> cardsLatest(
            @RequestParam(name = "metric_code", required = false) String metricCode,
            @RequestParam(name = "ci_ids", required = false) String ciIds,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsRead(user);
        return ApiResponse.success(metrics.cardsLatest(metricCode, ciIds), request);
    }

    @GetMapping("/api/v1/mon/metrics")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String category,
            @RequestParam(name = "obj_model", required = false) String objModel,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsRead(user);
        return ApiResponse.success(metrics.list(page, pageSize, keyword, category, objModel, sort), request);
    }

    @PostMapping("/api/v1/mon/metrics")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsWrite(user);
        return ApiResponse.success(metrics.create(body, user), request);
    }

    @GetMapping("/api/v1/mon/metrics/{code}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String code, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsRead(user);
        return ApiResponse.success(metrics.get(code), request);
    }

    @PutMapping("/api/v1/mon/metrics/{code}")
    public ApiResponse<Map<String, Object>> update(
            @PathVariable String code, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsWrite(user);
        return ApiResponse.success(metrics.update(code, body, user), request);
    }

    @DeleteMapping("/api/v1/mon/metrics/{code}")
    public ApiResponse<Map<String, Object>> delete(
            @PathVariable String code,
            @RequestParam(name = "row_version", required = false) Integer rowVersion,
            HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMonMetricsWrite(user);
        return ApiResponse.success(metrics.delete(code, rowVersion, user), request);
    }
}
