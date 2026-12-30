package com.centralops.sys;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AuditController {
    private final AuditQueryService audits;
    private final AccessGuard access;

    public AuditController(AuditQueryService audits, AccessGuard access) {
        this.audits = audits;
        this.access = access;
    }

    @GetMapping("/api/v1/audits")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            @RequestParam(name = "reset_epoch", required = false) String resetEpoch,
            @RequestParam(name = "operator_id", required = false) String operatorId,
            @RequestParam(name = "object_type", required = false) String objectType,
            @RequestParam(name = "object_id", required = false) String objectId,
            @RequestParam(required = false) String result,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireAuditRead(user);
        return ApiResponse.success(
                audits.listAudits(
                        page, pageSize, keyword, sort, resetEpoch, operatorId, objectType, objectId, result, from, to),
                request);
    }
}
