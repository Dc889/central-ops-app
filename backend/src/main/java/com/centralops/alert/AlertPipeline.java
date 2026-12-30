package com.centralops.alert;

import com.centralops.common.DateTimes;
import com.centralops.common.JsonSupport;
import com.centralops.common.SeqSupport;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 告警流水线：原始告警留痕 → 同键合并、升级、复发 → 新建实例时丰富、屏蔽。
 * 调用方负责串行化同键写入。
 */
@Component
public class AlertPipeline {
    private static final List<String> LEVEL_ORDER = List.of("INFO", "MINOR", "MAJOR", "CRITICAL");

    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final EnrichService enrich;
    private final ShieldService shields;
    private final AlertActionLog actionLog;

    public AlertPipeline(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq, EnrichService enrich,
            ShieldService shields, AlertActionLog actionLog) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.enrich = enrich;
        this.shields = shields;
        this.actionLog = actionLog;
    }

    public record MetricAlert(
            String policyId, int policyVersion, String policyName, String ciId, Integer slotNo, String metricCode,
            double value, double threshold, String level, OffsetDateTime occurredAt, int resetEpoch) {}

    /** @return 归属的告警编号；同一原始告警重复投递时返回首次结果 */
    @Transactional(propagation = Propagation.MANDATORY)
    public String raise(MetricAlert m) {
        String cardId = m.slotNo() == null ? null : String.valueOf(m.slotNo());
        String dedupKey = dedupKey("METRIC", m.policyId(), m.ciId(), cardId, m.ciId(), m.metricCode());
        String ingestKey = String.join("|", m.policyId(), m.ciId(), cardId == null ? "" : cardId, m.metricCode(),
                m.occurredAt().toInstant().toString());
        List<String> seen = jdbc.queryForList(
                "SELECT alert_id FROM ops.alert_raw WHERE source = 'METRIC' AND ingest_key = ?", String.class, ingestKey);
        if (!seen.isEmpty()) {
            return seen.getFirst();
        }

        Map<String, Object> host = host(m.ciId());
        String rawContent = m.metricCode() + "_high host=" + host.get("intranet_ip")
                + (cardId == null ? "" : " card=" + cardId) + " value=" + plain(m.value());
        String rawId = "RAW" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.alert_raw (raw_id, source, ingest_key, req_digest, rule_id, policy_version, object_type, ci_id,
                    card_id, group_key, raw_host, raw_content, metric_code, value, threshold, level, occurred_at, received_at, reset_epoch)
                VALUES (?,'METRIC',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                rawId, ingestKey, sha256(ingestKey + "|" + m.value()), m.policyId(), m.policyVersion(),
                cardId == null ? "HOST" : "CARD", m.ciId(), cardId, m.ciId(), host.get("intranet_ip"), rawContent,
                m.metricCode(), m.value(), m.threshold(), m.level(), m.occurredAt(), now, m.resetEpoch());

        List<Map<String, Object>> open = jdbc.queryForList(
                "SELECT * FROM ops.alert_event WHERE dedup_key = ? AND handle_status <> 'CLOSED' AND deleted = false FOR UPDATE",
                dedupKey);
        String alertId;
        String outcome;
        if (!open.isEmpty()) {
            alertId = (String) open.getFirst().get("alert_id");
            outcome = merge(open.getFirst(), m, now);
        } else {
            alertId = create(m, host, cardId, dedupKey, rawContent, now);
            outcome = "CREATED";
        }
        jdbc.update("UPDATE ops.alert_raw SET alert_id = ?, outcome = ? WHERE raw_id = ?", alertId, outcome, rawId);
        return alertId;
    }

    /** 恢复同键的未关闭、未恢复告警。 */
    @Transactional(propagation = Propagation.MANDATORY)
    public void recover(String policyId, String ciId, Integer slotNo, String metricCode, int resetEpoch) {
        String cardId = slotNo == null ? null : String.valueOf(slotNo);
        List<String> ids = jdbc.queryForList(
                """
                SELECT alert_id FROM ops.alert_event
                WHERE dedup_key = ? AND handle_status <> 'CLOSED' AND recover_status = 'FIRING' AND deleted = false FOR UPDATE
                """,
                String.class, dedupKey("METRIC", policyId, ciId, cardId, ciId, metricCode));
        OffsetDateTime now = DateTimes.now();
        for (String id : ids) {
            jdbc.update(
                    "UPDATE ops.alert_event SET recover_status = 'RECOVERED', recovered_at = ?, updated_at = ?, row_version = row_version + 1 WHERE alert_id = ?",
                    now, now, id);
            actionLog.record(id, "RECOVER", "SYSTEM", Map.of(), resetEpoch);
        }
    }

    /** 去重键：(source, rule_id, object_key, card_id, group_key, metric_code) 的 JSON 数组摘要。 */
    public static String dedupKey(String source, String ruleId, String ciId, String cardId, String groupKey, String metricCode) {
        String card = cardId == null ? "" : cardId;
        String[] parts = {source, ruleId, objectKey(ciId, cardId), card, groupKey == null ? "" : groupKey,
                metricCode == null ? "" : metricCode};
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < parts.length; i++) {
            sb.append(i == 0 ? "\"" : ",\"").append(parts[i].replace("\\", "\\\\").replace("\"", "\\\"")).append('"');
        }
        return sha256(sb.append(']').toString());
    }

    public static String objectKey(String ciId, String cardId) {
        return cardId == null ? ciId : ciId + ":" + cardId;
    }

    private String merge(Map<String, Object> alert, MetricAlert m, OffsetDateTime now) {
        String id = (String) alert.get("alert_id");
        boolean recurred = "RECOVERED".equals(alert.get("recover_status"));
        boolean upgraded = LEVEL_ORDER.indexOf(m.level()) > LEVEL_ORDER.indexOf((String) alert.get("level"));
        jdbc.update(
                """
                UPDATE ops.alert_event SET repeat_count = repeat_count + 1, last_value = ?, last_seen_at = ?, level = ?,
                    recover_status = 'FIRING', recovered_at = NULL, recur_count = recur_count + ?,
                    updated_at = ?, row_version = row_version + ?
                WHERE alert_id = ?
                """,
                m.value(), m.occurredAt(), upgraded ? m.level() : alert.get("level"), recurred ? 1 : 0,
                now, recurred || upgraded ? 1 : 0, id);
        if (upgraded) {
            actionLog.record(id, "UPGRADE", "SYSTEM", Map.of("level", m.level()), m.resetEpoch());
        }
        if (recurred) {
            actionLog.record(id, "RECUR", "SYSTEM", Map.of(), m.resetEpoch());
            return "RECURRED";
        }
        return upgraded ? "UPGRADED" : "MERGED";
    }

    private String create(MetricAlert m, Map<String, Object> host, String cardId, String dedupKey, String rawContent, OffsetDateTime now) {
        String bizName = (String) host.get("biz_name");
        Map<String, Object> draft = new LinkedHashMap<>();
        draft.put("source", "METRIC");
        draft.put("rule_id", m.policyId());
        draft.put("ci_id", m.ciId());
        draft.put("card_id", cardId);
        draft.put("metric_code", m.metricCode());
        draft.put("level", m.level());
        draft.put("biz_id", host.get("biz_id"));
        draft.put("raw_host", host.get("intranet_ip"));
        draft.put("raw_content", rawContent);
        draft.put("title", (bizName == null ? "" : "【" + bizName + "】") + m.policyName());

        Map<String, Object> attrs = new LinkedHashMap<>();
        List<String> enriched = enrich.apply(draft, attrs);
        List<ShieldService.Match> matches = shields.match(draft, now);
        boolean shielded = !matches.isEmpty();

        String alertId = seq.nextId("AL", "alert", 6);
        jdbc.update(
                """
                INSERT INTO ops.alert_event (alert_id, source, rule_id, object_key, card_id, group_key, metric_code, dedup_key,
                    ci_id, biz_id, cluster_id, module_id, title, level, last_value, enrich_attrs, owner_user_id,
                    recover_status, handle_status, shielded, initial_shielded, occurred_at, last_seen_at, reset_epoch)
                VALUES (?,'METRIC',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'FIRING','UNCLAIMED',?,?,?,?,?)
                """,
                alertId, m.policyId(), objectKey(m.ciId(), cardId), cardId, m.ciId(), m.metricCode(), dedupKey,
                m.ciId(), host.get("biz_id"), host.get("cluster_id"), host.get("module_id"), draft.get("title"), m.level(),
                m.value(), json.jsonb(attrs), host.get("owner_user_id"), shielded, shielded, m.occurredAt(), m.occurredAt(),
                m.resetEpoch());
        for (String ruleId : enriched) {
            actionLog.record(alertId, "ENRICH", "SYSTEM", Map.of("rule_id", ruleId), m.resetEpoch());
        }
        shields.recordHits(alertId, matches, now, m.resetEpoch());
        return alertId;
    }

    private Map<String, Object> host(String ciId) {
        return jdbc.queryForMap(
                """
                SELECT h.intranet_ip, h.module_id, m.cluster_id, b.biz_id, b.biz_name,
                       (SELECT p.user_id FROM ops.cmdb_maintainer mt JOIN ops.cmdb_person p ON p.person_id = mt.person_id
                        WHERE mt.ci_id = h.ci_id AND mt.status = 'ACTIVE' AND mt.is_primary AND mt.deleted = false) AS owner_user_id
                FROM ops.cmdb_host h
                JOIN ops.cmdb_module m ON m.module_id = h.module_id
                JOIN ops.cmdb_cluster cl ON cl.cluster_id = m.cluster_id
                JOIN ops.cmdb_biz b ON b.biz_id = cl.biz_id
                WHERE h.ci_id = ?
                """,
                ciId);
    }

    private static String plain(double value) {
        return value == Math.rint(value) ? String.valueOf((long) value) : String.valueOf(value);
    }

    static String sha256(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
