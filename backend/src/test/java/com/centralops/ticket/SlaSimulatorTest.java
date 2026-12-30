package com.centralops.ticket;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import org.junit.jupiter.api.Test;

class SlaSimulatorTest {
    @Test
    void fridayAfternoonTwentyFourWorkHoursCrossesWeekend() {
        Map<String, Object> config = Map.of(
                "calendar", Map.of(
                        "work_hours", java.util.List.of(
                                Map.of("days", java.util.List.of(1, 2, 3, 4, 5), "start", "09:00", "end", "18:00")),
                        "use_holiday", true),
                "resolve_target", Map.of("value", 24, "unit", "HOUR"));
        Map<String, Object> sim = SlaSimulator.simulate(config, "2027-01-08T16:00:00+08:00");
        String due = (String) sim.get("due_at");
        assertTrue(due.endsWith("+08:00"), due);
        assertTrue(due.substring(0, 10).compareTo("2027-01-13") >= 0, due);
    }
}
