package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@Component
public class AccessGuard {
    private final AuditService audits;

    public AccessGuard(AuditService audits) {
        this.audits = audits;
    }

    public void requireRoles(UserPrincipal user, String... roles) {
        if (!user.hasAnyRole(roles)) {
            deny(user, "ACCESS", null, "FORBIDDEN", roles);
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
    }

    public void requireAdmin(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireCmdbRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R5", "R6");
    }

    public void requireCmdbWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireAuditRead(UserPrincipal user) {
        requireRoles(user, "R1", "R6");
    }

    public void requireSpaceRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireNonGuest(UserPrincipal user) {
        if (!user.hasAnyRole("R1", "R2", "R3", "R4", "R5", "R6", "R7")) {
            deny(user, "ACCESS", null, "FORBIDDEN", "R1", "R2", "R3", "R4", "R5", "R6", "R7");
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
    }

    public void requireTicketOptions(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R5", "R7");
    }

    public void requireFlowsRead(UserPrincipal user) {
        requireRoles(user, "R1", "R2", "R3", "R5");
    }

    public void requireFlowsWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireSlasRead(UserPrincipal user) {
        requireRoles(user, "R1", "R2", "R3", "R5");
    }

    public void requireSlasWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireCatalogsRead(UserPrincipal user) {
        requireRoles(user, "R1", "R5");
    }

    public void requireCatalogsWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireMailRead(UserPrincipal user) {
        requireRoles(user, "R1", "R5");
    }

    public void requireMailWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireSurveysRead(UserPrincipal user) {
        requireRoles(user, "R1", "R5");
    }

    public void requireSurveysWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireFollowupWrite(UserPrincipal user) {
        requireRoles(user, "R1", "R5");
    }

    public void denyWithMessage(UserPrincipal user, String message) {
        HttpServletRequest request = currentRequest();
        if (request != null) {
            Map<String, Object> detail = new LinkedHashMap<>();
            detail.put("path", request.getRequestURI());
            detail.put("method", request.getMethod());
            detail.put("message", message);
            audits.denied(user, "ACCESS", request.getRequestURI(), "FORBIDDEN", detail, request);
        }
        throw new ApiException(ErrorCode.FORBIDDEN, message);
    }

    public void requireMonMetricsRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireMonMetricsWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireMonPluginsRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4");
    }

    public void requireMonPluginsWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireMonTasksRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4");
    }

    public void requireMonTasksWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireMonPoliciesRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4");
    }

    public void requireMonPoliciesWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireAlertsRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R5", "R6");
    }

    public void requireAlertClaim(UserPrincipal user) {
        requireRoles(user, "R1", "R4");
    }

    public void requireAlertAssign(UserPrincipal user) {
        requireRoles(user, "R1", "R5");
    }

    public void requireShieldsRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4");
    }

    public void requireShieldsWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireEnrichRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireEnrichWrite(UserPrincipal user) {
        requireRoles(user, "R1");
    }

    public void requireLogSecRead(UserPrincipal user) {
        requireRoles(user, "R1", "R6");
    }

    public void requireLogSecWrite(UserPrincipal user) {
        requireRoles(user, "R6");
    }

    public void requireLogOpsRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireLogIngest(UserPrincipal user) {
        requireRoles(user, "R1", "R6");
    }

    public void requireLlmRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireLlmWrite(UserPrincipal user) {
        requireRoles(user, "R6");
    }

    public void requireAppWrite(UserPrincipal user) {
        requireRoles(user, "R1", "R6");
    }

    public void requireKbRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireKbWrite(UserPrincipal user) {
        requireRoles(user, "R6");
    }

    public void requireAgentRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireAgentWrite(UserPrincipal user) {
        requireRoles(user, "R6");
    }

    public void requireAgentRun(UserPrincipal user) {
        requireRoles(user, "R4", "R6");
    }

    public void requireVisRead(UserPrincipal user) {
        requireRoles(user, "R1", "R5", "R6");
    }

    public void requireVisWrite(UserPrincipal user) {
        requireRoles(user, "R1", "R6");
    }

    public void requireRptRead(UserPrincipal user) {
        requireRoles(user, "R1", "R6");
    }

    public void requireRptWrite(UserPrincipal user, String path) {
        requireRoles(user, "R6");
    }

    public void requirePlay(UserPrincipal user) {
        requireRoles(user, "R1", "R2", "R3", "R4", "R5", "R6", "R7");
    }

    public void requireGwRead(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R6");
    }

    public void requireGwWrite(UserPrincipal user, String path, String method) {
        if (path != null && path.contains("/gw/apis/level")) {
            requireRoles(user, "R1");
            return;
        }
        if (path != null && (path.endsWith("/credentials") || path.contains("/gw/credentials/"))) {
            requireRoles(user, "R1", "R6");
            return;
        }
        if (path != null && path.endsWith("/approve")) {
            requireRoles(user, "R1");
            return;
        }
        requireRoles(user, "R1", "R4", "R6");
    }

    private void deny(UserPrincipal user, String objectType, String objectId, String action, String... roles) {
        HttpServletRequest request = currentRequest();
        if (request == null) {
            return;
        }
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("required_roles", Arrays.asList(roles));
        detail.put("path", request.getRequestURI());
        detail.put("method", request.getMethod());
        String target = objectId == null ? request.getRequestURI() : objectId;
        audits.denied(user, objectType, target, action, detail, request);
    }

    private static HttpServletRequest currentRequest() {
        var attrs = RequestContextHolder.getRequestAttributes();
        if (attrs instanceof ServletRequestAttributes servletAttrs) {
            return servletAttrs.getRequest();
        }
        return null;
    }
}
