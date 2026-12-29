package com.centralops.common;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import jakarta.servlet.http.HttpServletRequest;
import com.fasterxml.jackson.annotation.JsonProperty;

public record ApiResponse<T>(String code, String message, T data, List<Detail> errors,
                             @JsonProperty("request_id") String requestId,
                             @JsonProperty("server_time") String serverTime) {
    public record Detail(String code, String field, String msg) {}
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSSXXX");

    public static <T> ApiResponse<T> success(T data, HttpServletRequest request) {
        return new ApiResponse<>("OK", "成功", data, List.of(), RequestContext.read(request).requestId(), now());
    }

    static ApiResponse<Void> failure(ErrorCode code, List<Detail> errors, HttpServletRequest request) {
        return new ApiResponse<>(code.name(), errors.getFirst().msg(), null, errors, RequestContext.requestId(request), now());
    }

    private static String now() {
        return OffsetDateTime.now(ZoneOffset.ofHours(8)).format(TIME);
    }
}
