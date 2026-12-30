package com.centralops.ticket;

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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SlaController {
    private final SlaService slas;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public SlaController(
            SlaService slas, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.slas = slas;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/slas")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(slas.list(page, pageSize, keyword, status, sort), request);
    }

    @GetMapping("/api/v1/slas/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(slas.get(id), request);
    }

    @GetMapping("/api/v1/sla-holidays")
    public ApiResponse<Map<String, Object>> holidays(HttpServletRequest request) {
        read(request);
        return ApiResponse.success(slas.holidays(), request);
    }

    /** 试算不落库，具备 SLA 查看权限的角色均可执行。 */
    @PostMapping("/api/v1/slas/simulate")
    public ApiResponse<Map<String, Object>> simulate(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        access.requireSlasRead(AuthSupport.requireUser(request));
        return ApiResponse.success(slas.simulate(body), request);
    }

    @PostMapping("/api/v1/slas")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(slas.create(body, user), request);
    }

    @PutMapping("/api/v1/slas/{id}")
    public ApiResponse<Map<String, Object>> update(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(slas.update(id, body, user), request);
    }

    @DeleteMapping("/api/v1/slas/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(slas.delete(id, user), request);
    }

    @PostMapping("/api/v1/slas/{id}/enable")
    public ApiResponse<Map<String, Object>> enable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(slas.enable(id, body, user), request);
    }

    @PostMapping("/api/v1/slas/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(slas.disable(id, body, user), request);
    }

    private void read(HttpServletRequest request) {
        RequestContext.read(request);
        access.requireSlasRead(AuthSupport.requireUser(request));
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireSlasWrite(user);
        return user;
    }
}
