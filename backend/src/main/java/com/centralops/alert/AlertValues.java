package com.centralops.alert;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import java.util.List;
import java.util.Map;

final class AlertValues {
    private AlertValues() {}

    /** 仅接受非空白字符串，去首尾空格。 */
    static String text(Object value) {
        if (value instanceof String s && !s.isBlank()) {
            return s.trim();
        }
        return null;
    }

    static boolean isInt(Object value) {
        return value instanceof Integer || value instanceof Long;
    }

    static ApiException invalid() {
        return new ApiException(ErrorCode.VALIDATION_FAILED);
    }

    static void requireRowVersion(Map<String, Object> body, Object current) {
        if (!isInt(body.get("row_version"))) {
            throw invalid();
        }
        if (((Number) body.get("row_version")).intValue() != ((Number) current).intValue()) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
    }

    static List<?> list(Object value) {
        return value instanceof List<?> l ? l : List.of();
    }
}
