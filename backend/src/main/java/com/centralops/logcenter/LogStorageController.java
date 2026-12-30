package com.centralops.logcenter;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class LogStorageController {
    private final LogStorageService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public LogStorageController(LogStorageService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/log/storage/overview")
    public ApiResponse<Map<String, Object>> overview(HttpServletRequest request) {
        read(request); return ApiResponse.success(service.overview(), request);
    }

    @GetMapping("/api/v1/log/clusters")
    public ApiResponse<Map<String, Object>> clusters(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listClusters(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/clusters")
    public ApiResponse<Map<String, Object>> createCluster(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.createCluster(body, u), request);
    }

    @PostMapping("/api/v1/log/clusters/test")
    public ApiResponse<Map<String, Object>> testCluster(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.testCluster(body), request);
    }

    @PostMapping("/api/v1/log/clusters/{id}/set-default")
    public ApiResponse<Map<String, Object>> setDefaultCluster(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.setDefaultCluster(id, u), request);
    }

    @GetMapping("/api/v1/log/routes")
    public ApiResponse<Map<String, Object>> routes(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listRoutes(page, pageSize), request);
    }

    @GetMapping("/api/v1/log/storage-jobs")
    public ApiResponse<Map<String, Object>> storageJobs(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listStorageJobs(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/storage-jobs")
    public ApiResponse<Map<String, Object>> createStorageJob(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.createStorageJob(body, u), request);
    }

    @GetMapping("/api/v1/log/tier-rules")
    public ApiResponse<Map<String, Object>> tiers(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listTiers(page, pageSize), request);
    }

    @GetMapping("/api/v1/log/archive-rules")
    public ApiResponse<Map<String, Object>> archives(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listArchives(page, pageSize), request);
    }

    @GetMapping("/api/v1/log/store-failures")
    public ApiResponse<Map<String, Object>> failures(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecWrite(u);
        return ApiResponse.success(service.listStoreFailures(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/store-failures/{id}/retry")
    public ApiResponse<Map<String, Object>> retry(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.retryStoreFailure(id), request);
    }

    @PostMapping("/api/v1/log/store-failures/{id}/ignore")
    public ApiResponse<Map<String, Object>> ignore(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.ignoreStoreFailure(id), request);
    }

    private void read(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecRead(u);
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecWrite(u); return u;
    }
}
