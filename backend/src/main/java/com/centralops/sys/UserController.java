package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class UserController {
    private final UserService users;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public UserController(
            UserService users,
            AccessGuard access,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.users = users;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    public record CreateUserBody(String person_id, List<String> roles, String dept_id) {}

    public record RowVersionBody(Integer row_version) {}

    public record SetRolesBody(Integer row_version, List<String> roles) {}

    public record EntryQualificationBody(Integer row_version, Boolean can_handle_entry) {}

    @GetMapping("/api/v1/users")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            @RequestParam(required = false) String status,
            @RequestParam(name = "role_code", required = false) String roleCode,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(users.listUsers(page, pageSize, keyword, sort, status, roleCode), request);
    }

    @GetMapping("/api/v1/users/options")
    public ApiResponse<List<Map<String, Object>>> options(
            @RequestParam String purpose,
            @RequestParam(name = "ticket_type", required = false) String ticketType,
            @RequestParam(required = false) String keyword,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireNonGuest(user);
        return ApiResponse.success(users.listOptions(purpose, ticketType, keyword), request);
    }

    @GetMapping("/api/v1/users/{userId}")
    public ApiResponse<Map<String, Object>> detail(@PathVariable String userId, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(users.getUser(userId), request);
    }

    @PostMapping("/api/v1/users")
    public ApiResponse<Map<String, Object>> create(@RequestBody CreateUserBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(
                users.createUser(body.person_id(), body.roles(), body.dept_id(), user, request), request);
    }

    @PostMapping("/api/v1/users/{userId}/disable")
    public ApiResponse<Map<String, Object>> disable(
            @PathVariable String userId, @RequestBody RowVersionBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(users.disableUser(userId, body.row_version(), user, request), request);
    }

    @PostMapping("/api/v1/users/{userId}/enable")
    public ApiResponse<Map<String, Object>> enable(
            @PathVariable String userId, @RequestBody RowVersionBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(users.enableUser(userId, body.row_version(), user, request), request);
    }

    @PostMapping("/api/v1/users/{userId}/resend-activation")
    public ApiResponse<Map<String, Object>> resend(@PathVariable String userId, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(users.resendActivation(userId, user, request), request);
    }

    @PutMapping("/api/v1/users/{userId}/roles")
    public ApiResponse<Map<String, Object>> setRoles(
            @PathVariable String userId, @RequestBody SetRolesBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(users.setRoles(userId, body.row_version(), body.roles(), user, request), request);
    }

    @PutMapping("/api/v1/users/{userId}/entry-qualification")
    public ApiResponse<Map<String, Object>> setEntry(
            @PathVariable String userId, @RequestBody EntryQualificationBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(
                users.setEntryQualification(userId, body.row_version(), body.can_handle_entry(), user, request),
                request);
    }
}
