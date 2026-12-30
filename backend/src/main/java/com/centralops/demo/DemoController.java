package com.centralops.demo;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.NotBlank;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * M11 演示控制台：控制台登录、一键复位、升温/复温与对账快照。
 * 仅 env=demo 注册；非 demo 返回 404。
 */
@RestController
public class DemoController {
    private final DemoResetService resetService;
    private final DemoStoryService storyService;
    private final SessionService sessions;
    private final boolean demo;

    public DemoController(
            DemoResetService resetService,
            DemoStoryService storyService,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.resetService = resetService;
        this.storyService = storyService;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    public record ConsoleLoginBody(@NotBlank String username, @NotBlank String password) {}

    @PostMapping("/api/v1/demo/login")
    public ApiResponse<Map<String, Object>> consoleLogin(
            @RequestBody(required = false) ConsoleLoginBody body,
            HttpServletRequest request,
            HttpServletResponse response) {
        requireDemo();
        RequestContext.read(request);
        if (body == null || body.username() == null || body.password() == null
                || body.username().isBlank() || body.password().isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(
                resetService.consoleLogin(body.username(), body.password(), request, response), request);
    }

    /** 当前复位控制状态（轮次、是否暂停、最近任务）。控制台会话可读。 */
    @GetMapping("/api/v1/demo/reset/status")
    public ApiResponse<Map<String, Object>> resetStatus(HttpServletRequest request) {
        requireDemo();
        RequestContext.read(request);
        UserPrincipal console = AuthSupport.requireConsole(request);
        resetService.requireConsoleAdmin(console);
        return ApiResponse.success(resetService.currentStatus(), request);
    }

    @PostMapping("/api/v1/demo/reset")
    public ApiResponse<Map<String, Object>> reset(
            HttpServletRequest request,
            @RequestHeader(value = "X-Reset-Cred", required = false) String taskCred) {
        requireDemo();
        return ApiResponse.success(resetService.triggerReset(request, taskCred), request);
    }

    @GetMapping("/api/v1/demo/reset/{reset_job_id}")
    public ApiResponse<Map<String, Object>> resetProgress(
            @PathVariable("reset_job_id") String resetJobId,
            @RequestHeader(value = "X-Reset-Cred", required = false) String taskCred,
            HttpServletRequest request) {
        requireDemo();
        RequestContext.read(request);
        if (taskCred == null || taskCred.isBlank()) {
            throw new ApiException(ErrorCode.BAD_REQUEST);
        }
        return ApiResponse.success(resetService.getProgress(resetJobId, taskCred), request);
    }

    @PostMapping("/api/v1/demo/temp/inject")
    public ApiResponse<Map<String, Object>> injectTemp(
            @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal console = consoleWrite(request);
        return ApiResponse.success(storyService.injectTemp(body == null ? Map.of() : body, console), request);
    }

    @PostMapping("/api/v1/demo/temp/recover")
    public ApiResponse<Map<String, Object>> recoverTemp(
            @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal console = consoleWrite(request);
        return ApiResponse.success(storyService.recoverTemp(body == null ? Map.of() : body, console), request);
    }

    @PostMapping("/api/v1/demo/reconcile-snapshots")
    public ApiResponse<Map<String, Object>> createReconcileSnapshot(HttpServletRequest request) {
        UserPrincipal console = consoleWrite(request);
        return ApiResponse.success(storyService.createReconcileSnapshot(console), request);
    }

    @GetMapping("/api/v1/demo/reconcile-snapshots/{id}")
    public ApiResponse<Map<String, Object>> getReconcileSnapshot(
            @PathVariable("id") String id, HttpServletRequest request) {
        requireDemo();
        RequestContext.read(request);
        UserPrincipal console = AuthSupport.requireConsole(request);
        resetService.requireConsoleAdmin(console);
        return ApiResponse.success(storyService.getReconcileSnapshot(id), request);
    }

    private UserPrincipal consoleWrite(HttpServletRequest request) {
        requireDemo();
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal console = AuthSupport.requireConsole(request);
        resetService.requireConsoleAdmin(console);
        return console;
    }

    private void requireDemo() {
        if (!demo) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
    }
}
