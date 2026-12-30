package com.centralops.mon;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

class PolicyJudgeTest {
    private static final List<PolicyJudge.Rule> RULES = List.of(
            new PolicyJudge.Rule("MAJOR", ">", 85, 3),
            new PolicyJudge.Rule("CRITICAL", ">", 90, 3));

    private static PolicyJudge.Verdict feed(PolicyJudge.State state, long bucket, double value) {
        return PolicyJudge.judge(state, RULES, 3, bucket, value);
    }

    @Test
    void firesOnlyTheHighestLevelAfterConsecutiveHits() {
        var first = feed(PolicyJudge.State.empty(), 1, 92);
        var second = feed(first.state(), 2, 92);
        assertNull(second.fire());
        assertEquals("CRITICAL", feed(second.state(), 3, 92).fire().level());
    }

    @Test
    void missingBucketClearsHitCounts() {
        var state = feed(feed(PolicyJudge.State.empty(), 1, 88).state(), 2, 88).state();
        assertNull(feed(state, 4, 88).fire());
    }

    @Test
    void sameOrOlderBucketIsIgnored() {
        var state = feed(PolicyJudge.State.empty(), 5, 92).state();
        assertNull(feed(state, 5, 92));
        assertNull(feed(state, 4, 92));
    }

    @Test
    void recoversAfterConsecutiveNormalPoints() {
        var v = feed(PolicyJudge.State.empty(), 1, 60);
        v = feed(v.state(), 2, 60);
        assertFalse(v.recovered());
        assertTrue(feed(v.state(), 3, 60).recovered());
    }

    @Test
    void percentAndStateValuesOutsideRangeAreRejected() {
        assertFalse(IngestService.inRange("NUMBER", "%", 101));
        assertFalse(IngestService.inRange("STATE", null, 2));
        assertTrue(IngestService.inRange("NUMBER", "℃", 101));
    }
}
