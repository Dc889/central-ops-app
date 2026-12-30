package com.centralops.logcenter;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class LogFailureController {
    private final LogFailureService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public LogFailureController(LogFailureService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/log/parse-failures")
    public ApiResponse<Map<String, Object>> failures(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        writeOnlySec(request); return ApiResponse.success(service.listFailures(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/parse-failures/{id}/ignore")
    public ApiResponse<Map<String, Object>> ignore(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.ignoreFailure(id), request);
    }

    @PostMapping("/api/v1/log/parse-failures/{id}/reprocess")
    public ApiResponse<Map<String, Object>> reprocess(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.reprocessFailure(id), request);
    }

    @GetMapping("/api/v1/log/quarantine")
    public ApiResponse<Map<String, Object>> quarantine(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        writeOnlySec(request); return ApiResponse.success(service.listQuarantine(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/quarantine/{id}/reprocess")
    public ApiResponse<Map<String, Object>> qReprocess(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.reprocessQuarantine(id), request);
    }

    private void writeOnlySec(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecWrite(u);
    }
    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecWrite(u); return u;
    }
}
