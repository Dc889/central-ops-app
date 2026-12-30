package com.centralops.common;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class ApiAdvice {
    private static final Logger LOG = LoggerFactory.getLogger(ApiAdvice.class);

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ApiResponse<Void>> validation(MethodArgumentNotValidException ex, HttpServletRequest request) {
        var code = ErrorCode.VALIDATION_FAILED;
        var errors = ex.getBindingResult().getAllErrors().stream()
                .map(error -> new ApiResponse.Detail(code.name(),
                        error instanceof org.springframework.validation.FieldError field ? field.getField() : null,
                        error.getDefaultMessage())).toList();
        return ResponseEntity.status(code.status()).body(ApiResponse.failure(code, errors, request));
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ApiResponse<Void>> failure(Exception ex, HttpServletRequest request) {
        String field = null;
        ErrorCode code = switch (ex) {
            case ApiException business -> business.code();
            case NoResourceFoundException ignored -> ErrorCode.NOT_FOUND;
            case HttpRequestMethodNotSupportedException ignored -> ErrorCode.METHOD_NOT_ALLOWED;
            case HttpMessageNotReadableException ignored -> ErrorCode.BAD_REQUEST;
            case org.springframework.web.method.annotation.MethodArgumentTypeMismatchException mismatch -> {
                field = mismatch.getName();
                yield ErrorCode.VALIDATION_FAILED;
            }
            case org.springframework.web.bind.ServletRequestBindingException ignored -> ErrorCode.BAD_REQUEST;
            case org.springframework.beans.TypeMismatchException ignored -> ErrorCode.BAD_REQUEST;
            default -> ErrorCode.INTERNAL_ERROR;
        };
        if (code == ErrorCode.INTERNAL_ERROR) LOG.error("Request {} failed", RequestContext.requestId(request), ex);
        String msg = code.name();
        if (ex instanceof ApiException business) {
            if (business.field() != null) {
                field = business.field();
            }
            msg = business.detailMsg();
        }
        var errors = List.of(new ApiResponse.Detail(code.name(), field, msg));
        return ResponseEntity.status(code.status()).body(ApiResponse.failure(code, errors, request));
    }
}
