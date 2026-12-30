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
        UserPrincipal principal = sessions.resolve(request);
        if (principal != null) {
            AuthSupport.bind(request, principal);
        }
        String path = request.getRequestURI();
        if (isPublic(path)) {
            return true;
        }
        if (principal == null) {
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
}
