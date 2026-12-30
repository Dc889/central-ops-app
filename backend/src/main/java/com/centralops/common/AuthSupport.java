package com.centralops.common;

import jakarta.servlet.http.HttpServletRequest;

public final class AuthSupport {
    public static final String ATTR = AuthSupport.class.getName() + ".principal";
    public static final String COOKIE = "OPS_SID";

    private AuthSupport() {}

    public static UserPrincipal requireUser(HttpServletRequest request) {
        UserPrincipal user = currentUser(request);
        if (user == null) {
            throw new ApiException(ErrorCode.UNAUTHENTICATED);
        }
        return user;
    }

    public static UserPrincipal currentUser(HttpServletRequest request) {
        Object value = request.getAttribute(ATTR);
        return value instanceof UserPrincipal principal ? principal : null;
    }

    public static void bind(HttpServletRequest request, UserPrincipal principal) {
        request.setAttribute(ATTR, principal);
    }
}
