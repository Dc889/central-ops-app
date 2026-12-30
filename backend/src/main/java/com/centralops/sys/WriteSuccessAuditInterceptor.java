package com.centralops.sys;

import com.centralops.common.AuditService;
import com.centralops.common.AuthSupport;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * C05：写操作成功时补记 SUCCESS 审计；业务层已显式落库时跳过，避免重复。
 */
@Component
public class WriteSuccessAuditInterceptor implements HandlerInterceptor {
    private static final Set<String> WRITE = Set.of("POST", "PUT", "PATCH", "DELETE");

    private final AuditService audits;

    public WriteSuccessAuditInterceptor(AuditService audits) {
        this.audits = audits;
    }

    @Override
    public void afterCompletion(
            HttpServletRequest request, HttpServletResponse response, Object handler, Exception ex) {
        if (ex != null) {
            return;
        }
        if (!WRITE.contains(request.getMethod().toUpperCase())) {
            return;
        }
        if (response.getStatus() < 200 || response.getStatus() >= 300) {
            return;
        }
        String path = request.getRequestURI();
        if (path.startsWith("/actuator/") || "/api/v1/health".equals(path)) {
            return;
        }
        // 只读型 POST（如仪表盘查询）不记成功审计，避免噪声。
        if (path.endsWith("/query") || path.endsWith("/preview") || path.endsWith("/stats")) {
            return;
        }
        if (audits.alreadyRecorded(request)) {
            return;
        }
        UserPrincipal console = AuthSupport.currentConsole(request);
        UserPrincipal user = AuthSupport.currentUser(request);
        UserPrincipal operator = console != null ? console : user;
        if (operator == null && "/api/v1/auth/login".equals(path)) {
            // 登录成功时尚无绑定主体时，用匿名占位补一条认证成功审计。
            audits.success(
                    null,
                    "AUTH",
                    "login",
                    "LOGIN",
                    Map.of("path", path, "method", request.getMethod()),
                    request);
            return;
        }
        if (operator == null) {
            return;
        }
        audits.success(
                operator,
                "API",
                path,
                request.getMethod().toUpperCase(),
                Map.of("path", path, "method", request.getMethod()),
                request);
    }
}
