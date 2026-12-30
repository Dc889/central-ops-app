package com.centralops.sys;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.ErrorCode;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class GroupServiceTest {
    private final GroupService groups =
            new GroupService(org.mockito.Mockito.mock(JdbcTemplate.class),
                    org.mockito.Mockito.mock(AuditService.class),
                    org.mockito.Mockito.mock(SessionService.class));

    @Test
    void normalizeNameRejectsBlankAndTooLong() {
        assertThrows(ApiException.class, () -> GroupService.normalizeName(null));
        assertThrows(ApiException.class, () -> GroupService.normalizeName("   "));
        assertThrows(ApiException.class, () -> GroupService.normalizeName("x".repeat(51)));
        assertEquals("验收组", GroupService.normalizeName("  验收组  "));
    }

    @Test
    void normalizeNameCodeIsValidationFailed() {
        ApiException ex = assertThrows(ApiException.class, () -> GroupService.normalizeName(""));
        assertEquals(ErrorCode.VALIDATION_FAILED, ex.code());
    }
}
