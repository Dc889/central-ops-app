package com.centralops.common;

import java.util.List;

public record UserPrincipal(
        String sessionId,
        String userId,
        String personId,
        String name,
        List<String> roles,
        boolean canHandleEntry,
        int authEpoch,
        int resetEpoch) {

    public boolean hasAnyRole(String... codes) {
        for (String code : codes) {
            if (roles.contains(code)) {
                return true;
            }
        }
        return false;
    }
}
