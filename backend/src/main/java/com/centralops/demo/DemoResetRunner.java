package com.centralops.demo;

import com.centralops.p5.P5Sidecar;
import com.centralops.sys.DemoDataSeeder;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * FN-041：按设计文档 3.1 固定七步执行演示复位骨架。
 * 任一步失败保持 paused=true、reset_status=FAILED；成功后解除暂停。
 */
@Component
public class DemoResetRunner {
    private static final Logger LOG = LoggerFactory.getLogger(DemoResetRunner.class);
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);

    /** 按外键依赖顺序：子表在前。 */
    private static final List<String> P2_TABLES = List.of(
            "ops.alert_action",
            "ops.alert_ticket_rel",
            "ops.alert_analysis",
            "ops.alert_shield_hit",
            "ops.alert_raw",
            "ops.alert_event",
            "ops.ticket",
            "ops.alert_shield_rule",
            "ops.alert_enrich_rule",
            "ops.net_ingest_req",
            "ops.ingest_credential",
            "ops.mon_policy_counter",
            "ops.mon_policy_source",
            "ops.mon_policy_release",
            "ops.mon_policy_rule",
            "ops.mon_policy",
            "ops.mon_dispatch_ack",
            "ops.metric_point",
            "ops.mon_task_target",
            "ops.mon_task",
            "ops.mon_plugin_metric",
            "ops.mon_plugin_release",
            "ops.mon_plugin",
            "ops.mon_metric",
            "ops.mon_object_model");

    private static final List<String> P3_TABLES = List.of(
            "ops.survey_followup",
            "ops.survey_answer",
            "ops.survey_trigger",
            "ops.survey_respondent",
            "ops.survey",
            "ops.mail_inbox_log",
            "ops.mail_channel",
            "ops.svc_catalog",
            "ops.sla_policy",
            "ops.flow_def");

    /** 按外键依赖顺序：子表在前。 */
    private static final List<String> P4_TABLES = List.of(
            "ops.agent_run",
            "ops.agent_plugin_version",
            "ops.agent_plugin",
            "ops.kb_chunk",
            "ops.kb_doc",
            "ops.kb_base",
            "ops.llm_rate_policy",
            "ops.llm_grant",
            "ops.llm_model",
            "ops.log_cluster_run",
            "ops.log_cluster_rule",
            "ops.log_dashboard",
            "ops.log_alert",
            "ops.log_monitor_rule",
            "ops.log_event",
            "ops.log_store_failure",
            "ops.log_storage_job",
            "ops.log_archive_rule",
            "ops.log_tier_rule",
            "ops.log_route",
            "ops.log_cluster",
            "ops.log_plain_access",
            "ops.log_mask_ruleset",
            "ops.log_mask_rule",
            "ops.log_quarantine",
            "ops.log_parse_failure",
            "ops.log_clean_rule");

    /** 按外键依赖顺序：子表在前。 */
    private static final List<String> P5_TABLES = List.of(
            "ops.gw_debug_cred",
            "ops.gw_rate_bucket",
            "ops.gw_stat_minute",
            "ops.gw_access_log",
            "ops.gw_grant",
            "ops.gw_perm_request_item",
            "ops.gw_perm_request",
            "ops.gw_api",
            "ops.gw_component",
            "ops.stat_snapshot",
            "ops.rpt_dataset_field",
            "ops.rpt_dataset",
            "ops.rpt_folder",
            "ops.rpt_datasource",
            "ops.vis_cockpit_access",
            "ops.vis_cockpit_grant",
            "ops.vis_cockpit_item",
            "ops.vis_cockpit",
            "ops.vis_screen",
            "ops.vis_source_ref",
            "ops.vis_asset_ref",
            "ops.vis_template",
            "ops.vis_asset",
            "ops.vis_asset_blob",
            "ops.rpt_file_table",
            "ops.vis_datasource");

    private final JdbcTemplate jdbc;
    private final DemoDataSeeder seeder;
    private final P5Sidecar p5Sidecar;

    public DemoResetRunner(JdbcTemplate jdbc, DemoDataSeeder seeder, P5Sidecar p5Sidecar) {
        this.jdbc = jdbc;
        this.seeder = seeder;
        this.p5Sidecar = p5Sidecar;
    }

    public void run(String resetJobId, int resetEpoch) {
        try {
            step(resetJobId, 1, () -> stepPause());
            step(resetJobId, 2, () -> stepClearQueues());
            step(resetJobId, 3, () -> stepRestoreData(resetEpoch));
            step(resetJobId, 4, () -> stepShiftTime());
            step(resetJobId, 5, () -> stepRebuildStats());
            step(resetJobId, 6, () -> stepResumeTasks(resetEpoch));
            step(resetJobId, 7, () -> stepBaselineCheck(resetEpoch));
            finishSuccess(resetJobId);
            LOG.info("Demo reset {} completed at epoch {}", resetJobId, resetEpoch);
        } catch (Exception ex) {
            LOG.error("Demo reset {} failed", resetJobId, ex);
            finishFailed(resetJobId, ex.getMessage());
        }
    }

    private void step(String resetJobId, int stepNo, Runnable action) {
        markStep(resetJobId, stepNo, "RUNNING");
        action.run();
    }

    /** 1 暂停后台任务：置 paused，骨架无真实后台进程可停。 */
    private void stepPause() {
        jdbc.update(
                """
                UPDATE demo_ctl.demo_control
                SET paused = true, updated_at = ?, row_version = row_version + 1
                WHERE ctrl_id = 'DEFAULT' AND deleted = false
                """,
                OffsetDateTime.now(TZ));
    }

    /** 2 清理队列与计数：吊销会话、清空待消费事件占位。 */
    private void stepClearQueues() {
        jdbc.update("DELETE FROM ops.sys_session");
        jdbc.update(
                """
                UPDATE ops.sys_event_consume
                SET status = 'SKIPPED', updated_at = ?, row_version = row_version + 1
                WHERE status IN ('PENDING', 'RETRYING') AND deleted = false
                """,
                OffsetDateTime.now(TZ));
        jdbc.update("DELETE FROM ops.sys_idempotency");
    }

    /**
     * 3 恢复数据骨架：不回写轮次计数器；将现有演示业务行标记为本轮 reset_epoch。
     * 审计历史保留。完整基线快照恢复留待后续批次。
     */
    private void stepRestoreData(int resetEpoch) {
        // 演示用户组清空，与 mock 复位后 groups=[] 对齐。
        OffsetDateTime now = OffsetDateTime.now(TZ);
        jdbc.update(
                """
                UPDATE ops.sys_group
                SET deleted = true, deleted_at = ?, updated_at = ?, row_version = row_version + 1
                WHERE deleted = false
                """,
                now,
                now);
        jdbc.update("DELETE FROM ops.sys_group_member");

        List<String> tables = List.of(
                "ops.sys_role",
                "ops.sys_user",
                "ops.sys_user_role",
                "ops.sys_space",
                "ops.sys_space_member",
                "ops.cmdb_company",
                "ops.cmdb_func_group",
                "ops.cmdb_org",
                "ops.cmdb_project",
                "ops.cmdb_device_model",
                "ops.cmdb_person",
                "ops.cmdb_biz",
                "ops.cmdb_cluster",
                "ops.cmdb_module",
                "ops.cmdb_ci",
                "ops.cmdb_host",
                "ops.cmdb_netdev",
                "ops.cmdb_service",
                "ops.cmdb_maintainer",
                "ops.cmdb_card",
                "ops.cmdb_service_level");
        for (String table : tables) {
            jdbc.update("UPDATE " + table + " SET reset_epoch = ? WHERE deleted = false", resetEpoch);
        }

        for (String table : P5_TABLES) {
            jdbc.update("DELETE FROM " + table);
        }
        for (String table : P4_TABLES) {
            jdbc.update("DELETE FROM " + table);
        }
        for (String table : P3_TABLES) {
            jdbc.update("DELETE FROM " + table);
        }
        for (String table : P2_TABLES) {
            jdbc.update("DELETE FROM " + table);
        }
        // P4/P5 应用与凭证随复位重建；保留 V1 网关底座表结构。
        jdbc.update("DELETE FROM ops.user_token WHERE app_id LIKE 'APP%' OR app_id LIKE 'GWAPP%'");
        jdbc.update("DELETE FROM ops.app_credential WHERE app_id LIKE 'APP%' OR app_id LIKE 'GWAPP%'");
        jdbc.update("DELETE FROM ops.gw_app_member WHERE app_id LIKE 'APP%' OR app_id LIKE 'GWAPP%'");
        jdbc.update("DELETE FROM ops.gw_app WHERE app_id LIKE 'APP%' OR app_id LIKE 'GWAPP%'");
        jdbc.update("""
                DELETE FROM ops.sys_sequence
                WHERE seq_key IN (
                    'mon_plugin','mon_task','mon_policy','alert','alert_shield','alert_enrich','ticket',
                    'flow','sla','catalog','channel','survey','respondent','trigger','followup',
                    'log_clean','log_mask','log_failure','log_quarantine','log_mon','log_alert','log_dash',
                    'log_cluster_rule','log_cluster_run','log_access','log_event','log_store_fail','log_storage_job','log_cluster',
                    'llm_grant','llm_rate','gw_app','app_cred','kb','kb_doc','kb_chunk','agent_run',
                    'vis_source','rpt_source','vis_asset','vis_template','vis_screen','vis_cockpit','vis_grant',
                    'rpt_folder','rpt_dataset','file_table','gw_request','gw_grant','test_conn'
                )
                """);
        jdbc.update("DELETE FROM ops.offboard_handover");
        jdbc.update("DELETE FROM ops.offboard_item");
        jdbc.update("DELETE FROM ops.offboard_record");
        seeder.ensureIdentitySeed(resetEpoch);
        seeder.ensureP2Seed(resetEpoch);
        seeder.ensureP3Seed(resetEpoch);
        seeder.ensureP4Seed(resetEpoch);
        seeder.ensureP5Seed(resetEpoch);
        p5Sidecar.reset(resetEpoch);
    }

    /** 4 平移时间：将本轮 T0 设为当前时刻（骨架不改写历史时间字段）。 */
    private void stepShiftTime() {
        jdbc.update(
                """
                UPDATE demo_ctl.demo_control
                SET t0 = ?, updated_at = ?, row_version = row_version + 1
                WHERE ctrl_id = 'DEFAULT' AND deleted = false
                """,
                OffsetDateTime.now(TZ),
                OffsetDateTime.now(TZ));
    }

    /** 5 重建统计：骨架无统计物化表，记为通过。 */
    private void stepRebuildStats() {
        // no-op skeleton
    }

    /** 6 恢复任务：骨架仅确认仍处于暂停，待第 7 步通过后解除。 */
    private void stepResumeTasks(int resetEpoch) {
        Integer epoch = jdbc.query(
                "SELECT reset_epoch FROM demo_ctl.demo_control WHERE ctrl_id = 'DEFAULT'",
                rs -> rs.next() ? rs.getInt(1) : null);
        if (epoch == null || epoch != resetEpoch) {
            throw new IllegalStateException("reset_epoch mismatch");
        }
    }

    /**
     * 7 基线校验：故事线人员/主机/账号与核心计数；失败时 diff_json 带明确缺漏项。
     */
    private void stepBaselineCheck(int resetEpoch) {
        Integer epoch = jdbc.query(
                "SELECT reset_epoch FROM demo_ctl.demo_control WHERE ctrl_id = 'DEFAULT'",
                rs -> rs.next() ? rs.getInt(1) : null);
        if (epoch == null || epoch != resetEpoch) {
            throw new IllegalStateException("baseline epoch mismatch");
        }
        java.util.List<String> diffs = new java.util.ArrayList<>();

        Integer p101 = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.cmdb_person
                WHERE person_id = 'P000101' AND presence_status = 'WAIT_ENTRY' AND deleted = false
                  AND NOT EXISTS (
                      SELECT 1 FROM ops.sys_user u WHERE u.person_id = 'P000101' AND u.deleted = false)
                """,
                Integer.class);
        if (p101 == null || p101 < 1) {
            diffs.add("P000101 WAIT_ENTRY without account missing");
        }

        Integer host003 = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.cmdb_host h
                WHERE h.ci_id = 'HOST000003' AND h.deleted = false
                  AND NOT EXISTS (
                      SELECT 1 FROM ops.cmdb_maintainer m
                      WHERE m.ci_id = 'HOST000003' AND m.status = 'ACTIVE' AND m.is_primary AND m.deleted = false)
                """,
                Integer.class);
        if (host003 == null || host003 < 1) {
            diffs.add("HOST000003 without primary maintainer missing");
        }

        for (String userId : java.util.List.of(
                "admin01", "admin02", "audit01", "audit02", "super01", "apply01", "sponsor01", "train01",
                "user01", "user02", "user03", "ops04")) {
            Integer n = jdbc.queryForObject(
                    """
                    SELECT COUNT(*) FROM ops.sys_user
                    WHERE user_id = ? AND status = 'ACTIVE' AND deleted = false
                    """,
                    Integer.class,
                    userId);
            if (n == null || n < 1) {
                diffs.add("storyline account missing: " + userId);
            }
        }

        Integer offline = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.cmdb_host
                WHERE run_status = 'OFFLINE' AND deleted = false
                """,
                Integer.class);
        if (offline == null || offline < 1) {
            diffs.add("offline host baseline missing");
        }

        Integer hosts = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.cmdb_host WHERE deleted = false", Integer.class);
        if (hosts == null || hosts < 12) {
            diffs.add("host count < 12");
        }

        if (!diffs.isEmpty()) {
            throw new IllegalStateException(String.join("; ", diffs));
        }
    }

    private void markStep(String resetJobId, int stepNo, String status) {
        jdbc.update(
                """
                UPDATE demo_ctl.demo_control
                SET reset_step = ?, reset_status = ?, updated_at = ?, row_version = row_version + 1
                WHERE ctrl_id = 'DEFAULT' AND reset_job_id = ? AND deleted = false
                """,
                stepNo,
                status,
                OffsetDateTime.now(TZ),
                resetJobId);
    }

    @Transactional
    protected void finishSuccess(String resetJobId) {
        jdbc.update(
                """
                UPDATE demo_ctl.demo_control
                SET paused = false,
                    reset_step = 7,
                    reset_status = 'SUCCESS',
                    diff_json = '[]'::jsonb,
                    updated_at = ?,
                    row_version = row_version + 1
                WHERE ctrl_id = 'DEFAULT' AND reset_job_id = ? AND deleted = false
                """,
                OffsetDateTime.now(TZ),
                resetJobId);
    }

    @Transactional
    protected void finishFailed(String resetJobId, String message) {
        String diff = "[{\"msg\":" + toJsonString(message == null ? "RESET_FAILED" : message) + "}]";
        jdbc.update(
                """
                UPDATE demo_ctl.demo_control
                SET paused = true,
                    reset_status = 'FAILED',
                    diff_json = ?::jsonb,
                    updated_at = ?,
                    row_version = row_version + 1
                WHERE ctrl_id = 'DEFAULT' AND reset_job_id = ? AND deleted = false
                """,
                diff,
                OffsetDateTime.now(TZ),
                resetJobId);
    }

    private static String toJsonString(String value) {
        return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }
}
