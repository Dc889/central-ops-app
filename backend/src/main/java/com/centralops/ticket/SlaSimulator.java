package com.centralops.ticket;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** SLA 工作小时试算，算法对齐 mock/data/p3.mjs 的 /slas/simulate。 */
public final class SlaSimulator {
    private SlaSimulator() {}

    @SuppressWarnings("unchecked")
    public static Map<String, Object> simulate(Map<String, Object> config, String startAt) {
        long start = OffsetDateTime.parse(startAt).toInstant().toEpochMilli();
        Map<String, Object> target = config.get("resolve_target") instanceof Map<?, ?> m
                ? (Map<String, Object>) m
                : Map.of("value", 24, "unit", "HOUR");
        double hours = toHours(target);
        Object calendar = config.get("calendar");
        boolean workday = !(calendar instanceof Map<?, ?> cal && "ALL_DAY".equals(cal.get("work_hours")));
        long cur = start + 8L * 3600_000L;
        double left = hours;
        List<Map<String, Object>> steps = new ArrayList<>();
        if (!workday) {
            cur += (long) (hours * 3600_000L);
            steps.add(step("全天计时", hours));
        } else {
            int guard = 0;
            while (left > 1e-9 && guard++ < 10000) {
                OffsetDateTime d = Instant.ofEpochMilli(cur).atOffset(ZoneOffset.UTC);
                int dow = d.getDayOfWeek().getValue() % 7; // Sun=0
                double h = d.getHour() + d.getMinute() / 60.0;
                if (dow == 0 || dow == 6 || h >= 18) {
                    long jump = ((dow == 5 && h >= 18) || dow == 6) ? (dow == 6 ? 48L : 72L) : 24L;
                    cur += jump * 3600_000L - (long) ((h - 9) * 3600_000L);
                    continue;
                }
                if (h < 9) {
                    cur += (long) ((9 - h) * 3600_000L);
                    continue;
                }
                double avail = 18 - h;
                double use = Math.min(avail, left);
                String day = Instant.ofEpochMilli(cur).atOffset(ZoneOffset.UTC).toLocalDate().toString();
                cur += (long) (use * 3600_000L);
                left -= use;
                steps.add(step(day + " 计入 " + use + " 小时", use));
            }
        }
        String due = Instant.ofEpochMilli(cur).toString().replace("Z", "+08:00");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("due_at", due);
        out.put("steps", steps);
        return out;
    }

    private static double toHours(Map<String, Object> target) {
        double value = ((Number) target.get("value")).doubleValue();
        return switch (String.valueOf(target.get("unit"))) {
            case "WORKDAY" -> value * 8;
            case "MINUTE" -> value / 60.0;
            default -> value;
        };
    }

    private static Map<String, Object> step(String label, double hours) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("step", label);
        m.put("hours", hours);
        return m;
    }
}
