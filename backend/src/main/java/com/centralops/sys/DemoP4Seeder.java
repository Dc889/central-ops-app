package com.centralops.sys;

import com.centralops.common.DateTimes;
import com.centralops.common.JsonSupport;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** P4 日志治理与 AI 演示种子：主键幂等补齐。 */
@Component
public class DemoP4Seeder {
    private static final Logger LOG = LoggerFactory.getLogger(DemoP4Seeder.class);
    private static final String BASTION_SAMPLE =
            "{\"log_time\":\"2026-12-29T10:00:00+08:00\",\"level\":\"ERROR\",\"account\":\"rank01\","
                    + "\"src_ip\":\"10.99.0.33\",\"dst_ip\":\"10.10.1.1\",\"action\":\"login\",\"result\":\"failed\",\"content\":\"login failed\"}";

    private final JdbcTemplate jdbc;
    private final JsonSupport json;

    public DemoP4Seeder(JdbcTemplate jdbc, JsonSupport json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Transactional
    public void ensureP4Seed(int epoch) {
        LOG.info("Ensuring P4 demo seed data");
        seedCleanRules(epoch);
        seedMaskRules(epoch);
        seedFailures(epoch);
        seedStorage(epoch);
        seedMonitor(epoch);
        seedDashboard(epoch);
        seedClusterRule(epoch);
        seedModels(epoch);
        seedAppAndGrant(epoch);
        seedKb(epoch);
        seedAgent(epoch);
        seedLogsAndAlert(epoch);
        seedSequences(epoch);
        LOG.info("P4 demo seed data ready");
    }

    private void seedCleanRules(int epoch) {
        List<Map<String, Object>> fieldMap = List.of(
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
                Map.of("source", "src_ip", "target", "src_ip"),
                Map.of("source", "dst_ip", "target", "dst_ip"),
                Map.of("source", "action", "target", "action"),
                Map.of("source", "result", "target", "result"),
                Map.of("source", "content", "target", "content"),
                Map.of("source", "command", "target", "extra_fields.command"),
                Map.of("source", "alias", "target", "extra_fields.alias"),
                Map.of("source", "sample_set", "target", "extra_fields.sample_set"));
        jdbc.update(
                """
                INSERT INTO ops.log_clean_rule (
                  clean_rule_id, status, order_no, cmdb_enrich, sample_ok, rule_name, log_type, parser, sample,
                  field_map, time_format, transforms, builtin, hour_count, success_rate, reset_epoch, updated_at)
                VALUES (?, 'ENABLED', 1, true, true, '堡垒机 JSON 清洗规则', 'BASTION', 'JSON', ?,
                  ?::jsonb, 'UTC+08:00', ?::jsonb, true, 6, 1, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                "CR000001",
                BASTION_SAMPLE,
                json.jsonb(fieldMap),
                json.jsonb(List.of(Map.of("field", "level", "op", "uppercase"))),
                epoch,
                seedTime(8, 0));
    }

    private void seedMaskRules(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.log_mask_rule (
                  mask_no, mask_name, log_type, mask_mode, mask_field, algorithm, algo_params, timing,
                  roles, groups, biz_ids, status, priority, mask_version, reset_epoch, updated_at)
                VALUES ('MS000001', '应用访问日志手机号入库脱敏', ?::jsonb, 'FIELD', 'mobile', 'MASK',
                  ?::jsonb, 'INGEST', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'ACTIVE', 10, 1, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("APP_ACCESS")),
                json.jsonb(Map.of("keep_prefix", 3, "keep_suffix", 4)),
                epoch,
                seedTime(8, 5));
        jdbc.update(
                """
                INSERT INTO ops.log_mask_rule (
                  mask_no, mask_name, log_type, mask_mode, mask_field, algorithm, algo_params, timing,
                  roles, groups, biz_ids, status, priority, mask_version, reset_epoch, updated_at)
                VALUES ('MS000002', '账号查询脱敏', ?::jsonb, 'FIELD', 'account', 'MASK',
                  ?::jsonb, 'QUERY', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'ACTIVE', 20, 1, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("APP_ACCESS", "BASTION")),
                json.jsonb(Map.of("keep_prefix", 2, "keep_suffix", 2)),
                epoch,
                seedTime(8, 6));
        jdbc.update(
                """
                INSERT INTO ops.log_mask_ruleset (mask_set_ver, rules_json, reset_epoch)
                VALUES (1, '[]'::jsonb, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch);
    }

    private void seedFailures(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.log_parse_failure (
                  failure_id, log_type, source_addr, attempts_json, reason, masked_content, status, reset_epoch, updated_at)
                VALUES ('PF000001', 'APP_ACCESS', '10.99.0.41', ?::jsonb, 'PARSE_FAILED',
                  'log_time=2026-12-29 09:12:03 account=appuser mobile=138****5678 password=****** action=login',
                  'PENDING', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of(Map.of("parser", "JSON", "result", "PARSE_FAILED"))),
                epoch,
                seedTime(9, 12));
        jdbc.update(
                """
                INSERT INTO ops.log_quarantine (
                  quarantine_id, received_at, source_addr, log_type, size_bytes, sha256, reason, reset_epoch)
                VALUES ('QT000001', ?, '10.99.0.52', 'DEVICE', 218, ?, 'DECODE_FAILED', ?)
                ON CONFLICT DO NOTHING
                """,
                seedTime(9, 20),
                sha256("quarantine-demo"),
                epoch);
    }

    private void seedStorage(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.log_cluster (
                  cluster_id, cluster_name, endpoint, endpoints, is_default, status, scope, conn_status, reset_epoch, updated_at)
                VALUES ('LC000001', '日志检索集群', 'http://log-store-01:9200', ?::jsonb, true, 'NORMAL', 'PUBLIC', 'NORMAL', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("http://log-store-01:9200")),
                epoch,
                seedTime(8, 10));
        jdbc.update(
                """
                INSERT INTO ops.log_cluster (
                  cluster_id, cluster_name, endpoint, endpoints, is_default, status, scope, conn_status, reset_epoch, updated_at)
                VALUES ('LC000002', '归档备用集群', 'http://log-store-02:9200', ?::jsonb, false, 'NORMAL', 'PRIVATE', 'NORMAL', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("http://log-store-02:9200")),
                epoch,
                seedTime(8, 11));
        jdbc.update(
                """
                INSERT INTO ops.log_route (route_id, route_name, log_type, cluster_id, status, reset_epoch, updated_at)
                VALUES ('LR000001', '默认存储路由', 'BASTION', 'LC000001', 'ENABLED', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(8, 12));
        jdbc.update(
                """
                INSERT INTO ops.log_tier_rule (
                  tier_no, rule_name, hot_days, warm_days, cold_days, status, reset_epoch, updated_at)
                VALUES ('TR000001', '冷热分层规则', 7, 30, 60, 'ENABLED', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(8, 13));
        jdbc.update(
                """
                INSERT INTO ops.log_archive_rule (
                  archive_no, rule_name, archive_after_days, archive_days, schedule, archive_cycle, retain_days, retention_days, status, reset_epoch, updated_at)
                VALUES ('AR000001', '日志归档规则', 30, 30, 'MONTHLY', 'MONTHLY', 180, 180, 'ENABLED', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(8, 14));
        jdbc.update(
                """
                INSERT INTO ops.log_store_failure (
                  store_fail_id, log_id, log_type, cluster_id, reason, status, retry_count, reset_epoch, updated_at)
                VALUES ('SF000001', 'LG-SF-0001', 'NGINX', 'LC000001', 'STORE_DENIED', 'PENDING', 0, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(9, 30));
        jdbc.update(
                """
                INSERT INTO ops.log_storage_job (
                  job_id, cluster_id, job_kind, job_type, processed, duration_ms, result, status, reset_epoch, created_at, updated_at)
                VALUES ('SJ000001', 'LC000001', 'TIER', 'TIER', 6, 120, 'SUCCESS', 'SUCCESS', ?, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(9, 40),
                seedTime(9, 40));
    }

    private void seedMonitor(int epoch) {
        Map<String, Object> cond = new LinkedHashMap<>();
        cond.put("field", "result");
        cond.put("op", "eq");
        cond.put("value", "failed");
        jdbc.update(
                """
                INSERT INTO ops.log_monitor_rule (
                  mon_no, mon_name, log_type, condition, trigger_mode, aggregate, operator, threshold, window_sec,
                  group_by, level, status, silence_min, hits_24h, reset_epoch, updated_at)
                VALUES ('LM000001', '堡垒机登录失败次数告警', 'BASTION', ?::jsonb, 'METRIC', 'COUNT', '>=', 5, 300,
                  ?::jsonb, 'MAJOR', 'ENABLED', 10, 1, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(cond),
                json.jsonb(List.of("account")),
                epoch,
                seedTime(8, 20));
    }

    private void seedDashboard(int epoch) {
        List<Map<String, Object>> panels = List.of(
                Map.of("panel_id", "P1", "title", "日志量趋势", "chart", "TREND"),
                Map.of("panel_id", "P2", "title", "级别分布", "chart", "LEVEL"),
                Map.of("panel_id", "P3", "title", "失败登录排行", "chart", "RANK"));
        jdbc.update(
                """
                INSERT INTO ops.log_dashboard (
                  dashboard_id, dashboard_name, owner_user_id, shared, panels, reset_epoch, updated_at)
                VALUES ('LD000001', '堡垒机登录分析', 'ops01', true, ?::jsonb, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(panels),
                epoch,
                seedTime(8, 30));
    }

    private void seedClusterRule(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.log_cluster_rule (
                  cluster_rule_id, rule_name, log_type, algorithm, similarity, min_samples, status, reset_epoch, updated_at)
                VALUES ('CL000001', '堡垒机日志模板聚类', 'BASTION', 'DRAIN', 0.8, 1, 'ENABLED', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(8, 40));
        Map<String, Object> summary = Map.of("group_count", 5, "total", 200, "scattered", 0, "noise", 0);
        List<Map<String, Object>> groups = List.of(
                Map.of("group_id", "CRUN000001-G1", "template", "session opened for user <*>", "count", 110, "ratio", 55.0, "sample", "session opened for user user1"),
                Map.of("group_id", "CRUN000001-G2", "template", "command executed <*>", "count", 40, "ratio", 20.0, "sample", "command executed user2"),
                Map.of("group_id", "CRUN000001-G3", "template", "file transferred <*>", "count", 20, "ratio", 10.0, "sample", "file transferred user3"),
                Map.of("group_id", "CRUN000001-G4", "template", "login failed for user <*>", "count", 18, "ratio", 9.0, "sample", "login failed for user rank01", "label", "疑似异常"),
                Map.of("group_id", "CRUN000001-G5", "template", "session closed for user <*>", "count", 12, "ratio", 6.0, "sample", "session closed for user user5"));
        jdbc.update(
                """
                INSERT INTO ops.log_cluster_run (
                  cluster_run_id, cluster_rule_id, user_id, params_json, summary, groups_json, saved, status, reset_epoch, updated_at)
                VALUES ('CRUN000001', 'CL000001', 'sec01', '{}'::jsonb, ?::jsonb, ?::jsonb, true, 'SUCCESS', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(summary),
                json.jsonb(groups),
                epoch,
                seedTime(8, 45));
    }

    private void seedModels(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.llm_model (
                  model_id, model_name, deploy_mode, space_scope, user_scope, model_type, adapter, adapter_params,
                  model_params, max_data_level, meter_mode, meter_ref, api_secret_masked, status, avg_latency_ms, today_calls, reset_epoch, updated_at)
                VALUES ('llm-private-chat', '私有化对话模型', 'PRIVATE', ?::jsonb, ?::jsonb, 'CHAT', 'OPENAI_COMPAT',
                  ?::jsonb, ?::jsonb, 'INTERNAL', 'EXACT', ?::jsonb, '******', 'AVAILABLE', 820, 36, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("SPACE-001")),
                json.jsonb(Map.of("mode", "ALL", "user_ids", List.of(), "group_ids", List.of())),
                json.jsonb(Map.of("base_url", "http://llm-private:8000/v1", "timeout_sec", 60)),
                json.jsonb(Map.of("temperature", 0.7, "max_tokens", 1024)),
                json.jsonb(Map.of("kind", "TOKENIZER")),
                epoch,
                seedTime(8, 50));
        jdbc.update(
                """
                INSERT INTO ops.llm_model (
                  model_id, model_name, deploy_mode, space_scope, user_scope, model_type, adapter, adapter_params,
                  model_params, max_data_level, meter_mode, api_secret_masked, status, avg_latency_ms, today_calls, reset_epoch, updated_at)
                VALUES ('llm-hosted-chat', '托管对话模型', 'HOSTED', ?::jsonb, ?::jsonb, 'CHAT', 'OPENAI_COMPAT',
                  ?::jsonb, ?::jsonb, 'MASKED', 'NONE', '******', 'AVAILABLE', 1240, 12, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("SPACE-001")),
                json.jsonb(Map.of("mode", "ALL", "user_ids", List.of(), "group_ids", List.of())),
                json.jsonb(Map.of("base_url", "https://hosted-llm.example/v1", "timeout_sec", 60)),
                json.jsonb(Map.of("temperature", 0.7, "max_tokens", 1024)),
                epoch,
                seedTime(8, 51));
    }

    private void seedAppAndGrant(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.gw_app (app_id, app_name, space_id, owner_user_id, biz_id, status, reset_epoch, updated_at)
                VALUES ('APP000001', '日志分析助手', 'SPACE-001', 'sec01', 'BIZ-001', 'ACTIVE', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(8, 55));
        for (String[] m : new String[][] {{"sec01", "OWNER"}, {"ops01", "MEMBER"}}) {
            jdbc.update(
                    """
                    INSERT INTO ops.gw_app_member (app_id, user_id, member_role, reset_epoch)
                    VALUES ('APP000001', ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    m[0],
                    m[1],
                    epoch);
        }
        jdbc.update(
                """
                INSERT INTO ops.llm_grant (
                  grant_id, subject_type, app_id, user_ids, auth_mode, match_mode, model_ids, expire_at, status, matched_count, created_by, reset_epoch, updated_at)
                VALUES ('GR000001', 'APP_USER', 'APP000001', ?::jsonb, 'APP_SECRET_TOKEN', 'LIST', ?::jsonb, ?, 'ACTIVE', 1, 'sec01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("sec01", "ops01")),
                json.jsonb(List.of("llm-private-chat")),
                OffsetDateTime.parse("2027-03-29T00:00:00.000+08:00"),
                epoch,
                seedTime(8, 56));
        jdbc.update(
                """
                INSERT INTO ops.llm_rate_policy (
                  policy_id, policy_name, app_id, dimension, limit_value, action, status, reset_epoch, updated_at)
                VALUES ('QP000001', '日志分析助手调用限额', 'APP000001', 'RPS', 10, 'REJECT', 'ENABLED', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(8, 57));
    }

    private void seedKb(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.kb_base (
                  kb_id, kb_name, process_mode, chunk_size, overlap, visibility, data_level, reset_epoch, updated_at)
                VALUES ('KB000001', '高危操作处置知识库', 'HEADING', 500, 50, ?::jsonb, 'INTERNAL', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(Map.of("mode", "SPECIFIED", "group_ids", List.of("研判组"), "space_ids", List.of())),
                epoch,
                seedTime(9, 0));
        int inserted = jdbc.update(
                """
                INSERT INTO ops.kb_doc (doc_id, kb_id, title, status, chunk_count, data_level, reset_epoch, updated_at)
                VALUES ('DOC000001', 'KB000001', '高危命令处置规范', 'READY', 3, 'INTERNAL', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(9, 1));
        if (inserted == 1) {
            String[] paras = {
                "高危命令处置规范",
                "执行删除、格式化、关机等高危命令前，须核对变更单并通知主机责任人。",
                "发现未经审批的高危命令时，立即在告警中心确认并转事件工单。"
            };
            for (int i = 0; i < paras.length; i++) {
                jdbc.update(
                        """
                        INSERT INTO ops.kb_chunk (chunk_id, doc_id, kb_id, seq, content, source, reset_epoch)
                        VALUES (?, 'DOC000001', 'KB000001', ?, ?, '高危命令处置规范', ?)
                        ON CONFLICT DO NOTHING
                        """,
                        String.format("CK%06d", i + 1),
                        i + 1,
                        paras[i],
                        epoch);
            }
        }
    }

    private void seedAgent(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.agent_plugin (plugin_key, plugin_name, reset_epoch, updated_at)
                VALUES ('high-risk-review', '高危命令研判', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch,
                seedTime(9, 10));
        jdbc.update(
                """
                INSERT INTO ops.agent_plugin_version (
                  plugin_key, plugin_version, status, source_files, dev_mode, app_id, model_id, kb_ids, tool_ids, debugged, reset_epoch, updated_at)
                VALUES ('high-risk-review', '1.0.0', 'PUBLISHED', ?, 'TEMPLATE', 'APP000001', 'llm-private-chat',
                  ?::jsonb, ?::jsonb, true, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                "manifest.json\nprompt: 根据日志告警、知识片段和只读工具结果给出研判结论。\nmain.py: def run(ctx):\n    return ctx.conclude()",
                json.jsonb(List.of("KB000001")),
                json.jsonb(List.of("log_query", "alert_query")),
                epoch,
                seedTime(9, 11));
        jdbc.update(
                """
                INSERT INTO ops.agent_run (
                  run_id, plugin_key, plugin_version, app_id, user_id, alert_id, model_id, chunk_ids, trace, conclusion,
                  latency_ms, status, mode, reset_epoch, updated_at)
                VALUES ('RUN000001', 'high-risk-review', '1.0.0', 'APP000001', 'ops01', 'LA000001', 'llm-private-chat',
                  ?::jsonb, ?::jsonb, ?::jsonb, 1380, 'SUCCESS', 'RUN', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.jsonb(List.of("CK000001", "CK000002")),
                json.jsonb(List.of(
                        Map.of("step", "鉴权预检", "status", "SUCCESS"),
                        Map.of("step", "限流预检", "status", "SUCCESS"),
                        Map.of("step", "知识检索", "status", "SUCCESS", "hits", 2),
                        Map.of("step", "只读工具", "status", "SUCCESS", "tools", List.of("log_query", "alert_query")),
                        Map.of("step", "外发校验与模型输出", "status", "SUCCESS"),
                        Map.of("step", "研判结论", "status", "SUCCESS"))),
                json.jsonb(Map.of(
                        "risk", "高",
                        "summary", "命中高危命令处置规范，建议核对变更单并通知主机责任人。",
                        "advice", "确认告警后转事件工单。")),
                epoch,
                seedTime(9, 12));
    }

    private void seedLogsAndAlert(int epoch) {
        for (int i = 0; i < 5; i++) {
            String logId = String.format("LG%06d", i + 1);
            OffsetDateTime t = seedTime(10, i);
            jdbc.update(
                    """
                    INSERT INTO ops.log_event (
                      log_id, log_type, log_time, level, account, account_plain, src_ip, dst_ip, mobile, mobile_plain,
                      action, result, content, content_plain, extra_fields, ci_id, host_name, biz_id, clean_rule_id,
                      parse_status, reset_epoch, updated_at)
                    VALUES (?, 'BASTION', ?, 'ERROR', 'ra**01', 'rank01', '10.99.0.33', '10.10.1.1', '', '',
                      'login', 'failed', 'login failed', 'login failed', '{}'::jsonb, 'HOST000001', 'gpu-a01', 'BIZ-001',
                      'CR000001', 'PARSED', ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    logId,
                    t,
                    epoch,
                    t);
        }
        jdbc.update(
                """
                INSERT INTO ops.log_event (
                  log_id, log_type, log_time, level, account, account_plain, src_ip, dst_ip, mobile, mobile_plain,
                  action, result, content, content_plain, extra_fields, ci_id, host_name, biz_id, clean_rule_id,
                  parse_status, reset_epoch, updated_at)
                VALUES ('LG000006', 'APP_ACCESS', ?, 'INFO', 'ap**er', 'appuser', '10.99.0.41', '10.10.1.2',
                  '138****5678', '13812345678', 'query', 'success', 'query ok mobile 138****5678',
                  'query ok mobile 13812345678', '{}'::jsonb, 'HOST000002', 'gpu-a02', 'BIZ-001', NULL, 'PARSED', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                seedTime(10, 10),
                epoch,
                seedTime(10, 10));
        jdbc.update(
                """
                INSERT INTO ops.log_alert (
                  alert_id, source, rule_id, rule_name, object_key, group_key, ci_id, host_name, biz_id, title, level,
                  owner_name, recover_status, handle_status, repeat_count, occurred_at, last_seen_at, log_ids, reset_epoch, updated_at)
                VALUES ('LA000001', 'LOG', 'LM000001', '堡垒机登录失败次数告警', 'HOST000001', 'rank01', 'HOST000001',
                  'gpu-a01', 'BIZ-001', '堡垒机登录失败次数告警（ra**01）', 'MAJOR', '李明', 'FIRING', 'OPEN', 1,
                  ?, ?, ?::jsonb, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                seedTime(10, 0),
                seedTime(10, 4),
                json.jsonb(List.of("LG000001", "LG000002", "LG000003", "LG000004", "LG000005")),
                epoch,
                seedTime(10, 4));
    }

    private void seedSequences(int epoch) {
        Object[][] seqs = {
            {"log_clean", 2L},
            {"log_mask", 3L},
            {"log_failure", 2L},
            {"log_quarantine", 2L},
            {"log_mon", 2L},
            {"log_alert", 2L},
            {"log_dash", 2L},
            {"log_cluster_rule", 2L},
            {"log_cluster_run", 2L},
            {"log_access", 1L},
            {"log_event", 7L},
            {"log_store_fail", 2L},
            {"log_storage_job", 2L},
            {"log_cluster", 3L},
            {"llm_grant", 2L},
            {"llm_rate", 2L},
            {"gw_app", 2L},
            {"app_cred", 1L},
            {"kb", 2L},
            {"kb_doc", 2L},
            {"kb_chunk", 4L},
            {"agent_run", 2L}
        };
        for (Object[] s : seqs) {
            jdbc.update(
                    """
                    INSERT INTO ops.sys_sequence (seq_key, next_val, reset_epoch)
                    VALUES (?, ?, ?)
                    ON CONFLICT (seq_key) DO UPDATE SET next_val = GREATEST(ops.sys_sequence.next_val, EXCLUDED.next_val)
                    """,
                    s[0],
                    s[1],
                    epoch);
        }
    }

    private static OffsetDateTime seedTime(int hour, int minute) {
        return OffsetDateTime.of(2026, 12, 29, hour, minute, 0, 0, DateTimes.TZ);
    }

    private static String sha256(String s) {
        try {
            byte[] dig = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(dig);
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
