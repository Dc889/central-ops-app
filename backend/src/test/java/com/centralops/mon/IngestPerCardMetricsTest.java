package com.centralops.mon;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.centralops.alert.AlertPipeline;
import com.centralops.common.DateTimes;
import com.centralops.common.JsonSupport;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;

class IngestPerCardMetricsTest {
    @Test
    void storesIndependentCardIdAndSlotNoForSlotsOneToEight() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        doNothing().when(jdbc).query(anyString(), any(RowCallbackHandler.class));

        Map<String, Object> target = Map.of(
                "status", "SUCCESS",
                "dispatch_batch", 1,
                "deploy_status", "SUCCESS",
                "interval_sec", 2,
                "plugin_id", "PLG000002",
                "plugin_version", "1.2.0");
        when(jdbc.queryForList(contains("FROM ops.mon_task_target"), anyString(), anyString())).thenReturn(List.of(target));
        when(jdbc.queryForList(contains("FROM ops.mon_metric"), anyString()))
                .thenReturn(List.of(Map.of("obj_model", "CARD", "value_type", "NUMBER", "unit", "℃")));
        when(jdbc.queryForList(contains("FROM ops.cmdb_card"), eq(String.class), anyString(), any()))
                .thenAnswer(inv -> List.of("HOST000004-" + inv.getArgument(3)));
        when(jdbc.queryForList(contains("FROM ops.mon_policy"), anyString(), anyString(), anyString())).thenReturn(List.of());

        List<Object[]> inserts = new ArrayList<>();
        when(jdbc.update(contains("INSERT INTO ops.metric_point"), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenAnswer(inv -> {
                    Object[] bind = new Object[inv.getArguments().length - 1];
                    System.arraycopy(inv.getArguments(), 1, bind, 0, bind.length);
                    inserts.add(bind);
                    return 1;
                });
        when(jdbc.update(contains("UPDATE ops.mon_task_target"), any(), any(), any(), any())).thenReturn(1);

        IngestService ingest = new IngestService(jdbc, new JsonSupport(new ObjectMapper()), mock(AlertPipeline.class));

        List<Map<String, Object>> points = new ArrayList<>();
        String now = DateTimes.formatApi(DateTimes.now());
        for (int slot = 1; slot <= 8; slot++) {
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("task_id", "TASK000001");
            point.put("ci_id", "HOST000004");
            point.put("dispatch_batch", 1);
            point.put("card_id", "HOST000004-" + slot);
            point.put("slot_no", slot);
            point.put("metric_code", "accel_temp");
            point.put("collected_at", now);
            point.put("value", 60.0 + slot);
            points.add(point);
        }

        Map<String, Object> out = ingest.metrics(Map.of("points", points), 1);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> results = (List<Map<String, Object>>) out.get("results");
        assertEquals(8, results.size());
        assertTrue(results.stream().allMatch(r -> "STORED".equals(r.get("outcome"))));
        assertEquals(8, inserts.size());
        for (int i = 0; i < 8; i++) {
            Object[] args = inserts.get(i);
            int slot = i + 1;
            assertEquals("accel_temp", args[1]);
            assertEquals("HOST000004-" + slot, args[2], "card_id must stay independent per slot");
            assertEquals("HOST000004", args[3]);
            assertEquals(slot, args[8], "slot_no must stay independent per slot");
            assertEquals(60.0 + slot, ((Number) args[9]).doubleValue());
            assertEquals("GOOD", args[10]);
        }
    }

    @Test
    void acceptsLongSlotNoFromJsonMapAndKeepsHostLevelDashCard() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        doNothing().when(jdbc).query(anyString(), any(RowCallbackHandler.class));
        Map<String, Object> target = Map.of(
                "status", "SUCCESS",
                "dispatch_batch", 1,
                "deploy_status", "SUCCESS",
                "interval_sec", 2,
                "plugin_id", "PLG000001",
                "plugin_version", "1.0.0");
        when(jdbc.queryForList(contains("FROM ops.mon_task_target"), anyString(), anyString())).thenReturn(List.of(target));
        when(jdbc.queryForList(contains("FROM ops.mon_metric"), anyString()))
                .thenReturn(List.of(Map.of("obj_model", "HOST", "value_type", "NUMBER", "unit", "%")));
        when(jdbc.queryForList(contains("FROM ops.mon_policy"), anyString(), anyString(), anyString())).thenReturn(List.of());

        List<Object[]> inserts = new ArrayList<>();
        when(jdbc.update(contains("INSERT INTO ops.metric_point"), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenAnswer(inv -> {
                    Object[] bind = new Object[inv.getArguments().length - 1];
                    System.arraycopy(inv.getArguments(), 1, bind, 0, bind.length);
                    inserts.add(bind);
                    return 1;
                });
        when(jdbc.update(contains("UPDATE ops.mon_task_target"), any(), any(), any(), any())).thenReturn(1);

        IngestService ingest = new IngestService(jdbc, new JsonSupport(new ObjectMapper()), mock(AlertPipeline.class));
        Map<String, Object> point = new LinkedHashMap<>();
        point.put("task_id", "TASK000002");
        point.put("ci_id", "HOST000001");
        point.put("dispatch_batch", 1);
        point.put("card_id", "-");
        point.put("slot_no", 3L);
        point.put("metric_code", "cpu_util");
        point.put("collected_at", DateTimes.formatApi(DateTimes.now()));
        point.put("value", 41.5);

        Map<String, Object> out = ingest.metrics(Map.of("points", List.of(point)), 1);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> results = (List<Map<String, Object>>) out.get("results");
        assertEquals("STORED", results.getFirst().get("outcome"));
        assertEquals(1, inserts.size());
        assertEquals("-", inserts.getFirst()[2]);
        assertEquals(null, inserts.getFirst()[8]);
    }
}
