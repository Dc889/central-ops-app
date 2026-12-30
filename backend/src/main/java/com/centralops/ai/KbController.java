package com.centralops.ai;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class KbController {
    private final KbService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public KbController(KbService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/kb")
    public ApiResponse<Map<String, Object>> list(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.list(page, pageSize), request);
    }

    @PostMapping("/api/v1/kb")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.create(body, u), request);
    }

    @GetMapping("/api/v1/kb/{id}/docs")
    public ApiResponse<Map<String, Object>> listDocs(@PathVariable String id, @RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.listDocs(id, page, pageSize), request);
    }

    @PostMapping("/api/v1/kb/{id}/docs")
    public ApiResponse<Map<String, Object>> addDoc(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.addDoc(id, body, u), request);
    }

    @GetMapping("/api/v1/kb/docs/{id}/chunks")
    public ApiResponse<Map<String, Object>> chunks(@PathVariable String id, HttpServletRequest request) {
        read(request); return ApiResponse.success(service.chunks(id), request);
    }

    @DeleteMapping("/api/v1/kb/docs/{id}")
    public ApiResponse<Map<String, Object>> deleteDoc(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.deleteDoc(id, u), request);
    }

    @PostMapping("/api/v1/kb/search")
    public ApiResponse<Map<String, Object>> search(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeRead(request); return ApiResponse.success(service.search(body, u), request);
    }

    @DeleteMapping("/api/v1/kb/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal u = write(request); return ApiResponse.success(service.delete(id, u), request);
    }

    private UserPrincipal read(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireKbRead(u); return u;
    }
    private UserPrincipal writeRead(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireKbRead(u); return u;
    }
    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireKbWrite(u); return u;
    }
}
