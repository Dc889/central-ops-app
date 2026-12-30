package com.centralops.sys;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class DictController {
    private final DictService dicts;
    private final AccessGuard access;

    public DictController(DictService dicts, AccessGuard access) {
        this.dicts = dicts;
        this.access = access;
    }

    @GetMapping("/api/v1/dicts")
    public ApiResponse<List<Map<String, Object>>> list(
            @RequestParam(required = false) String kind, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireNonGuest(user);
        return ApiResponse.success(dicts.list(kind), request);
    }
}
