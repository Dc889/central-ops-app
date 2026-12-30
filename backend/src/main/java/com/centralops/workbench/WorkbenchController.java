package com.centralops.workbench;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WorkbenchController {
    private final WorkbenchOverviewService overview;
    private final WorkbenchTablesService tables;
    private final AccessGuard access;

    public WorkbenchController(
            WorkbenchOverviewService overview, WorkbenchTablesService tables, AccessGuard access) {
        this.overview = overview;
        this.tables = tables;
        this.access = access;
    }

    @GetMapping("/api/v1/workbench/overview")
    public ApiResponse<Map<String, Object>> overview(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireNonGuest(user);
        return ApiResponse.success(overview.overview(), request);
    }

    @GetMapping("/api/v1/workbench/tables")
    public ApiResponse<Map<String, Object>> table(
            @RequestParam("page") String page,
            @RequestParam(value = "tab", required = false) String tab,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireNonGuest(user);
        Map<String, Object> data = tables.getTable(page, tab);
        if (data == null) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return ApiResponse.success(data, request);
    }
}
