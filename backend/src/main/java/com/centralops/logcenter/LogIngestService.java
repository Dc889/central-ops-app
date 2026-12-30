package com.centralops.logcenter;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LogIngestService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;
    private final LogHostLookup hosts;

    public LogIngestService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq, LogHostLookup hosts) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.hosts = hosts;
    }

    @Transactional
    public Map<String, Object> ingest(Map<String, Object> body, UserPrincipal user) {
        String logType = str(body.get("log_type"));
        if (!LogValues.LOG_TYPES.contains(logType)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "log_type", "日志类型不在允许范围内");
        }
        Object recordsObj = body.get("records");
        if (!(recordsObj instanceof List<?> records) || records.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "records", "原始日志不能为空");
        }
        if (records.size() > 500) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "records", "单批不超过 500 条");
        }
        String sourceAddr = str(body.get("source_addr"));
        String ciHint = str(body.get("ci_id"));
        int accepted = 0;
        int failed = 0;
        int quarantined = 0;
        List<String> logIds = new ArrayList<>();
        for (Object rec : records) {
            if (rec instanceof Map<?, ?> m && Boolean.TRUE.equals(m.get("__undecodable"))) {
                quarantined++;
                insertQuarantine(sourceAddr, logType);
                continue;
            }
            Map<String, Object> result = ingestOne(logType, sourceAddr, rec, ciHint, user);
            if ("accepted".equals(result.get("kind"))) {
                accepted++;
                logIds.add(str(result.get("log_id")));
            } else {
                failed++;
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accepted", accepted);
        out.put("filtered", 0);
        out.put("failed", failed);
        out.put("quarantined", quarantined);
        out.put("log_ids", logIds);
        return out;
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> ingestOne(String logType, String sourceAddr, Object record, String ciHint, UserPrincipal user) {
        String rawText = record instanceof String s ? s : json.write(record);
        Object parsedRecord = record;
        if (record instanceof String s) {
            try {
                parsedRecord = new com.fasterxml.jackson.databind.ObjectMapper().readValue(s, Object.class);
            } catch (Exception ex) {
                parsedRecord = null;
            }
        }
        if (parsedRecord instanceof String || parsedRecord == null) {
            pushFailure(logType, sourceAddr, null, List.of(Map.of("result", "PARSE_FAILED")), rawText, user);
            return Map.of("kind", "failed");
        }
        if (!(parsedRecord instanceof Map<?, ?>)) {
            parsedRecord = Map.of();
        }
        List<Map<String, Object>> rules = enabledCleanRules(logType);
        Map<String, Object> parsed = null;
        String usedRule = null;
        List<Map<String, Object>> attempts = new ArrayList<>();
        for (Map<String, Object> rule : rules) {
            LogParseSupport.ParseResult p = LogParseSupport.parseSample(rule, rawText);
            attempts.add(Map.of(
                    "clean_rule_id",
                    rule.get("clean_rule_id"),
                    "result",
                    p.ok() ? "OK" : "PARSE_FAILED"));
            if (p.ok()) {
                parsed = p.fields();
                usedRule = str(rule.get("clean_rule_id"));
                break;
            }
        }
        if (!rules.isEmpty() && parsed == null) {
            pushFailure(logType, sourceAddr, str(rules.getFirst().get("clean_rule_id")), attempts, rawText, user);
            return Map.of("kind", "failed");
        }
        if (parsed == null) {
            parsed = new LinkedHashMap<>((Map<String, Object>) parsedRecord);
            parsed.put("content", LogMaskSupport.scrubSecrets(rawText));
            parsed.put("parse_status", "UNPARSED");
        }
        String logId = seq.nextId("LG", "log_event", 6);
        String dst = str(firstNonBlank(parsed.get("dst_ip"), ciHint));
        String ciId = hosts.ciIdForDst(dst);
        if (ciId == null && ciHint != null && !ciHint.isBlank()) {
            ciId = ciHint;
        }
        String accountPlain = str(parsed.get("account"));
        String mobilePlain = str(parsed.get("mobile"));
        String contentPlain = str(firstNonBlank(parsed.get("content"), rawText));
        if (mobilePlain.isBlank()) {
            var mm = LogMaskSupport.MOBILE_RE.matcher(contentPlain);
            if (mm.find()) {
                mobilePlain = mm.group();
            }
        }
        String account = accountPlain;
        String mobile = mobilePlain;
        String content = contentPlain;
        Object extra = parsed.get("extra_fields");
        Map<String, Object> extraFields = extra instanceof Map<?, ?> m ? new LinkedHashMap<>((Map<String, Object>) m) : Map.of();

        List<Map<String, Object>> maskRules = activeMaskRules("INGEST", logType);
        for (Map<String, Object> mr : maskRules) {
            String field = str(mr.get("mask_field"));
            if ("FIELD".equals(str(mr.get("mask_mode"))) && !field.isBlank()) {
                if ("mobile".equals(field) && !mobile.isBlank()) {
                    mobile = String.valueOf(LogMaskSupport.applyAlgo(mobile, mr));
                    content = LogMaskSupport.MOBILE_RE.matcher(content).replaceAll(x -> String.valueOf(LogMaskSupport.applyAlgo(x.group(), mr)));
                } else if ("account".equals(field) && !account.isBlank()) {
                    account = String.valueOf(LogMaskSupport.applyAlgo(account, mr));
                } else if ("content".equals(field)) {
                    content = String.valueOf(LogMaskSupport.applyAlgo(content, mr));
                }
            } else {
                content = LogMaskSupport.MOBILE_RE.matcher(content).replaceAll(x -> String.valueOf(LogMaskSupport.applyAlgo(x.group(), mr)));
                if (!mobile.isBlank()) {
                    mobile = String.valueOf(LogMaskSupport.applyAlgo(mobile, mr));
                }
            }
        }

        OffsetDateTime logTime = parseTime(parsed.get("log_time"));
        String level = str(parsed.get("level"));
        String action = str(parsed.get("action"));
        String result = str(parsed.get("result"));
        String hostName = hosts.hostName(ciId);
        String bizId = hosts.bizId(ciId);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.log_event (
                  log_id, log_type, log_time, level, account, account_plain, src_ip, dst_ip, mobile, mobile_plain,
                  action, result, content, content_plain, extra_fields, ci_id, host_name, biz_id, clean_rule_id,
                  parse_status, created_by, updated_by, reset_epoch, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?,?,?,?,?,?,?,?,?)
                """,
                logId,
                logType,
                logTime,
                level,
                account,
                accountPlain,
                firstNonBlank(parsed.get("src_ip"), sourceAddr),
                dst,
                mobile,
                mobilePlain,
                action,
                result,
                content,
                contentPlain,
                json.jsonb(extraFields),
                ciId,
                hostName,
                bizId,
                usedRule,
                str(firstNonBlank(parsed.get("parse_status"), "PARSED")),
                user.userId(),
                user.userId(),
                user.resetEpoch(),
                now);

        Map<String, Object> row = new LinkedHashMap<>();
        row.put("log_id", logId);
        row.put("log_type", logType);
        row.put("log_time", DateTimes.formatApi(logTime));
        row.put("level", level);
        row.put("account", account);
        row.put("account_plain", accountPlain);
        row.put("src_ip", firstNonBlank(parsed.get("src_ip"), sourceAddr));
        row.put("dst_ip", dst);
        row.put("mobile", mobile);
        row.put("mobile_plain", mobilePlain);
        row.put("action", action);
        row.put("result", result);
        row.put("content", content);
        row.put("content_plain", contentPlain);
        row.put("ci_id", ciId);
        row.put("host_name", hostName);
        row.put("biz_id", bizId);
        evaluateMonitor(row, user);
        return Map.of("kind", "accepted", "log_id", logId);
    }

    private void evaluateMonitor(Map<String, Object> row, UserPrincipal user) {
        List<Map<String, Object>> rules = jdbc.query(
                """
                SELECT * FROM ops.log_monitor_rule
                WHERE deleted = false AND status = 'ENABLED' AND log_type = ?
                """,
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("mon_no", rs.getString("mon_no"));
                    m.put("mon_name", rs.getString("mon_name"));
                    m.put("condition", json.map(rs.getObject("condition")));
                    m.put("trigger_mode", rs.getString("trigger_mode"));
                    m.put("operator", rs.getString("operator"));
                    m.put("threshold", rs.getBigDecimal("threshold"));
                    m.put("group_by", json.stringList(rs.getObject("group_by")));
                    m.put("level", rs.getString("level"));
                    return m;
                },
                row.get("log_type"));
        for (Map<String, Object> r : rules) {
            Map<String, Object> c = castMap(r.get("condition"));
            boolean hit;
            if ("KEYWORD".equals(str(r.get("trigger_mode")))) {
                String kw = str(firstNonBlank(c.get("keyword"), c.get("value")));
                hit = !kw.isBlank()
                        && (str(row.get("content")).contains(kw) || str(row.get("action")).contains(kw));
            } else {
                String field = str(firstNonBlank(c.get("field"), "result"));
                hit = c.get("value") == null || str(row.get(field)).equals(str(c.get("value")));
            }
            if (!hit) {
                continue;
            }
            @SuppressWarnings("unchecked")
            List<String> groupBy = r.get("group_by") instanceof List<?> l ? (List<String>) l : List.of();
            String groupKey = String.join(
                    "|",
                    groupBy.stream()
                            .map(g -> str(firstNonBlank(row.get(g + "_plain"), row.get(g))))
                            .toList());
            if ("METRIC".equals(str(r.get("trigger_mode")))) {
                String field = str(firstNonBlank(c.get("field"), "result"));
                String value = str(c.get("value"));
                StringBuilder sql = new StringBuilder(
                        "SELECT COUNT(*) FROM ops.log_event WHERE deleted = false AND log_type = ?");
                List<Object> args = new ArrayList<>();
                args.add(row.get("log_type"));
                for (String g : groupBy) {
                    sql.append(" AND account_plain = ?");
                    args.add(str(firstNonBlank(row.get(g + "_plain"), row.get(g))));
                }
                if (!value.isBlank()) {
                    sql.append(" AND ").append(columnFor(field)).append(" = ?");
                    args.add(value);
                }
                Integer n = jdbc.queryForObject(sql.toString(), Integer.class, args.toArray());
                double th = r.get("threshold") == null ? 1 : ((Number) r.get("threshold")).doubleValue();
                String op = str(r.get("operator"));
                boolean ok = switch (op) {
                    case ">" -> n != null && n > th;
                    case "<" -> n != null && n < th;
                    case "<=" -> n != null && n <= th;
                    case "=" -> n != null && n == th;
                    default -> n != null && n >= th;
                };
                if (!ok) {
                    continue;
                }
            }
            List<Map<String, Object>> existing = jdbc.query(
                    """
                    SELECT alert_id, log_ids, repeat_count FROM ops.log_alert
                    WHERE deleted = false AND rule_id = ? AND group_key = ? AND recover_status = 'FIRING'
                    LIMIT 1
                    """,
                    (rs, i) -> Map.of(
                            "alert_id",
                            rs.getString("alert_id"),
                            "log_ids",
                            json.stringList(rs.getObject("log_ids")),
                            "repeat_count",
                            rs.getInt("repeat_count")),
                    r.get("mon_no"),
                    groupKey);
            OffsetDateTime now = DateTimes.now();
            if (!existing.isEmpty()) {
                Map<String, Object> e = existing.getFirst();
                List<String> ids = new ArrayList<>(json.stringList(e.get("log_ids")));
                if (!ids.contains(str(row.get("log_id")))) {
                    ids.add(str(row.get("log_id")));
                }
                jdbc.update(
                        """
                        UPDATE ops.log_alert SET repeat_count = repeat_count + 1, last_seen_at = ?, log_ids = ?::jsonb,
                          updated_at = ?, row_version = row_version + 1
                        WHERE alert_id = ?
                        """,
                        parseTime(row.get("log_time")),
                        json.jsonb(ids),
                        now,
                        e.get("alert_id"));
                continue;
            }
            jdbc.update(
                    "UPDATE ops.log_monitor_rule SET hits_24h = hits_24h + 1, updated_at = ? WHERE mon_no = ?",
                    now,
                    r.get("mon_no"));
            String alertId = seq.nextId("LA", "log_alert", 6);
            String title = str(r.get("mon_name"))
                    + (groupKey.isBlank() ? "" : "（" + LogMaskSupport.maskAccount(groupKey) + "）");
            jdbc.update(
                    """
                    INSERT INTO ops.log_alert (
                      alert_id, source, rule_id, rule_name, object_key, group_key, ci_id, host_name, biz_id, title, level,
                      owner_name, recover_status, handle_status, repeat_count, occurred_at, last_seen_at, log_ids,
                      created_by, updated_by, reset_epoch, updated_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'FIRING', 'OPEN', 1, ?, ?, ?::jsonb, ?, ?, ?, ?)
                    """,
                    alertId,
                    "LOG",
                    r.get("mon_no"),
                    r.get("mon_name"),
                    row.get("ci_id"),
                    groupKey,
                    row.get("ci_id"),
                    row.get("host_name"),
                    row.get("biz_id"),
                    title,
                    r.get("level"),
                    hosts.ownerName(str(row.get("ci_id"))),
                    parseTime(row.get("log_time")),
                    parseTime(row.get("log_time")),
                    json.jsonb(List.of(str(row.get("log_id")))),
                    user.userId(),
                    user.userId(),
                    user.resetEpoch(),
                    now);
        }
    }

    private String columnFor(String field) {
        return switch (field) {
            case "account" -> "account_plain";
            case "mobile" -> "mobile_plain";
            case "content" -> "content";
            case "action" -> "action";
            case "result" -> "result";
            case "level" -> "level";
            default -> "result";
        };
    }

    private void pushFailure(
            String logType,
            String sourceAddr,
            String cleanRuleId,
            List<Map<String, Object>> attempts,
            String rawText,
            UserPrincipal user) {
        String id = seq.nextId("PF", "log_failure", 6);
        jdbc.update(
                """
                INSERT INTO ops.log_parse_failure (
                  failure_id, log_type, source_addr, clean_rule_id, attempts_json, reason, masked_content, status,
                  created_by, updated_by, reset_epoch, updated_at)
                VALUES (?,?,?,?,?::jsonb,'PARSE_FAILED',?,'PENDING',?,?,?,?)
                """,
                id,
                logType,
                sourceAddr,
                cleanRuleId,
                json.jsonb(attempts),
                LogMaskSupport.scrubSecrets(rawText),
                user.userId(),
                user.userId(),
                user.resetEpoch(),
                DateTimes.now());
    }

    private void insertQuarantine(String sourceAddr, String logType) {
        String id = seq.nextId("QT", "log_quarantine", 6);
        String sha = sha256(id + System.nanoTime());
        jdbc.update(
                """
                INSERT INTO ops.log_quarantine (
                  quarantine_id, received_at, source_addr, log_type, size_bytes, sha256, reason, reset_epoch)
                VALUES (?,?,?,?,64,?,'DECODE_FAILED',1)
                """,
                id,
                DateTimes.now(),
                sourceAddr,
                logType,
                sha);
    }

    private List<Map<String, Object>> enabledCleanRules(String logType) {
        return jdbc.query(
                """
                SELECT * FROM ops.log_clean_rule
                WHERE deleted = false AND status = 'ENABLED' AND log_type = ?
                ORDER BY order_no ASC, clean_rule_id ASC
                """,
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("clean_rule_id", rs.getString("clean_rule_id"));
                    m.put("parser", rs.getString("parser"));
                    m.put("delimiter", rs.getString("delimiter"));
                    m.put("columns", json.stringList(rs.getObject("columns")));
                    m.put("pattern", rs.getString("pattern"));
                    m.put("field_map", json.mapList(rs.getObject("field_map")));
                    m.put("sample", rs.getString("sample"));
                    m.put("order_no", rs.getInt("order_no"));
                    return m;
                },
                logType);
    }

    private List<Map<String, Object>> activeMaskRules(String timing, String logType) {
        return jdbc.query(
                """
                SELECT * FROM ops.log_mask_rule
                WHERE deleted = false AND status = 'ACTIVE' AND timing = ?
                ORDER BY priority ASC
                """,
                (rs, i) -> {
                    List<String> types = json.stringList(rs.getObject("log_type"));
                    if (!types.contains(logType)) {
                        return null;
                    }
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("mask_no", rs.getString("mask_no"));
                    m.put("mask_mode", rs.getString("mask_mode"));
                    m.put("mask_field", rs.getString("mask_field"));
                    m.put("algorithm", rs.getString("algorithm"));
                    m.put("algo_params", json.map(rs.getObject("algo_params")));
                    m.put("priority", rs.getInt("priority"));
                    return m;
                },
                timing)
                .stream()
                .filter(x -> x != null)
                .toList();
    }

    static OffsetDateTime parseTime(Object v) {
        if (v == null) {
            return DateTimes.now();
        }
        if (v instanceof OffsetDateTime odt) {
            return odt;
        }
        String s = String.valueOf(v);
        try {
            return OffsetDateTime.parse(s);
        } catch (DateTimeParseException ex) {
            return DateTimes.now();
        }
    }

    static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    static Object firstNonBlank(Object a, Object b) {
        String sa = str(a);
        return sa.isBlank() ? b : a;
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> castMap(Object v) {
        return v instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
    }

    private static String sha256(String s) {
        try {
            return HexFormat.of()
                    .formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
