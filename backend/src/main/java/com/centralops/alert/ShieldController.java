package com.centralops.alert;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ShieldController {
    private final ShieldService shields;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public ShieldController(ShieldService shields, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.shields = shields;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/alert-shields")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(shields.list(page, pageSize, keyword, status, sort), request);
    }

    @PostMapping("/api/v1/alert-shields")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(shields.create(body, user), request);
    }

    @PostMapping("/api/v1/alert-shields/preview")
    public ApiResponse<Map<String, Object>> preview(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        write(request);
        return ApiResponse.success(shields.preview(body), request);
    }

    @GetMapping("/api/v1/alert-shields/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(shields.get(id), request);
    }

    @DeleteMapping("/api/v1/alert-shields/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(shields.delete(id, user), request);
    }

    @PostMapping("/api/v1/alert-shields/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(shields.disable(id, body, user), request);
    }

    @GetMapping("/api/v1/alert-shields/{id}/hits")
    public ApiResponse<Map<String, Object>> hits(
            @PathVariable String id,
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(shields.hits(id, page, pageSize), request);
    }

    private void read(HttpServletRequest request) {
        RequestContext.read(request);
        access.requireShieldsRead(AuthSupport.requireUser(request));
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireShieldsWrite(user);
        return user;
    }
}
