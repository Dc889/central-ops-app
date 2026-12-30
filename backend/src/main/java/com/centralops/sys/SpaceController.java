package com.centralops.sys;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SpaceController {
    private final SpaceService spaces;
    private final AccessGuard access;

    public SpaceController(SpaceService spaces, AccessGuard access) {
        this.spaces = spaces;
        this.access = access;
    }

    @GetMapping("/api/v1/spaces")
    public ApiResponse<List<Map<String, Object>>> list(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireSpaceRead(user);
        return ApiResponse.success(spaces.listSpaces(user.userId()), request);
    }

    @GetMapping("/api/v1/spaces/{spaceId}/members")
    public ApiResponse<List<Map<String, Object>>> members(
            @PathVariable String spaceId, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAdmin(user);
        return ApiResponse.success(spaces.listMembers(spaceId), request);
    }
}
