package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class GroupController {
    private final GroupService groups;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public GroupController(
            GroupService groups,
            AccessGuard access,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.groups = groups;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    public record CreateBody(String group_name) {}

    public record RenameBody(Integer row_version, String group_name) {}

    @GetMapping("/api/v1/groups")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireNonGuest(user);
        boolean adminView = user.hasAnyRole("R1");
        return ApiResponse.success(groups.list(page, pageSize, keyword, sort, adminView), request);
    }

    @GetMapping("/api/v1/groups/{groupId}")
    public ApiResponse<Map<String, Object>> detail(@PathVariable String groupId, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(groups.get(groupId), request);
    }

    @PostMapping("/api/v1/groups")
    public ApiResponse<Map<String, Object>> create(@RequestBody CreateBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(groups.create(body.group_name(), user, request), request);
    }

    @PutMapping("/api/v1/groups/{groupId}")
    public ApiResponse<Map<String, Object>> rename(
            @PathVariable String groupId, @RequestBody RenameBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(
                groups.rename(groupId, body.row_version(), body.group_name(), user, request), request);
    }

    @DeleteMapping("/api/v1/groups/{groupId}")
    public ApiResponse<Map<String, Object>> delete(
            @PathVariable String groupId,
            @RequestParam(name = "row_version") Integer rowVersion,
            HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(groups.delete(groupId, rowVersion, user, request), request);
    }
}
