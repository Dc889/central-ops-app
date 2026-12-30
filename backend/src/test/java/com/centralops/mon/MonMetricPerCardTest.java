package com.centralops.mon;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.centralops.common.ApiAdvice;
import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuditService;
import com.centralops.common.AuthSupport;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatchers;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

class MonMetricPerCardTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final MonMetricService metrics = new MonMetricService(jdbc, new JsonSupport(new ObjectMapper()));
    private final AuditService audits = mock(AuditService.class);
    private final AccessGuard access = new AccessGuard(audits);

    @BeforeEach
    void bindRequest() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/mon/cards/latest");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        when(jdbc.queryForObject(contains("FROM ops.mon_metric WHERE metric_code"), eq(Integer.class), ArgumentMatchers.<Object>any()))
                .thenReturn(1);
    }

    @AfterEach
    void clearRequest() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void seriesFiltersBySlotAndCardAndPassthroughFields() {
        OffsetDateTime t1 = DateTimes.now().minusSeconds(120);
        OffsetDateTime t2 = DateTimes.now().minusSeconds(60);
        when(jdbc.queryForList(contains("FROM ops.metric_point"), any(Object[].class)))
                .thenReturn(List.of(
                        Map.of("collected_at", t2, "value", 71.5),
                        Map.of("collected_at", t1, "value", 68.0)));

        Map<String, Object> out = metrics.series("accel_temp", "HOST000004", 3, "HOST000004-3");
        assertEquals("accel_temp", out.get("metric_code"));
        assertEquals("HOST000004", out.get("ci_id"));
        assertEquals(3, out.get("slot_no"));
        assertEquals("HOST000004-3", out.get("card_id"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> points = (List<Map<String, Object>>) out.get("points");
        assertEquals(2, points.size());
        assertEquals(DateTimes.formatApi(t1), points.get(0).get("ts"));
        assertEquals(DateTimes.formatApi(t2), points.get(1).get("ts"));
        assertTrue(points.get(0).get("ts").toString().endsWith("+08:00"));

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
        verify(jdbc).queryForList(sql.capture(), args.capture());
        assertTrue(sql.getValue().contains("slot_no = ?"));
        assertTrue(sql.getValue().contains("card_id = ?"));
        Object[] bound = args.getValue();
        assertEquals("accel_temp", bound[0]);
        assertEquals("HOST000004", bound[1]);
        assertEquals("HOST000004", bound[2]);
        assertEquals(3, bound[3]);
        assertEquals("HOST000004-3", bound[4]);
    }

    @Test
    void seriesWithoutCardScopeKeepsCompatAndNullPassthrough() {
        when(jdbc.queryForList(contains("FROM ops.metric_point"), any(Object[].class))).thenReturn(List.of());
        Map<String, Object> out = metrics.series("accel_temp", "HOST000001", null, null);
        assertNull(out.get("slot_no"));
        assertNull(out.get("card_id"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> points = (List<Map<String, Object>>) out.get("points");
        assertEquals(30, points.size());
        assertTrue(points.getFirst().get("ts").toString().endsWith("+08:00"));
    }

    @Test
    void seriesRejectsNonPositiveSlotNo() {
        ApiException ex = assertThrows(ApiException.class, () -> metrics.series("accel_temp", "HOST000001", 0, null));
        assertEquals(ErrorCode.VALIDATION_FAILED, ex.code());
    }

    @Test
    void cardsLatestReturnsDistinctLatestGoodSamplesWithPlusEight() {
        OffsetDateTime newer = DateTimes.now();
        OffsetDateTime older = newer.minusSeconds(30);
        when(jdbc.queryForList(contains("DISTINCT ON"), any(Object[].class))).thenReturn(List.of(
                mapItem("HOST000004", "HOST000004-1", 1, 61.0, newer),
                mapItem("HOST000004", "HOST000004-2", 2, 62.5, older),
                mapItem("HOST000005", "HOST000005-1", 1, 63.0, newer)));

        Map<String, Object> out = metrics.cardsLatest("accel_temp", "HOST000004, HOST000005,HOST000004");
        assertEquals("accel_temp", out.get("metric_code"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) out.get("items");
        assertEquals(3, items.size());
        assertEquals("HOST000004-1", items.get(0).get("card_id"));
        assertEquals(1, items.get(0).get("slot_no"));
        assertEquals(61.0, items.get(0).get("value"));
        assertTrue(items.get(0).get("collected_at").toString().endsWith("+08:00"));

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
        verify(jdbc).queryForList(sql.capture(), args.capture());
        assertTrue(sql.getValue().contains("DISTINCT ON (ci_id, slot_no)"));
        assertTrue(sql.getValue().contains("card_id <> '-'"));
        Object[] bound = args.getValue();
        assertEquals("accel_temp", bound[0]);
        assertEquals("HOST000004", bound[1]);
        assertEquals("HOST000005", bound[2]);
    }

    @Test
    void cardsLatestValidatesMetricAndCiIdLimit() {
        assertEquals(
                ErrorCode.VALIDATION_FAILED,
                assertThrows(ApiException.class, () -> metrics.cardsLatest(" ", null)).code());
        assertEquals(
                ErrorCode.VALIDATION_FAILED,
                assertThrows(ApiException.class, () -> metrics.cardsLatest(null, null)).code());

        String tooMany = IntStream.rangeClosed(1, 101)
                .mapToObj(i -> String.format("HOST%06d", i))
                .collect(Collectors.joining(","));
        assertEquals(
                ErrorCode.VALIDATION_FAILED,
                assertThrows(ApiException.class, () -> metrics.cardsLatest("accel_temp", tooMany)).code());
    }

    @Test
    void cardsLatestGuestIsForbiddenWithDeniedAudit() {
        MonMetricController controller = new MonMetricController(metrics, access, mock(SessionService.class), "demo");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/mon/cards/latest");
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000010");
        AuthSupport.bind(request, new UserPrincipal("s", "guest01", "p", "访客", List.of("R8"), false, 0, 1));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        ApiException ex = assertThrows(ApiException.class, () -> controller.cardsLatest("accel_temp", null, request));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
        verify(audits).denied(any(), eq("ACCESS"), eq("/api/v1/mon/cards/latest"), eq("FORBIDDEN"), any(), any());
    }

    @Test
    void cardsLatestAllowsOpsAndReturnsPayload() {
        when(jdbc.queryForList(contains("DISTINCT ON"), any(Object[].class))).thenReturn(List.of());
        MonMetricController controller = new MonMetricController(metrics, access, mock(SessionService.class), "demo");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/mon/cards/latest");
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000011");
        AuthSupport.bind(request, new UserPrincipal("s", "ops01", "p", "运维", List.of("R4"), false, 0, 1));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        ApiResponse<Map<String, Object>> response = controller.cardsLatest("accel_temp", null, request);
        assertEquals("OK", response.code());
        assertEquals("accel_temp", response.data().get("metric_code"));
    }

    @Test
    void seriesTypeMismatchSlotNoReturns422() throws Exception {
        MonMetricController controller = new MonMetricController(metrics, access, mock(SessionService.class), "demo");
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new ApiAdvice()).build();

        mvc.perform(get("/api/v1/mon/series")
                        .param("metric_code", "accel_temp")
                        .param("ci_id", "HOST000001")
                        .param("slot_no", "abc")
                        .requestAttr(AuthSupport.ATTR, new UserPrincipal("s", "ops01", "p", "运维", List.of("R4"), false, 0, 1)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void cardsLatestMissingMetricReturns422() {
        MonMetricController controller = new MonMetricController(metrics, access, mock(SessionService.class), "demo");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/mon/cards/latest");
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000012");
        AuthSupport.bind(request, new UserPrincipal("s", "ops01", "p", "运维", List.of("R4"), false, 0, 1));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        ApiException ex = assertThrows(ApiException.class, () -> controller.cardsLatest(null, null, request));
        assertEquals(ErrorCode.VALIDATION_FAILED, ex.code());
    }

    private static Map<String, Object> mapItem(String ciId, String cardId, int slot, double value, OffsetDateTime at) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("ci_id", ciId);
        row.put("card_id", cardId);
        row.put("slot_no", slot);
        row.put("value", value);
        row.put("collected_at", at);
        return row;
    }
}
