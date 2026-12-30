package com.centralops.sys;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class AuthInterceptorDemoStatusTest {
    @Test
    void resetStatusIsNotTreatedAsProgressPath() {
        assertFalse(AuthInterceptor.isResetProgressPath("/api/v1/demo/reset/status"));
        assertTrue(AuthInterceptor.isResetProgressPath("/api/v1/demo/reset/RJ001"));
    }

    @Test
    void businessSessionOnResetStatusReturnsForbidden() {
        SessionService sessions = mock(SessionService.class);
        UserPrincipal business = new UserPrincipal(
                "S1", "admin01", "P1", "陈启明", List.of("R1"), false, 0, 1);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/demo/reset/status");
        when(sessions.resolve(request)).thenReturn(business);
        when(sessions.resolveConsole(request)).thenReturn(null);
        when(sessions.isPaused()).thenReturn(false);

        AuthInterceptor interceptor = new AuthInterceptor(sessions);
        ApiException ex = assertThrows(
                ApiException.class,
                () -> interceptor.preHandle(request, new MockHttpServletResponse(), new Object()));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
    }

    @Test
    void anonymousOnResetStatusReturnsUnauthenticated() {
        SessionService sessions = mock(SessionService.class);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/demo/reset/status");
        when(sessions.resolve(request)).thenReturn(null);
        when(sessions.resolveConsole(request)).thenReturn(null);
        when(sessions.isPaused()).thenReturn(false);

        AuthInterceptor interceptor = new AuthInterceptor(sessions);
        ApiException ex = assertThrows(
                ApiException.class,
                () -> interceptor.preHandle(request, new MockHttpServletResponse(), new Object()));
        assertEquals(ErrorCode.UNAUTHENTICATED, ex.code());
    }

    @Test
    void consoleSessionOnResetStatusPasses() throws Exception {
        SessionService sessions = mock(SessionService.class);
        UserPrincipal console = new UserPrincipal(
                "C1", "admin01", "P1", "陈启明", List.of("R1"), false, 0, 1);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/demo/reset/status");
        when(sessions.resolve(request)).thenReturn(null);
        when(sessions.resolveConsole(request)).thenReturn(console);
        when(sessions.isPaused()).thenReturn(false);

        AuthInterceptor interceptor = new AuthInterceptor(sessions);
        assertTrue(interceptor.preHandle(request, new MockHttpServletResponse(), new Object()));
    }
}
