package com.centralops.sys;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import java.util.List;
import org.junit.jupiter.api.Test;

class AccessGuardTest {
    private final AccessGuard guard = new AccessGuard();

    @Test
    void cmdbReadAllowsOpsRolesAndRejectsGuest() {
        assertDoesNotThrow(() -> guard.requireCmdbRead(user("R4")));
        ApiException ex = assertThrows(ApiException.class, () -> guard.requireCmdbRead(user("R8")));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
    }

    @Test
    void adminAndAuditGates() {
        assertDoesNotThrow(() -> guard.requireAdmin(user("R1")));
        assertThrows(ApiException.class, () -> guard.requireAdmin(user("R4")));
        assertDoesNotThrow(() -> guard.requireAuditRead(user("R6")));
        assertThrows(ApiException.class, () -> guard.requireAuditRead(user("R5")));
    }

    @Test
    void nonGuestRejectsR8Only() {
        assertDoesNotThrow(() -> guard.requireNonGuest(user("R5")));
        assertThrows(ApiException.class, () -> guard.requireNonGuest(user("R8")));
    }

    private static UserPrincipal user(String role) {
        return new UserPrincipal("s", "u", "p", "n", List.of(role), false, 0, 1);
    }
}
