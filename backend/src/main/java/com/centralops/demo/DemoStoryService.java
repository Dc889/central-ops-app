package com.centralops.demo;

import com.centralops.alert.AlertPipeline;
import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.mon.PolicyJudge;
import com.fasterxml.jackson.core.type.TypeReference;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 演示故事线控制：升温/复温与对账快照（控制台会话）。
 */
@Service
public class DemoStoryService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final AlertPipeline pipeline;

    public DemoStoryService(JdbcTemplate jdbc, JsonSupport json, AlertPipeline pipeline) {
        this.jdbc = jdbc;
        this.json = json;
        this.pipeline = pipeline;
    }

    @Transactional
    public Map<String, Object> injectTemp(Map<String, Object> body, UserPrincipal console) {
        String ciId = text(body.get("ci_id"));
        if (ciId == null || ciId.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "ci_id", "须指定主机");
        }
        Integer slotNo = asInt(body.get("slot_no"));
        Double value = asDouble(body.get("value"));
        if (value == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "value", "须指定温度");
        }
        Integer hostExists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.cmdb_host WHERE ci_id = ? AND deleted = false", Integer.class, ciId);
        if (hostExists == null || hostExists < 1) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        List<Integer> slots = resolveSlots(ciId, slotNo);
        if (slots.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "slot_no", "目标显卡不存在");
        }
        int resetEpoch = console.resetEpoch();
        List<Map<String, Object>> points = new ArrayList<>();
        List<Map<String, Object>> alerts = new ArrayList<>();
        for (Integer slot : slots) {
            Map<String, Object> result = writeAndEvaluate(ciId, slot, value, true, resetEpoch);
            points.add((Map<String, Object>) result.get("point"));
            if (result.get("alert") != null) {
                alerts.add((Map<String, Object>) result.get("alert"));
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ci_id", ciId);
        out.put("slot_nos", slots);
        out.put("value", value);
        out.put("points", points);
        out.put("alerts", alerts);
        return out;
    }

    @Transactional
    public Map<String, Object> recoverTemp(Map<String, Object> body, UserPrincipal console) {
        String ciId = body == null ? null : text(body.get("ci_id"));
        Integer slotNo = body == null ? null : asInt(body.get("slot_no"));
        double normal = body != null && body.get("value") != null ? asDouble(body.get("value")) : 60.0;
        int resetEpoch = console.resetEpoch();
        List<String> hosts = ciId == null || ciId.isBlank()
                ? jdbc.queryForList(
                        """
                        SELECT DISTINCT ci_id FROM ops.metric_point
                        WHERE metric_code = 'accel_temp' AND quality = 'GOOD' AND deleted = false
                          AND value > 85
                        """,
                        String.class)
                : List.of(ciId);
        if (hosts.isEmpty() && ciId != null && !ciId.isBlank()) {
            hosts = List.of(ciId);
        }
        List<Map<String, Object>> recovered = new ArrayList<>();
        for (String host : hosts) {
            List<Integer> slots = resolveSlots(host, slotNo);
            for (Integer slot : slots) {
                Map<String, Object> result = writeAndEvaluate(host, slot, normal, false, resetEpoch);
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("ci_id", host);
                row.put("slot_no", slot);
                row.put("value", normal);
                row.put("point", result.get("point"));
                row.put("alert", result.get("alert"));
                recovered.add(row);
            }
        }
        return Map.of("recovered", recovered, "count", recovered.size());
    }

    @Transactional
    public Map<String, Object> createReconcileSnapshot(UserPrincipal console) {
        OffsetDateTime now = DateTimes.now();
        Integer onsite = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.cmdb_person WHERE presence_status = 'ONSITE' AND deleted = false",
                Integer.class);
        Integer alerts = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.alert_event
                WHERE deleted = false AND recover_status = 'FIRING' AND handle_status <> 'CLOSED' AND shielded = false
                """,
                Integer.class);
        Integer hosts = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.cmdb_host WHERE deleted = false", Integer.class);
        Integer cards = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.cmdb_card WHERE deleted = false", Integer.class);
        Double satisfaction = jdbc.query(
                """
                SELECT AVG(total_score) FROM ops.survey_answer
                WHERE deleted = false AND status = 'SUBMITTED' AND total_score IS NOT NULL
                """,
                rs -> rs.next() ? rs.getObject(1) == null ? null : rs.getDouble(1) : null);
        double sat = satisfaction == null ? 0.0 : Math.round(satisfaction) / 100.0;
        // 与演示口径对齐：按已评价工单满意率近似；种子基线约 0.8000。
        List<Map<String, Object>> submitted = jdbc.queryForList(
                "SELECT ticket_no, total_score FROM ops.survey_answer WHERE deleted = false AND status = 'SUBMITTED'");
        if (!submitted.isEmpty()) {
            Map<String, List<Double>> byTicket = new LinkedHashMap<>();
            for (Map<String, Object> a : submitted) {
                byTicket.computeIfAbsent((String) a.get("ticket_no"), k -> new ArrayList<>())
                        .add(((Number) a.get("total_score")).doubleValue());
            }
            long satTickets = byTicket.values().stream()
                    .filter(xs -> xs.stream().mapToDouble(Double::doubleValue).average().orElse(0) >= 80)
                    .count();
            sat = Math.round(satTickets * 10000.0 / byTicket.size()) / 10000.0;
        }
        String snapshotId = "SNAP" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase();
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("host_count", hosts == null ? 0 : hosts);
        detail.put("card_count", cards == null ? 0 : cards);
        detail.put("onsite_count", onsite == null ? 0 : onsite);
        detail.put("active_alert_count", alerts == null ? 0 : alerts);
        detail.put("satisfaction", sat);
        OffsetDateTime rangeStart = now.minusDays(1);
        jdbc.update(
                """
                INSERT INTO ops.stat_snapshot (
                    recon_id, stat_cutoff, range_start, onsite_count, active_alert_count, satisfaction,
                    detail_ids, reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,?,?,?::jsonb,?,?,?,?,?)
                """,
                snapshotId,
                now,
                rangeStart,
                onsite == null ? 0 : onsite,
                alerts == null ? 0 : alerts,
                sat,
                json.jsonb(detail),
                console.resetEpoch(),
                console.userId(),
                console.userId(),
                now,
                now);
        return snapshotOut(snapshotId);
    }

    public Map<String, Object> getReconcileSnapshot(String id) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.stat_snapshot WHERE recon_id = ? AND deleted = false", Integer.class, id);
        if (n == null || n < 1) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return snapshotOut(id);
    }

    private Map<String, Object> snapshotOut(String id) {
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT * FROM ops.stat_snapshot WHERE recon_id = ? AND deleted = false", id);
        Map<String, Object> detail = json.map(row.get("detail_ids"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("snapshot_id", row.get("recon_id"));
        out.put("recon_id", row.get("recon_id"));
        out.put("stat_cutoff", DateTimes.formatApi(row.get("stat_cutoff")));
        out.put("range_start", DateTimes.formatApi(row.get("range_start")));
        out.put("onsite_count", row.get("onsite_count"));
        out.put("active_alert_count", row.get("active_alert_count"));
        out.put("satisfaction", row.get("satisfaction") == null
                ? null
                : ((Number) row.get("satisfaction")).doubleValue());
        out.put("host_count", detail.getOrDefault("host_count", 0));
        out.put("card_count", detail.getOrDefault("card_count", 0));
        out.put("created_at", DateTimes.formatApi(row.get("created_at")));
        return out;
    }

    private Map<String, Object> writeAndEvaluate(
            String ciId, int slotNo, double value, boolean heat, int resetEpoch) {
        List<Map<String, Object>> cards = jdbc.queryForList(
                "SELECT card_id FROM ops.cmdb_card WHERE ci_id = ? AND slot_no = ? AND deleted = false",
                ciId,
                slotNo);
        if (cards.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "slot_no", "目标显卡不存在");
        }
        String cardId = (String) cards.getFirst().get("card_id");
        List<Map<String, Object>> targets = jdbc.queryForList(
                """
                SELECT t.task_id, t.interval_sec, tt.dispatch_batch, t.plugin_id, t.plugin_version
                FROM ops.mon_task t
                JOIN ops.mon_task_target tt ON tt.task_id = t.task_id AND tt.ci_id = ? AND tt.deleted = false
                JOIN ops.mon_policy p ON p.deleted = false AND p.status = 'ENABLED' AND p.metric_code = 'accel_temp'
                  AND p.task_ids @> ('["' || t.task_id || '"]')::jsonb
                  AND p.targets @> ('["' || ? || '"]')::jsonb
                WHERE t.deleted = false AND t.deploy_status = 'SUCCESS'
                ORDER BY t.task_id
                LIMIT 1
                """,
                ciId,
                ciId);
        if (targets.isEmpty()) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "无可用采集任务，无法写入温度点");
        }
        Map<String, Object> target = targets.getFirst();
        String taskId = (String) target.get("task_id");
        int interval = ((Number) target.get("interval_sec")).intValue();
        int batch = ((Number) target.get("dispatch_batch")).intValue();
        String pluginId = (String) target.get("plugin_id");
        String pluginVersion = String.valueOf(target.get("plugin_version"));
        OffsetDateTime base = DateTimes.now().minusSeconds(interval * 3L);
        String alertId = null;
        Map<String, Object> lastPoint = null;
        // 连续写入足够点数，立刻满足 consecutive=3，15 秒内可产生/恢复告警。
        for (int i = 0; i < 3; i++) {
            OffsetDateTime collectedAt = base.plusSeconds((long) interval * (i + 1));
            jdbc.update(
                    """
                    INSERT INTO ops.metric_point (collected_at, metric_code, card_id, ci_id, task_id, dispatch_batch,
                        plugin_id, plugin_version, slot_no, value, quality, received_at, reset_epoch)
                    VALUES (?,?,?,?,?,?,?,?,?,?, 'GOOD', ?,?)
                    ON CONFLICT DO NOTHING
                    """,
                    collectedAt,
                    "accel_temp",
                    cardId,
                    ciId,
                    taskId,
                    batch,
                    pluginId,
                    pluginVersion,
                    slotNo,
                    value,
                    DateTimes.now(),
                    resetEpoch);
            lastPoint = Map.of(
                    "ci_id", ciId,
                    "card_id", cardId,
                    "slot_no", slotNo,
                    "metric_code", "accel_temp",
                    "value", value,
                    "collected_at", DateTimes.formatApi(collectedAt));
            alertId = evaluate(taskId, ciId, slotNo, value, collectedAt, interval, resetEpoch);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("point", lastPoint);
        if (alertId != null) {
            List<Map<String, Object>> alerts = jdbc.queryForList(
                    """
                    SELECT alert_id, title, level, recover_status, handle_status, last_value, ci_id, card_id, metric_code
                    FROM ops.alert_event WHERE alert_id = ? AND deleted = false
                    """,
                    alertId);
            if (!alerts.isEmpty()) {
                Map<String, Object> a = new LinkedHashMap<>(alerts.getFirst());
                a.put("op", heat ? "HEAT" : "COOL");
                out.put("alert", a);
            }
        }
        return out;
    }

    private String evaluate(
            String taskId, String ciId, Integer slot, double value, OffsetDateTime collectedAt, int interval, int resetEpoch) {
        List<Map<String, Object>> policies = jdbc.queryForList(
                """
                SELECT policy_id, policy_version, policy_name, recover_cond FROM ops.mon_policy
                WHERE deleted = false AND status = 'ENABLED' AND policy_type <> 'NODATA' AND metric_code = 'accel_temp'
                  AND task_ids @> ?::jsonb AND targets @> ?::jsonb
                ORDER BY policy_id
                """,
                json.write(List.of(taskId)),
                json.write(List.of(ciId)));
        String alertId = null;
        long bucket = Math.floorDiv(collectedAt.toEpochSecond(), Math.max(interval, 1));
        String cardKey = String.valueOf(slot);
        for (Map<String, Object> policy : policies) {
            String policyId = (String) policy.get("policy_id");
            int version = ((Number) policy.get("policy_version")).intValue();
            List<PolicyJudge.Rule> rules = jdbc.query(
                    "SELECT level, operator, threshold, consecutive FROM ops.mon_policy_rule WHERE policy_id = ? AND deleted = false",
                    (rs, i) -> new PolicyJudge.Rule(rs.getString(1), rs.getString(2), rs.getDouble(3), rs.getInt(4)),
                    policyId);
            Object recoverRaw = json.map(policy.get("recover_cond")).get("consecutive");
            int recoverConsecutive = recoverRaw instanceof Number n && n.intValue() > 0 ? n.intValue() : 3;
            PolicyJudge.State state = loadState(policyId, ciId, cardKey, version);
            PolicyJudge.Verdict verdict = PolicyJudge.judge(state, rules, recoverConsecutive, bucket, value);
            if (verdict == null) {
                continue;
            }
            saveState(policyId, ciId, cardKey, version, verdict.state(), resetEpoch);
            if (verdict.fire() != null) {
                alertId = pipeline.raise(new AlertPipeline.MetricAlert(
                        policyId,
                        version,
                        (String) policy.get("policy_name"),
                        ciId,
                        slot,
                        "accel_temp",
                        value,
                        verdict.fire().threshold(),
                        verdict.fire().level(),
                        collectedAt,
                        resetEpoch));
            } else if (verdict.recovered()) {
                pipeline.recover(policyId, ciId, slot, "accel_temp", resetEpoch);
                List<String> ids = jdbc.queryForList(
                        """
                        SELECT alert_id FROM ops.alert_event
                        WHERE ci_id = ? AND card_id = ? AND metric_code = 'accel_temp'
                          AND recover_status = 'RECOVERED' AND deleted = false
                        ORDER BY updated_at DESC LIMIT 1
                        """,
                        String.class,
                        ciId,
                        String.valueOf(slot));
                if (!ids.isEmpty()) {
                    alertId = ids.getFirst();
                }
            }
        }
        return alertId;
    }

    private PolicyJudge.State loadState(String policyId, String ciId, String cardKey, int version) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT last_bucket, hit_counts, recover_count FROM ops.mon_policy_counter WHERE policy_id = ? AND ci_id = ? AND card_id = ? AND policy_version = ?",
                policyId,
                ciId,
                cardKey,
                version);
        if (rows.isEmpty()) {
            return PolicyJudge.State.empty();
        }
        Map<String, Object> row = rows.getFirst();
        Map<String, Integer> counts = json.read(row.get("hit_counts"), new TypeReference<Map<String, Integer>>() {});
        return new PolicyJudge.State(
                row.get("last_bucket") == null ? null : ((Number) row.get("last_bucket")).longValue(),
                counts == null ? Map.of() : counts,
                ((Number) row.get("recover_count")).intValue());
    }

    private void saveState(String policyId, String ciId, String cardKey, int version, PolicyJudge.State state, int resetEpoch) {
        jdbc.update(
                """
                INSERT INTO ops.mon_policy_counter (policy_id, ci_id, card_id, policy_version, last_bucket, hit_counts, recover_count, reset_epoch)
                VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT (policy_id, ci_id, card_id) DO UPDATE SET policy_version = EXCLUDED.policy_version,
                    last_bucket = EXCLUDED.last_bucket, hit_counts = EXCLUDED.hit_counts,
                    recover_count = EXCLUDED.recover_count, updated_at = now()
                """,
                policyId,
                ciId,
                cardKey,
                version,
                state.lastBucket(),
                json.jsonb(state.hitCounts()),
                state.recoverCount(),
                resetEpoch);
    }

    private List<Integer> resolveSlots(String ciId, Integer slotNo) {
        if (slotNo != null) {
            Integer n = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.cmdb_card WHERE ci_id = ? AND slot_no = ? AND deleted = false",
                    Integer.class,
                    ciId,
                    slotNo);
            return n != null && n > 0 ? List.of(slotNo) : List.of();
        }
        return jdbc.queryForList(
                "SELECT slot_no FROM ops.cmdb_card WHERE ci_id = ? AND deleted = false ORDER BY slot_no",
                Integer.class,
                ciId);
    }

    private static String text(Object v) {
        return v == null ? null : String.valueOf(v).trim();
    }

    private static Integer asInt(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof Number n) {
            return n.intValue();
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static Double asDouble(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof Number n) {
            return n.doubleValue();
        }
        try {
            return Double.parseDouble(String.valueOf(v));
        } catch (NumberFormatException ex) {
            return null;
        }
    }
}
