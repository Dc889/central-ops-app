package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import org.springframework.stereotype.Component;

@Component
public class AccessGuard {
    public void requireRoles(UserPrincipal user, String... roles) {
        if (!user.hasAnyRole(roles)) {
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

    public void requireNonGuest(UserPrincipal user) {
        if (!user.hasAnyRole("R1", "R2", "R3", "R4", "R5", "R6", "R7")) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
    }

    public void requireTicketOptions(UserPrincipal user) {
        requireRoles(user, "R1", "R4", "R5", "R7");
    }
}
