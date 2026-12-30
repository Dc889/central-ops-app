package com.centralops.logcenter;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class MaskRuleController {
    private final MaskRuleService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public MaskRuleController(MaskRuleService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/log/mask-rules")
    public ApiResponse<Map<String, Object>> list(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.list(page, pageSize), request);
    }

    @PostMapping("/api/v1/log/mask-rules/preview")
    public ApiResponse<Map<String, Object>> preview(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        write(request); return ApiResponse.success(service.preview(body), request);
    }

    @PostMapping("/api/v1/log/mask-rules")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.create(body, u, request), request);
    }

    @PutMapping("/api/v1/log/mask-rules/{id}")
    public ApiResponse<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.update(id, body, u, request), request);
    }

    @PostMapping("/api/v1/log/mask-rules/{id}/enable")
    public ApiResponse<Map<String, Object>> enable(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.setStatus(id, true, u, request), request);
    }

    @PostMapping("/api/v1/log/mask-rules/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.setStatus(id, false, u, request), request);
    }

    @DeleteMapping("/api/v1/log/mask-rules/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.delete(id, u, request), request);
    }

    @GetMapping("/api/v1/log/plain-access")
    public ApiResponse<Map<String, Object>> plain(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.plainAccessList(page, pageSize), request);
    }

    private UserPrincipal read(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecRead(u); return u;
    }
    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecWrite(u); return u;
    }
}
