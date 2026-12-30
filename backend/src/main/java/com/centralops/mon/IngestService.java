package com.centralops.mon;

import com.centralops.alert.AlertPipeline;
import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.fasterxml.jackson.core.type.TypeReference;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 采集端接入：下发指令、回执与指标上报。 */
@Service
public class IngestService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final AlertPipeline pipeline;

    public IngestService(JdbcTemplate jdbc, JsonSupport json, AlertPipeline pipeline) {
        this.jdbc = jdbc;
        this.json = json;
        this.pipeline = pipeline;
    }

    public void authenticate(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            throw new ApiException(ErrorCode.UNAUTHENTICATED);
        }
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.ingest_credential WHERE token_hash = ? AND status = 'ACTIVE' AND deleted = false",
                Integer.class, sha256(authorization.substring("Bearer ".length()).trim()));
        if (n == null || n < 1) {
            throw new ApiException(ErrorCode.UNAUTHENTICATED);
        }
    }

    /** 尚未回执的启动与停止指令；采集端重启或长时间无数据时重发启动指令。 */
    public List<Map<String, Object>> dispatches(String ciId) {
        if (ciId == null || ciId.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT t.task_id, t.deploy_status, t.obj_model, t.interval_sec, t.plugin_id, t.plugin_version, t.params,
                       tt.dispatch_batch,
                       CASE WHEN t.deploy_status = 'STOPPED' THEN 'STOP' ELSE 'START' END AS op
                FROM ops.mon_task_target tt
                JOIN ops.mon_task t ON t.task_id = tt.task_id AND t.deleted = false
                CROSS JOIN LATERAL (SELECT make_interval(secs => GREATEST(t.interval_sec * 3, 30)) AS quiet) w
                WHERE tt.ci_id = ? AND tt.deleted = false AND tt.dispatch_batch > 0 AND (
                    (t.deploy_status = 'STOPPED' AND NOT EXISTS (
                        SELECT 1 FROM ops.mon_dispatch_ack a WHERE a.task_id = tt.task_id AND a.ci_id = tt.ci_id
                            AND a.dispatch_batch = tt.dispatch_batch AND a.received_at >= tt.updated_at))
                    OR
                    (t.deploy_status <> 'STOPPED' AND tt.status IN ('DISPATCHING', 'SUCCESS')
                        AND (tt.last_report_at IS NULL OR tt.last_report_at < tt.dispatched_at OR tt.last_report_at < now() - w.quiet)
                        AND NOT EXISTS (
                            SELECT 1 FROM ops.mon_dispatch_ack a WHERE a.task_id = tt.task_id AND a.ci_id = tt.ci_id
                                AND a.dispatch_batch = tt.dispatch_batch
                                AND a.received_at >= GREATEST(tt.dispatched_at, now() - w.quiet))))
                ORDER BY t.task_id
                """,
                ciId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> params = new LinkedHashMap<>(json.map(r.get("params")));
            params.put("obj_model", r.get("obj_model"));
            params.put("metric_map", jdbc.queryForList(
                    "SELECT raw_metric, metric_code FROM ops.mon_plugin_metric WHERE plugin_id = ? AND plugin_version = ? AND deleted = false ORDER BY raw_metric",
                    r.get("plugin_id"), r.get("plugin_version")));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("task_id", r.get("task_id"));
            item.put("dispatch_batch", r.get("dispatch_batch"));
            item.put("op", r.get("op"));
            item.put("interval_sec", r.get("interval_sec"));
            item.put("plugin_id", r.get("plugin_id"));
            item.put("plugin_version", r.get("plugin_version"));
            item.put("params", params);
            item.put("deadline", DateTimes.formatApi(DateTimes.now().plusSeconds(60)));
            items.add(item);
        }
        return items;
    }

    /** 回执全部留痕；每个批次只有首个终局回执改变下发状态。 */
    @Transactional
    public Map<String, Object> ack(Map<String, Object> body, int resetEpoch) {
        String taskId = text(body.get("task_id"));
        String ciId = text(body.get("ci_id"));
        String result = text(body.get("result"));
        Integer batch = body.get("dispatch_batch") instanceof Integer i ? i : null;
        if (taskId == null || ciId == null || batch == null || !("SUCCESS".equals(result) || "FAILED".equals(result))) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT tt.status, tt.dispatch_batch, t.deploy_status
                FROM ops.mon_task_target tt
                JOIN ops.mon_task t ON t.task_id = tt.task_id AND t.deleted = false
                WHERE tt.task_id = ? AND tt.ci_id = ? AND tt.deleted = false
                FOR UPDATE
                """,
                taskId, ciId);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Map<String, Object> target = rows.getFirst();
        String status = (String) target.get("status");
        boolean current = batch.equals(((Number) target.get("dispatch_batch")).intValue());
        boolean stopped = "STOPPED".equals(target.get("deploy_status"));
        List<String> earlier = jdbc.queryForList(
                "SELECT result FROM ops.mon_dispatch_ack WHERE task_id = ? AND ci_id = ? AND dispatch_batch = ? AND accepted = true ORDER BY received_at LIMIT 1",
                String.class, taskId, ciId, batch);
        boolean accepted = current && (stopped || earlier.isEmpty() || earlier.getFirst().equals(result));
        String reason = text(body.get("fail_reason"));
        if (reason != null && reason.length() > 512) {
            reason = reason.substring(0, 512);
        }
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.mon_dispatch_ack (ack_id, task_id, ci_id, dispatch_batch, result, fail_reason, accepted, received_at, reset_epoch)
                VALUES (?,?,?,?,?,?,?,?,?)
                """,
                "ACK" + UUID.randomUUID().toString().replace("-", "").substring(0, 20),
                taskId, ciId, batch, result, reason, accepted, now, resetEpoch);
        boolean terminal = accepted && !stopped && earlier.isEmpty();
        boolean changes = terminal && ("DISPATCHING".equals(status) || ("SUCCESS".equals(status) && "FAILED".equals(result)));
        if (changes) {
            jdbc.update(
                    """
                    UPDATE ops.mon_task_target SET status = ?, collect_state = ?, fail_reason = ?, updated_at = ?,
                        row_version = row_version + 1 WHERE task_id = ? AND ci_id = ?
                    """,
                    result, "SUCCESS".equals(result) ? "NORMAL" : null, "FAILED".equals(result) ? reason : null, now, taskId, ciId);
            summarize(taskId, now);
        }
        return Map.of("accepted", accepted);
    }

    /** 整批先做归属校验，任一点不可受理则整批拒绝、不落库。 */
    @Transactional
    public Map<String, Object> metrics(Map<String, Object> body, int resetEpoch) {
        if (!(body.get("points") instanceof List<?> raw) || raw.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        // 串行化判定计数与告警合并。
        jdbc.query("SELECT pg_advisory_xact_lock(hashtext('ops.metric_ingest'))", rs -> { });

        List<Point> points = new ArrayList<>();
        for (Object o : raw) {
            points.add(parse(o));
        }
        List<Map<String, Object>> results = new ArrayList<>();
        for (int i = 0; i < points.size(); i++) {
            Map<String, Object> result = store(points.get(i), resetEpoch);
            result.put("index", i);
            results.add(result);
        }
        return Map.of("results", results);
    }

    private record Point(
            String taskId, String ciId, int batch, String cardRef, Integer slotNo, String metricCode,
            OffsetDateTime collectedAt, Double value, Map<String, Object> target) {}

    private Point parse(Object o) {
        if (!(o instanceof Map<?, ?> p)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String taskId = text(p.get("task_id"));
        String ciId = text(p.get("ci_id"));
        String metric = text(p.get("metric_code"));
        String collected = text(p.get("collected_at"));
        if (taskId == null || ciId == null || metric == null || collected == null || !(p.get("dispatch_batch") instanceof Integer batch)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        OffsetDateTime collectedAt;
        try {
            collectedAt = OffsetDateTime.parse(collected);
        } catch (DateTimeParseException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT tt.status, tt.dispatch_batch, t.deploy_status, t.interval_sec, t.plugin_id, t.plugin_version
                FROM ops.mon_task_target tt
                JOIN ops.mon_task t ON t.task_id = tt.task_id AND t.deleted = false
                WHERE tt.task_id = ? AND tt.ci_id = ? AND tt.deleted = false
                """,
                taskId, ciId);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.DISPATCH_UNKNOWN);
        }
        Map<String, Object> target = rows.getFirst();
        int current = ((Number) target.get("dispatch_batch")).intValue();
        String status = (String) target.get("status");
        if ("STOPPED".equals(target.get("deploy_status")) || "FAILED".equals(status) || "STOPPED".equals(status)) {
            throw new ApiException(ErrorCode.TARGET_INACTIVE);
        }
        if (current == 0 || "PENDING".equals(status) || "DISPATCHING".equals(status)) {
            throw new ApiException(ErrorCode.DISPATCH_PENDING);
        }
        if (batch < 1 || batch > current) {
            throw new ApiException(ErrorCode.DISPATCH_UNKNOWN);
        }
        Double value = p.get("value") instanceof Number n && Double.isFinite(n.doubleValue()) ? n.doubleValue() : null;
        // Jackson 对 Map 反序列化时整数可能是 Integer 或 Long，统一按 Number 读取，避免单卡 slot_no 被丢成 null。
        Integer slot = p.get("slot_no") instanceof Number n && n.doubleValue() == n.intValue() ? n.intValue() : null;
        return new Point(taskId, ciId, batch, text(p.get("card_id")), slot, metric, collectedAt, value, target);
    }

    private Map<String, Object> store(Point p, int resetEpoch) {
        OffsetDateTime now = DateTimes.now();
        List<Map<String, Object>> metrics = jdbc.queryForList(
                "SELECT obj_model, value_type, unit FROM ops.mon_metric WHERE metric_code = ? AND deleted = false", p.metricCode());
        boolean cardMetric = !metrics.isEmpty() && "CARD".equals(metrics.getFirst().get("obj_model"));
        String cardId = "-";
        Integer slot = null;
        boolean good = !metrics.isEmpty() && p.value() != null && !p.collectedAt().isAfter(now.plusSeconds(60));
        if (cardMetric) {
            slot = p.slotNo() != null ? p.slotNo() : slotOf(p.cardRef());
            List<String> cards = jdbc.queryForList(
                    "SELECT card_id FROM ops.cmdb_card WHERE ci_id = ? AND slot_no = ? AND deleted = false", String.class, p.ciId(), slot);
            if (cards.isEmpty()) {
                cardId = "INVALID:" + (slot == null ? "" : slot);
                good = false;
            } else {
                cardId = cards.getFirst();
            }
        }
        if (good) {
            good = inRange((String) metrics.getFirst().get("value_type"), (String) metrics.getFirst().get("unit"), p.value());
        }
        int inserted = jdbc.update(
                """
                INSERT INTO ops.metric_point (collected_at, metric_code, card_id, ci_id, task_id, dispatch_batch, plugin_id,
                    plugin_version, slot_no, value, quality, received_at, reset_epoch)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """,
                p.collectedAt(), p.metricCode(), cardId, p.ciId(), p.taskId(), p.batch(), p.target().get("plugin_id"),
                p.target().get("plugin_version"), slot, p.value(), good ? "GOOD" : "BAD", now, resetEpoch);
        Map<String, Object> result = new LinkedHashMap<>();
        if (inserted == 0) {
            result.put("outcome", "DUPLICATE");
            return result;
        }
        if (p.batch() < ((Number) p.target().get("dispatch_batch")).intValue()) {
            result.put("outcome", "STALE_BATCH");
            return result;
        }
        if (!good) {
            result.put("outcome", "BAD");
            return result;
        }
        jdbc.update(
                """
                UPDATE ops.mon_task_target SET last_report_at = ?, success_at = COALESCE(success_at, ?),
                    collect_state = 'NORMAL', interrupted_at = NULL WHERE task_id = ? AND ci_id = ?
                """,
                now, now, p.taskId(), p.ciId());
        String alertId = evaluate(p, slot, resetEpoch);
        result.put("outcome", "STORED");
        if (alertId != null) {
            result.put("alert_id", alertId);
        }
        return result;
    }

    private String evaluate(Point p, Integer slot, int resetEpoch) {
        List<Map<String, Object>> policies = jdbc.queryForList(
                """
                SELECT policy_id, policy_version, policy_name, recover_cond FROM ops.mon_policy
                WHERE deleted = false AND status = 'ENABLED' AND policy_type <> 'NODATA' AND metric_code = ?
                  AND task_ids @> ?::jsonb AND targets @> ?::jsonb
                ORDER BY policy_id
                """,
                p.metricCode(), json.write(List.of(p.taskId())), json.write(List.of(p.ciId())));
        String alertId = null;
        long bucket = Math.floorDiv(p.collectedAt().toEpochSecond(), ((Number) p.target().get("interval_sec")).longValue());
        String cardKey = slot == null ? "-" : String.valueOf(slot);
        for (Map<String, Object> policy : policies) {
            String policyId = (String) policy.get("policy_id");
            int version = ((Number) policy.get("policy_version")).intValue();
            List<PolicyJudge.Rule> rules = jdbc.query(
                    "SELECT level, operator, threshold, consecutive FROM ops.mon_policy_rule WHERE policy_id = ? AND deleted = false",
                    (rs, i) -> new PolicyJudge.Rule(rs.getString(1), rs.getString(2), rs.getDouble(3), rs.getInt(4)),
                    policyId);
            Object recoverRaw = json.map(policy.get("recover_cond")).get("consecutive");
            int recoverConsecutive = recoverRaw instanceof Number n && n.intValue() > 0 ? n.intValue() : 3;
            PolicyJudge.Verdict verdict = PolicyJudge.judge(
                    loadState(policyId, p.ciId(), cardKey, version), rules, recoverConsecutive, bucket, p.value());
            if (verdict == null) {
                continue;
            }
            saveState(policyId, p.ciId(), cardKey, version, verdict.state(), resetEpoch);
            if (verdict.fire() != null) {
                alertId = pipeline.raise(new AlertPipeline.MetricAlert(
                        policyId, version, (String) policy.get("policy_name"), p.ciId(), slot, p.metricCode(), p.value(),
                        verdict.fire().threshold(), verdict.fire().level(), p.collectedAt(), resetEpoch));
            } else if (verdict.recovered()) {
                pipeline.recover(policyId, p.ciId(), slot, p.metricCode(), resetEpoch);
            }
        }
        return alertId;
    }

    private PolicyJudge.State loadState(String policyId, String ciId, String cardKey, int version) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT last_bucket, hit_counts, recover_count FROM ops.mon_policy_counter WHERE policy_id = ? AND ci_id = ? AND card_id = ? AND policy_version = ?",
                policyId, ciId, cardKey, version);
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
                policyId, ciId, cardKey, version, state.lastBucket(), json.jsonb(state.hitCounts()), state.recoverCount(), resetEpoch);
    }

    private void summarize(String taskId, OffsetDateTime now) {
        List<String> statuses = jdbc.queryForList(
                "SELECT status FROM ops.mon_task_target WHERE task_id = ? AND deleted = false", String.class, taskId);
        if (statuses.stream().anyMatch(s -> "PENDING".equals(s) || "DISPATCHING".equals(s))) {
            return;
        }
        String deploy = statuses.stream().allMatch("SUCCESS"::equals) ? "SUCCESS"
                : statuses.stream().allMatch("FAILED"::equals) ? "FAILED" : "PARTIAL";
        jdbc.update(
                "UPDATE ops.mon_task SET deploy_status = ?, updated_at = ?, row_version = row_version + 1 WHERE task_id = ? AND deploy_status <> ?",
                deploy, now, taskId, deploy);
    }

    static boolean inRange(String valueType, String unit, double value) {
        if ("STATE".equals(valueType)) {
            return Set.of(0.0, 1.0).contains(value);
        }
        return !"%".equals(unit) || (value >= 0 && value <= 100);
    }

    private static Integer slotOf(String cardRef) {
        if (cardRef == null) {
            return null;
        }
        String tail = cardRef.substring(cardRef.lastIndexOf('-') + 1);
        return tail.matches("\\d{1,3}") ? Integer.valueOf(tail) : null;
    }

    private static String text(Object v) {
        return v instanceof String s && !s.isBlank() ? s.trim() : null;
    }

    static String sha256(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
