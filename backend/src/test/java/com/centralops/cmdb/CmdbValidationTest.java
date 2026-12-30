package com.centralops.cmdb;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.ErrorCode;
import com.centralops.sys.SessionService;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class CmdbValidationTest {
    private final CmdbService cmdb = new CmdbService(mock(JdbcTemplate.class), mock(AuditService.class), mock(SessionService.class));

    @Test
    void rejectsIllegalPageSize() {
        ApiException ex = assertThrows(ApiException.class, () -> cmdb.listBiz(1, 30, null, null, null));
        assertEquals(ErrorCode.VALIDATION_FAILED, ex.code());
    }

    @Test
    void optionsKindIsValidated() {
        ApiException ex = assertThrows(ApiException.class, () -> cmdb.listOptions("UNKNOWN", null, null));
        assertEquals(ErrorCode.VALIDATION_FAILED, ex.code());
    }

    @Test
    void hostOptionsRequireBizId() {
        ApiException ex = assertThrows(ApiException.class, () -> cmdb.listOptions("HOST", null, null));
        assertEquals(ErrorCode.VALIDATION_FAILED, ex.code());
    }
}
