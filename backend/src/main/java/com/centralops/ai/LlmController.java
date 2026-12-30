package com.centralops.ai;

import com.centralops.common.*;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
public class LlmController {
    private final LlmService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public LlmController(LlmService service, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.service = service; this.access = access; this.sessions = sessions; this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/llm/models")
    public ApiResponse<Map<String, Object>> models(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, @RequestParam(required=false) String keyword, HttpServletRequest request) {
        readLlm(request); return ApiResponse.success(service.listModels(page, pageSize, keyword), request);
    }

    @PostMapping("/api/v1/llm/models")
    public ApiResponse<Map<String, Object>> createModel(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.createModel(body, u), request);
    }

    @PostMapping("/api/v1/llm/models/{id}/probe")
    public ApiResponse<Map<String, Object>> probe(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.probe(id, u), request);
    }

    @PostMapping("/api/v1/llm/models/{id}/enable")
    public ApiResponse<Map<String, Object>> enableModel(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.enableModel(id, u), request);
    }

    @PostMapping("/api/v1/llm/models/{id}/disable")
    public ApiResponse<Map<String, Object>> disableModel(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.disableModel(id, u), request);
    }

    @PostMapping("/api/v1/llm/models/{id}/trial")
    public ApiResponse<Map<String, Object>> trial(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.trial(id, body, u), request);
    }

    @PostMapping("/api/v1/credentials/{id}/revoke")
    public ApiResponse<Map<String, Object>> revokeCredential(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.revokeCredential(id, u), request);
    }

    @GetMapping("/api/v1/llm/grants")
    public ApiResponse<Map<String, Object>> grants(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecRead(u);
        return ApiResponse.success(service.listGrants(page, pageSize), request);
    }

    @PostMapping("/api/v1/llm/grants")
    public ApiResponse<Map<String, Object>> createGrant(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.createGrant(body, u), request);
    }

    @PostMapping("/api/v1/llm/grants/{id}/revoke")
    public ApiResponse<Map<String, Object>> revoke(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.revokeGrant(id, u), request);
    }

    @GetMapping("/api/v1/apps")
    public ApiResponse<Map<String, Object>> listApps(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLlmRead(u);
        return ApiResponse.success(service.listApps(page, pageSize, u), request);
    }

    @PostMapping("/api/v1/apps")
    public ApiResponse<Map<String, Object>> createApp(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireAppWrite(u);
        return ApiResponse.success(service.createApp(body, u), request);
    }

    @GetMapping("/api/v1/llm/rate-policies")
    public ApiResponse<Map<String, Object>> ratePolicies(@RequestParam(required=false) Integer page, @RequestParam(name="page_size", required=false) Integer pageSize, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecRead(u);
        return ApiResponse.success(service.listRatePolicies(page, pageSize), request);
    }

    @PostMapping("/api/v1/llm/rate-policies")
    public ApiResponse<Map<String, Object>> createRatePolicy(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.createRatePolicy(body, u), request);
    }

    @PostMapping("/api/v1/llm/rate-policies/{id}/enable")
    public ApiResponse<Map<String, Object>> enableRatePolicy(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.enableRatePolicy(id, u), request);
    }

    @PostMapping("/api/v1/llm/rate-policies/{id}/disable")
    public ApiResponse<Map<String, Object>> disableRatePolicy(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.disableRatePolicy(id, u), request);
    }

    @GetMapping("/api/v1/apps/{id}/credentials")
    public ApiResponse<Map<String, Object>> listCreds(@PathVariable String id, HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLogSecRead(u);
        return ApiResponse.success(service.listCredentials(id), request);
    }

    @PostMapping("/api/v1/apps/{id}/credentials")
    public ApiResponse<Map<String, Object>> createCred(@PathVariable String id, @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal u = writeLlm(request); return ApiResponse.success(service.createCredential(id, u), request);
    }

    private void readLlm(HttpServletRequest request) {
        RequestContext.read(request); UserPrincipal u = AuthSupport.requireUser(request); access.requireLlmRead(u);
    }
    private UserPrincipal writeLlm(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal u = AuthSupport.requireUser(request); access.requireLlmWrite(u); return u;
    }
}
