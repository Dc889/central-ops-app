package com.centralops.sys;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

class AccessGuardTest {
    private final AuditService audits = mock(AuditService.class);
    private final AccessGuard guard = new AccessGuard(audits);

    @BeforeEach
    void bindRequest() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/users");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }

    @AfterEach
    void clearRequest() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void cmdbReadAllowsOpsRolesAndRejectsGuestWithDeniedAudit() {
        assertDoesNotThrow(() -> guard.requireCmdbRead(user("R4")));
        verifyNoInteractions(audits);

        ApiException ex = assertThrows(ApiException.class, () -> guard.requireCmdbRead(user("R8")));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
        verify(audits).denied(any(), eq("ACCESS"), eq("/api/v1/users"), eq("FORBIDDEN"), anyMap(), any());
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
        verify(audits).denied(any(), eq("ACCESS"), eq("/api/v1/users"), eq("FORBIDDEN"), anyMap(), any());
    }

    @Test
    void spaceReadAllowsOpsAndSecRejectsDesk() {
        assertDoesNotThrow(() -> guard.requireSpaceRead(user("R1")));
        assertDoesNotThrow(() -> guard.requireSpaceRead(user("R4")));
        assertDoesNotThrow(() -> guard.requireSpaceRead(user("R6")));
        ApiException ex = assertThrows(ApiException.class, () -> guard.requireSpaceRead(user("R5")));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
    }

    @Test
    void p5GatesMatchMockRoles() {
        assertDoesNotThrow(() -> guard.requireVisRead(user("R5")));
        assertThrows(ApiException.class, () -> guard.requireVisWrite(user("R5")));
        assertDoesNotThrow(() -> guard.requireVisWrite(user("R1")));
        assertThrows(ApiException.class, () -> guard.requireRptWrite(user("R1"), "/api/v1/rpt/datasets"));
        assertDoesNotThrow(() -> guard.requireRptWrite(user("R6"), "/api/v1/rpt/datasets"));
        assertDoesNotThrow(() -> guard.requirePlay(user("R7")));
        assertThrows(ApiException.class, () -> guard.requirePlay(user("R8")));
        assertDoesNotThrow(() -> guard.requireGwRead(user("R4")));
        assertThrows(ApiException.class, () -> guard.requireGwWrite(user("R4"), "/api/v1/gw/apis/level", "PUT"));
        assertDoesNotThrow(() -> guard.requireGwWrite(user("R1"), "/api/v1/gw/apis/level", "PUT"));
    }

    private static UserPrincipal user(String role) {
        return new UserPrincipal("s", "u", "p", "n", List.of(role), false, 0, 1);
    }
}
