package com.centralops.logcenter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class BastionLevelCleanTest {
    private static final List<Map<String, Object>> FIELD_MAP = List.of(
            Map.of("source", "log_time", "target", "log_time"),
            Map.of(
                    "source",
                    "level",
                    "target",
                    "level",
                    "transform",
                    "uppercase",
                    "missing",
                    "empty",
                    "infer_from_result",
                    false),
            Map.of("source", "account", "target", "account"),
            Map.of("source", "result", "target", "result"));

    @Test
    void uppercasesLevelAndLeavesMissingEmpty() {
        Map<String, Object> rule = Map.of("parser", "JSON", "field_map", FIELD_MAP);
        var ok = LogParseSupport.parseSample(
                rule,
                "{\"log_time\":\"2026-12-29T10:00:00+08:00\",\"level\":\"error\",\"account\":\"rank01\",\"result\":\"failed\"}");
        assertTrue(ok.ok());
        assertEquals("ERROR", ok.fields().get("level"));

        var missing = LogParseSupport.parseSample(
                rule,
                "{\"log_time\":\"2026-12-29T10:00:00+08:00\",\"account\":\"rank01\",\"result\":\"failed\"}");
        assertTrue(missing.ok());
        assertEquals("", missing.fields().get("level"));
    }
}
