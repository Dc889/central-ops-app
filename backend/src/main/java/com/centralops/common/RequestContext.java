package com.centralops.common;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import java.util.regex.Pattern;

public record RequestContext(String requestId, Integer resetEpoch) {
    static final String ID = RequestContext.class.getName() + ".id";
    private static final Pattern UUID_TEXT = Pattern.compile("(?i)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");

    static String requestId(HttpServletRequest request) {
        if (request.getAttribute(ID) == null) {
            String id = request.getHeader("X-Request-Id");
            if (id == null || !UUID_TEXT.matcher(id).matches()) {
                id = UUID.randomUUID().toString();
            }
            request.setAttribute(ID, id);
        }
        return (String) request.getAttribute(ID);
    }

    public static RequestContext read(HttpServletRequest request) {
        String suppliedId = request.getHeader("X-Request-Id");
        if (suppliedId != null && !UUID_TEXT.matcher(suppliedId).matches()) {
            throw new ApiException(ErrorCode.BAD_REQUEST);
        }
        String epoch = request.getHeader("X-Reset-Epoch");
        try {
            Integer value = epoch == null ? null : Integer.valueOf(epoch);
            if (value != null && value < 0) throw new NumberFormatException();
            return new RequestContext(requestId(request), value);
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.BAD_REQUEST);
        }
    }

    /** 写操作在任何业务变更前调用，当前轮次由服务端读取。 */
    public static RequestContext forWrite(HttpServletRequest request, boolean demo, int currentEpoch) {
        RequestContext context = read(request);
        if (request.getHeader("X-Request-Id") == null || (demo && context.resetEpoch == null)) {
            throw new ApiException(ErrorCode.BAD_REQUEST);
        }
        if (demo && context.resetEpoch != currentEpoch) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        return new RequestContext(context.requestId, demo ? currentEpoch : 0);
    }
}
