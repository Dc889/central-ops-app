package com.centralops.sys;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

class DictServiceTest {
    @Test
    void rejectsMissingOrUnknownKind() {
        DictService dicts = new DictService(mock(JdbcTemplate.class));
        assertEquals(ErrorCode.VALIDATION_FAILED, assertThrows(ApiException.class, () -> dicts.list(null)).code());
        assertEquals(ErrorCode.VALIDATION_FAILED, assertThrows(ApiException.class, () -> dicts.list("")).code());
        assertEquals(
                ErrorCode.VALIDATION_FAILED, assertThrows(ApiException.class, () -> dicts.list("NOT_A_KIND")).code());
    }

    @Test
    @SuppressWarnings("unchecked")
    void roleDictReturnsCodeLabelPairs() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.query(anyString(), any(RowMapper.class))).thenReturn(List.of(Map.of("code", "R1", "label", "系统管理员")));
        DictService dicts = new DictService(jdbc);
        List<Map<String, Object>> roles = dicts.list("ROLE");
        assertEquals(1, roles.size());
        assertEquals("R1", roles.getFirst().get("code"));
    }
}
