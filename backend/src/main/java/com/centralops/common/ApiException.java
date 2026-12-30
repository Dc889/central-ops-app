package com.centralops.common;

public class ApiException extends RuntimeException {
    private final ErrorCode code;
    private final String field;
    private final String detailMsg;

    public ApiException(ErrorCode code) {
        this(code, null, code.name());
    }

    public ApiException(ErrorCode code, String message) {
        this(code, null, message == null || message.isBlank() ? code.name() : message);
    }

    public ApiException(ErrorCode code, String field, String detailMsg) {
        super(detailMsg == null || detailMsg.isBlank() ? code.name() : detailMsg);
        this.code = code;
        this.field = field;
        this.detailMsg = detailMsg == null || detailMsg.isBlank() ? code.name() : detailMsg;
    }

    public ErrorCode code() {
        return code;
    }

    public String field() {
        return field;
    }

    public String detailMsg() {
        return detailMsg;
    }
}
