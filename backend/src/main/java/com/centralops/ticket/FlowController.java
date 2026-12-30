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
public class FlowController {
    private final FlowService flows;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public FlowController(
            FlowService flows, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.flows = flows;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/flows")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status,
            @RequestParam(name = "flow_type", required = false) String flowType,
            @RequestParam(name = "entry_type", required = false) String entryType,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(flows.list(page, pageSize, keyword, status, flowType, entryType, sort), request);
    }

    @GetMapping("/api/v1/flows/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(flows.get(id), request);
    }

    @PostMapping("/api/v1/flows")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(flows.create(body, user), request);
    }

    @PutMapping("/api/v1/flows/{id}/draft")
    public ApiResponse<Map<String, Object>> draft(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(flows.updateDraft(id, body, user), request);
    }

    @PostMapping("/api/v1/flows/{id}/copy")
    public ApiResponse<Map<String, Object>> copy(
            @PathVariable String id, @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(flows.copy(id, body == null ? Map.of() : body, user), request);
    }

    @PostMapping("/api/v1/flows/{id}/validate")
    public ApiResponse<Map<String, Object>> validate(
            @PathVariable String id, @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        write(request);
        return ApiResponse.success(flows.validate(id), request);
    }

    @PostMapping("/api/v1/flows/{id}/publish")
    public ApiResponse<Map<String, Object>> publish(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(flows.publish(id, body, user), request);
    }

    @PostMapping("/api/v1/flows/{id}/republish")
    public ApiResponse<Map<String, Object>> republish(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(flows.republish(id, body, user), request);
    }

    @PostMapping("/api/v1/flows/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(flows.disable(id, body, user), request);
    }

    @GetMapping("/api/v1/flows/{id}/disable-impact")
    public ApiResponse<Map<String, Object>> disableImpact(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = read(request);
        access.requireFlowsWrite(user);
        return ApiResponse.success(flows.disableImpact(id), request);
    }

    @DeleteMapping("/api/v1/flows/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(flows.delete(id, user), request);
    }

    private UserPrincipal read(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireFlowsRead(user);
        return user;
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireFlowsWrite(user);
        return user;
    }
}
