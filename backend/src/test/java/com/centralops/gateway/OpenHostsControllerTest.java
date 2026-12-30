package com.centralops.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.ErrorCode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;

class OpenHostsControllerTest {
    @Test
    void rejectsForgedInternalHeaderValueOne() {
        GatewayInternalToken token = new GatewayInternalToken("real-random-token");
        OpenHostsController controller = new OpenHostsController(mock(JdbcTemplate.class), token);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000001");
        request.addHeader(GatewayInternalToken.HEADER, "1");

        ApiException ex = assertThrows(ApiException.class, () -> controller.hosts(null, null, request));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
    }

    @Test
    void rejectsMissingInternalHeader() {
        GatewayInternalToken token = new GatewayInternalToken("real-random-token");
        OpenHostsController controller = new OpenHostsController(mock(JdbcTemplate.class), token);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000002");

        ApiException ex = assertThrows(ApiException.class, () -> controller.hosts(null, null, request));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
    }

    @Test
    void acceptsMatchingInternalToken() {
        GatewayInternalToken token = new GatewayInternalToken("real-random-token");
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenReturn(List.of(Map.of(
                "ci_id", "HOST000001",
                "hostname", "gpu-a01",
                "device_model", "G1",
                "biz_id", "BIZ-001",
                "run_status", "ONLINE")));
        OpenHostsController controller = new OpenHostsController(jdbc, token);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000003");
        request.addHeader(GatewayInternalToken.HEADER, "real-random-token");

        ApiResponse<Map<String, Object>> response = controller.hosts("HOST000001", null, request);
        assertEquals("OK", response.code());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) response.data().get("items");
        assertEquals(1, items.size());
        assertEquals("HOST000001", items.getFirst().get("ci_id"));
    }

    @Test
    void constantTimeMatchRejectsWrongToken() {
        GatewayInternalToken token = new GatewayInternalToken("abcdef");
        assertEquals(false, token.matches("abcdeg"));
        assertEquals(false, token.matches("1"));
        assertEquals(true, token.matches("abcdef"));
    }
}
