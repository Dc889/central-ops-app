package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

@Component
public class AuthInterceptor implements HandlerInterceptor {
    private final SessionService sessions;

    public AuthInterceptor(SessionService sessions) {
        this.sessions = sessions;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String path = request.getRequestURI();
        boolean demoPath = path.startsWith("/api/v1/demo/");

        UserPrincipal business = sessions.resolve(request);
        if (business != null) {
            AuthSupport.bind(request, business);
        }
        if (demoPath) {
            UserPrincipal console = sessions.resolveConsole(request);
            if (console != null) {
                AuthSupport.bindConsole(request, console);
            }
        }

        if (isPublic(path)) {
            return true;
        }

        // 采集接入不使用会话，服务凭据在控制器内鉴权；复位期间同样阻断。
        if (path.startsWith("/api/v1/ingest/")) {
            if (sessions.isPaused()) {
                throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE);
            }
            return true;
        }

        // 复位期间阻止业务读写；演示控制面与探活除外。
        if (!demoPath && sessions.isPaused()) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE);
        }

        if (demoPath) {
            // 控制台登录与带任务凭据的复位进度在控制器内鉴权。
            // /demo/reset/status 是控制面状态查询，不得当作 reset_job_id 通配放行。
            if ("/api/v1/demo/login".equals(path)
                    || (isResetProgressPath(path) && "GET".equalsIgnoreCase(request.getMethod()))
                    || ("/api/v1/demo/reset".equals(path) && "POST".equalsIgnoreCase(request.getMethod())
                            && request.getHeader("X-Reset-Cred") != null)) {
                return true;
            }
            if (AuthSupport.currentConsole(request) != null) {
                return true;
            }
            // 仅有业务会话访问演示控制面 → 403；完全未登录 → 401。
            if (business != null) {
                throw new ApiException(ErrorCode.FORBIDDEN);
            }
            throw new ApiException(ErrorCode.UNAUTHENTICATED);
        }

        if (business == null) {
            throw new ApiException(ErrorCode.UNAUTHENTICATED);
        }
        return true;
    }

    private static boolean isPublic(String path) {
        return "/api/v1/health".equals(path)
                || "/api/v1/auth/login".equals(path)
                || "/api/v1/auth/logout".equals(path)
                || path.startsWith("/actuator/");
    }

    /** GET /api/v1/demo/reset/{reset_job_id}，排除字面量 status。 */
    static boolean isResetProgressPath(String path) {
        if ("/api/v1/demo/reset/status".equals(path)) {
            return false;
        }
        return path.matches("/api/v1/demo/reset/[^/]+");
    }
}
