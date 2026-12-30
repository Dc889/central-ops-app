package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.NotBlank;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AuthController {
    private final AuthService auth;
    private final SessionService sessions;
    private final boolean demo;

    public AuthController(
            AuthService auth,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.auth = auth;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    public record LoginBody(@NotBlank String username, @NotBlank String password) {}

    @PostMapping("/api/v1/auth/login")
    public ApiResponse<Map<String, Object>> login(
            @RequestBody(required = false) LoginBody body,
            HttpServletRequest request,
            HttpServletResponse response) {
        RequestContext.read(request);
        if (body == null || body.username() == null || body.password() == null
                || body.username().isBlank() || body.password().isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(auth.login(body.username(), body.password(), request, response), request);
    }

    @PostMapping("/api/v1/auth/logout")
    public ApiResponse<Map<String, Object>> logout(HttpServletRequest request, HttpServletResponse response) {
        // 演示环境写请求须带 X-Request-Id 与当前轮次 X-Reset-Epoch。
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        return ApiResponse.success(auth.logout(request, response), request);
    }

    @GetMapping("/api/v1/auth/me")
    public ApiResponse<Map<String, Object>> me(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        return ApiResponse.success(auth.me(user), request);
    }
}
