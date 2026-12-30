package com.centralops.alert;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.centralops.common.ApiException;
import com.centralops.common.UserPrincipal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AlertRulesTest {
    private static UserPrincipal user(String id, String role) {
        return new UserPrincipal("S", id, "P", "测试", List.of(role), false, 0, 1);
    }

    private static Map<String, Object> timeShield() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("name", "维护屏蔽");
        body.put("shield_type", "TIME");
        body.put("targets", List.of("HOST000003"));
        body.put("time_range", Map.of("start_at", "2026-12-29T12:00:00.000+08:00", "end_at", "2026-12-29T13:00:00.000+08:00"));
        body.put("reason", Map.of("kind", "MAINTAIN"));
        return body;
    }

    @Test
    void shieldRejectsOpenEndedAndSelectAll() {
        assertDoesNotThrow(() -> ShieldService.validate(timeShield()));
        var noEnd = timeShield();
        noEnd.put("time_range", Map.of("start_at", "2026-12-29T12:00:00.000+08:00"));
        assertThrows(ApiException.class, () -> ShieldService.validate(noEnd));
        var all = timeShield();
        all.put("targets", List.of("ALL"));
        assertThrows(ApiException.class, () -> ShieldService.validate(all));
    }

    @Test
    void enrichExtractsAddressAndReplacesTitle() {
        Map<String, Object> rule = Map.of(
                "extract_rules", List.of(Map.of("source", "raw_content", "method", "REGEX",
                        "pattern", "host=(\\d+\\.\\d+\\.\\d+\\.\\d+)", "field", "src_addr")),
                "replace_rules", List.of(Map.of("field", "title", "from", "accel_temp_high", "to", "算力卡过热")));
        var extracted = EnrichService.extract(rule, Map.of("raw_content", "accel_temp_high host=10.10.8.21 card=2 value=92"));
        assertEquals("10.10.8.21", extracted.get("src_addr"));
        assertEquals("算力卡过热 host", EnrichService.replaceTitle(rule, "accel_temp_high host"));
    }

    @Test
    void enrichRejectsProtectedTargetAndBrokenRegex() {
        assertThrows(ApiException.class, () -> EnrichService.validate(Map.of(
                "name", "r", "order_no", 1, "fill_fields", List.of(Map.of("attr", "owner_name", "target", "owner_user_id")))));
        assertThrows(ApiException.class, () -> EnrichService.validate(Map.of(
                "name", "r", "order_no", 1, "extract_rules", List.of(Map.of("method", "REGEX", "pattern", "host=(")))));
    }

    @Test
    void ticketedAlertCannotBeClosedByHand() {
        Map<String, Object> alert = new LinkedHashMap<>();
        alert.put("handle_status", "HANDLING");
        alert.put("claimant_id", "ops01");
        alert.put("ticket_no", "TK1");
        alert.put("shielded", false);
        assertEquals(List.of(), AlertService.allowedActions(alert, user("ops01", "R4")));
        alert.put("ticket_no", null);
        assertEquals(List.of("CLOSE"), AlertService.allowedActions(alert, user("ops01", "R4")));
    }

    @Test
    void dedupKeySeparatesCards() {
        assertNotEquals(
                AlertPipeline.dedupKey("METRIC", "POL000001", "HOST000004", "1", "HOST000004", "gpu_temp"),
                AlertPipeline.dedupKey("METRIC", "POL000001", "HOST000004", "2", "HOST000004", "gpu_temp"));
    }
}
