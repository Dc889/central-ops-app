package com.centralops.logcenter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class RegexNamedGroupParseTest {

    @Test
    void parsesJsStyleNamedGroupsWithUnderscores() {
        Map<String, Object> rule = Map.of(
                "parser",
                "REGEX",
                "pattern",
                "time=(?<log_time>\\S+) user=(?<account>\\S+) action=(?<action>\\S+)",
                "field_map",
                List.of(
                        Map.of("source", "log_time", "target", "log_time"),
                        Map.of("source", "account", "target", "account")));
        var result = LogParseSupport.parseSample(
                rule, "time=2026-12-29T10:00:00+08:00 user=appuser action=query");
        assertTrue(result.ok(), () -> String.valueOf(result.errors()));
        assertEquals("appuser", result.fields().get("account"));
        assertEquals("2026-12-29T10:00:00+08:00", result.fields().get("log_time"));
        assertEquals("appuser", result.raw().get("account"));
        assertEquals("2026-12-29T10:00:00+08:00", result.raw().get("log_time"));
    }

    @Test
    void rejectsIncompleteRegexPattern() {
        Map<String, Object> rule = Map.of(
                "parser",
                "REGEX",
                "pattern",
                "(?<log_time>\\S+",
                "field_map",
                List.of(Map.of("source", "log_time", "target", "log_time")));
        var result = LogParseSupport.parseSample(rule, "x");
        assertFalse(result.ok());
        assertEquals("pattern", result.errors().get(0).get("field"));
    }
}
