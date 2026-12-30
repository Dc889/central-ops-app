package com.centralops.mon;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 单个（策略, 主机, 卡）序列的阈值判定。 */
public final class PolicyJudge {
    private static final List<String> SEVERITY = List.of("CRITICAL", "MAJOR", "MINOR", "INFO");

    private PolicyJudge() {}

    public record Rule(String level, String operator, double threshold, int consecutive) {}

    public record State(Long lastBucket, Map<String, Integer> hitCounts, int recoverCount) {
        public static State empty() {
            return new State(null, Map.of(), 0);
        }
    }

    /** fire 为本点应产生原始告警的规则；recovered 表示连续正常点数达到恢复门槛。 */
    public record Verdict(State state, Rule fire, boolean recovered) {}

    /** @return 乱序或同一时间桶的重复点返回 null */
    public static Verdict judge(State state, List<Rule> rules, int recoverConsecutive, long bucket, double value) {
        if (state.lastBucket() != null && bucket <= state.lastBucket()) {
            return null;
        }
        boolean gap = state.lastBucket() != null && bucket - state.lastBucket() >= 2;
        Map<String, Integer> counts = new LinkedHashMap<>();
        Rule fire = null;
        boolean anyHit = false;
        for (Rule rule : rules) {
            boolean hit = matches(value, rule.operator(), rule.threshold());
            int previous = gap ? 0 : state.hitCounts().getOrDefault(rule.level(), 0);
            int count = hit ? previous + 1 : 0;
            counts.put(rule.level(), count);
            anyHit |= hit;
            if (count >= rule.consecutive()
                    && (fire == null || SEVERITY.indexOf(rule.level()) < SEVERITY.indexOf(fire.level()))) {
                fire = rule;
            }
        }
        int recover = anyHit ? 0 : (gap ? 0 : state.recoverCount()) + 1;
        return new Verdict(new State(bucket, counts, recover), fire, recover >= recoverConsecutive);
    }

    static boolean matches(double value, String operator, double threshold) {
        return switch (operator) {
            case ">" -> value > threshold;
            case "≥", ">=" -> value >= threshold;
            case "<" -> value < threshold;
            case "≤", "<=" -> value <= threshold;
            case "=" -> value == threshold;
            case "≠", "!=" -> value != threshold;
            default -> false;
        };
    }
}
