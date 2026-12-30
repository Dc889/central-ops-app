package com.centralops.sys;

import com.centralops.alert.AlertPipeline;
import com.centralops.common.DateTimes;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 演示数据按主键幂等补齐：已有行保留，缺失行插入，不覆盖业务改动。
 */
@Component
public class DemoDataSeeder implements ApplicationRunner {
    private static final Logger LOG = LoggerFactory.getLogger(DemoDataSeeder.class);
    private static final int EPOCH = 1;
    private static final String DEMO_COLLECTOR_TOKEN = "collector-demo-token";
    private static final ObjectMapper JSON = new ObjectMapper();

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final String demoPassword;
    private final DemoP3Seeder p3Seeder;
    private final DemoP4Seeder p4Seeder;
    private final DemoP5Seeder p5Seeder;

    public DemoDataSeeder(
            JdbcTemplate jdbc,
            PasswordEncoder passwords,
            @Value("${centralops.demo-password}") String demoPassword,
            DemoP3Seeder p3Seeder,
            DemoP4Seeder p4Seeder,
            DemoP5Seeder p5Seeder) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.demoPassword = demoPassword;
        this.p3Seeder = p3Seeder;
        this.p4Seeder = p4Seeder;
        this.p5Seeder = p5Seeder;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        LOG.info("Ensuring P1 demo seed data");
        seedRoles();
        seedOrgBasics();
        seedPeopleAndUsers();
        seedBizTopology();
        seedConfigurationItems();
        seedRelations();
        ensureHost000009Maintainer(EPOCH);
        seedPendingPerson();
        seedStorylineWaitEntry(EPOCH);
        seedSpaces();
        seedDemoControl();
        LOG.info("P1 demo seed data ready");
        ensureP2Seed(EPOCH);
        ensureP3Seed(EPOCH);
        ensureP4Seed(EPOCH);
        ensureP5Seed(EPOCH);
    }

    /**
     * 复位第 3 步联动：按主键补齐故事线账号/人员与 HOST000009 主维护关系，不覆盖已有业务改动。
     */
    @Transactional
    public void ensureIdentitySeed(int epoch) {
        seedPeopleAndUsers(epoch);
        seedPendingPerson();
        seedStorylineWaitEntry(epoch);
        ensureHost000009Maintainer(epoch);
    }

    /** 数据大屏、自助报表与 API 网关演示数据：按主键补齐。 */
    @Transactional
    public void ensureP5Seed(int epoch) {
        LOG.info("Ensuring P5 demo seed data");
        p5Seeder.ensureP5Seed(epoch);
        LOG.info("P5 demo seed data ready");
    }

    /** 服务台与工单演示数据：按主键补齐。 */
    @Transactional
    public void ensureP3Seed(int epoch) {
        LOG.info("Ensuring P3 demo seed data");
        p3Seeder.ensureP3Seed(epoch);
        LOG.info("P3 demo seed data ready");
    }

    /** 日志治理与 AI 运维助手演示数据：按主键补齐。 */
    @Transactional
    public void ensureP4Seed(int epoch) {
        LOG.info("Ensuring P4 demo seed data");
        p4Seeder.ensureP4Seed(epoch);
        LOG.info("P4 demo seed data ready");
    }

    /** 算力监控与告警治理演示数据：按主键补齐，子表只随父行首次插入。 */
    @Transactional
    public void ensureP2Seed(int epoch) {
        seedCards(epoch);
        seedMetrics(epoch);
        seedPlugins(epoch);
        seedTasks(epoch);
        seedPolicies(epoch);
        seedShields(epoch);
        seedEnrichRules(epoch);
        seedAlerts(epoch);
        seedIngestCredential(epoch);
        seedSequences(epoch);
    }

    private void seedCards(int epoch) {
        for (int h = 1; h <= 12; h++) {
            String ciId = String.format("HOST%06d", h);
            for (int slot = 1; slot <= 4; slot++) {
                jdbc.update(
                        """
                        INSERT INTO ops.cmdb_card (card_id, ci_id, slot_no, chip_model, vram_gb, rated_watt, health_status, reset_epoch)
                        SELECT ?, ci_id, ?, '演示算力芯片', 48, 450, 'HEALTHY', ? FROM ops.cmdb_host WHERE ci_id = ?
                        ON CONFLICT DO NOTHING
                        """,
                        ciId + "-" + slot, slot, epoch, ciId);
            }
        }
        jdbc.update("UPDATE ops.cmdb_host SET card_count = 4 WHERE card_count IS NULL");
        jdbc.update("UPDATE ops.cmdb_host SET room = '一号机房' WHERE room IS NULL");
        jdbc.update("INSERT INTO ops.cmdb_service_level (svc_level, reset_epoch) VALUES ('一级', ?) ON CONFLICT DO NOTHING", epoch);
        jdbc.update("UPDATE ops.cmdb_biz SET svc_level = '一级' WHERE svc_level IS NULL AND biz_level = 'L1'");
    }

    private void seedMetrics(int epoch) {
        for (String[] model : new String[][] {{"HOST", "算力服务器"}, {"CARD", "算力卡"}}) {
            jdbc.update(
                    """
                    INSERT INTO ops.mon_object_model (obj_model, model_name, cmdb_model, reset_epoch)
                    VALUES (?, ?, 'HOST', ?) ON CONFLICT DO NOTHING
                    """,
                    model[0], model[1], epoch);
        }
        String[][] metrics = {
                {"uptime", "设备运行时间", "HOST", "HOST", "NUMBER", "秒"},
                {"power_state", "电源状态", "HARDWARE", "HOST", "STATE", null},
                {"cpu_util", "CPU 使用率", "HOST", "HOST", "NUMBER", "%"},
                {"mem_util", "内存使用率", "HOST", "HOST", "NUMBER", "%"},
                {"disk_state", "磁盘状态", "HARDWARE", "HOST", "STATE", null},
                {"fan_state", "风扇状态", "HARDWARE", "HOST", "STATE", null},
                {"device_temp", "设备温度", "HARDWARE", "HOST", "NUMBER", "℃"},
                {"accel_util", "算力卡利用率", "CARD", "CARD", "NUMBER", "%"},
                {"accel_mem", "算力卡显存使用率", "CARD", "CARD", "NUMBER", "%"},
                // 指标名称唯一；“算力卡温度”留给验收时新建的 gpu_temp。
                {"accel_temp", "算力卡核心温度", "CARD", "CARD", "NUMBER", "℃"},
                {"accel_power", "算力卡功耗", "CARD", "CARD", "NUMBER", "W"}
        };
        for (int i = 0; i < metrics.length; i++) {
            String[] m = metrics[i];
            Object range = "STATE".equals(m[4]) ? Map.of("0", "正常", "1", "异常")
                    : "%".equals(m[5]) ? Map.of("min", 0, "max", 100) : null;
            jdbc.update(
                    """
                    INSERT INTO ops.mon_metric (metric_code, obj_model, metric_name, category, value_type, unit, value_range,
                        dimensions, default_threshold, builtin, updated_at, reset_epoch)
                    VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, true, ?, ?) ON CONFLICT DO NOTHING
                    """,
                    m[0], m[3], m[1], m[2], m[4], m[5], toJson(range),
                    toJson("CARD".equals(m[3]) ? List.of("主机", "卡槽位") : List.of("主机")),
                    "accel_temp".equals(m[0]) ? 85 : null, seedTime(8, 10 + i), epoch);
        }
    }

    private void seedPlugins(int epoch) {
        List<String[]> hostMap = List.of(
                new String[] {"cpu_usage", "cpu_util"},
                new String[] {"mem_usage", "mem_util"},
                new String[] {"chassis_temp", "device_temp"});
        record PluginSeed(String id, String name, String type, List<String> models, String version, String status, List<String[]> map) {}
        List<PluginSeed> plugins = List.of(
                new PluginSeed("PLG000001", "推理型 GPU 服务器主机采集插件", "AGENT", List.of("G1"), "1.0.0", "DEPLOYED", hostMap),
                new PluginSeed("PLG000002", "推理型 GPU 服务器算力卡采集插件", "EXPORTER", List.of("G1", "G2"), "1.2.0", "DEPLOYED", List.of(
                        new String[] {"card_temp", "accel_temp"}, new String[] {"card_util", "accel_util"},
                        new String[] {"card_mem", "accel_mem"}, new String[] {"card_power", "accel_power"})),
                new PluginSeed("PLG000003", "训练型 NPU 服务器主机采集插件", "AGENT", List.of("N1", "N2"), "1.0.0", "DEPLOYED", hostMap),
                new PluginSeed("PLG000004", "服务器带外硬件采集插件", "BMC", List.of("G1", "G2", "N1", "N2"), "1.1.0", "DEPLOYED", List.of(
                        new String[] {"psu_state", "power_state"}, new String[] {"fan_state", "fan_state"},
                        new String[] {"disk_state", "disk_state"})),
                new PluginSeed("PLG000005", "训练型 NPU 服务器脚本采集插件", "SCRIPT", List.of("N2"), "0.9.0", "UNDEPLOYED",
                        List.<String[]>of(new String[] {"sim_card_util", "accel_util"})));
        for (int i = 0; i < plugins.size(); i++) {
            PluginSeed p = plugins.get(i);
            int inserted = jdbc.update(
                    """
                    INSERT INTO ops.mon_plugin (plugin_id, plugin_name, plugin_type, updated_at, reset_epoch)
                    VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
                    """,
                    p.id(), p.name(), p.type(), seedTime(8, 30 + i), epoch);
            if (inserted != 1) {
                continue;
            }
            jdbc.update(
                    """
                    INSERT INTO ops.mon_plugin_release (plugin_id, plugin_version, deploy_status, device_models, reset_epoch)
                    VALUES (?, ?, ?, ?::jsonb, ?)
                    """,
                    p.id(), p.version(), p.status(), toJson(p.models()), epoch);
            for (String[] map : p.map()) {
                jdbc.update(
                        """
                        INSERT INTO ops.mon_plugin_metric (plugin_id, plugin_version, raw_metric, metric_code, reset_epoch)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        p.id(), p.version(), map[0], map[1], epoch);
            }
        }
    }

    private void seedTasks(int epoch) {
        record TaskSeed(String id, String name, String plugin, String version, String model, List<String> targets, int interval, String status) {}
        List<TaskSeed> tasks = List.of(
                new TaskSeed("TASK000001", "推理服务器算力卡采集", "PLG000002", "1.2.0", "CARD",
                        List.of("HOST000001", "HOST000002", "HOST000003"), 2, "SUCCESS"),
                new TaskSeed("TASK000002", "训练服务器主机采集", "PLG000003", "1.0.0", "HOST",
                        List.of("HOST000009", "HOST000010", "HOST000011", "HOST000012"), 60, "SUCCESS"),
                new TaskSeed("TASK000003", "服务器硬件健康采集", "PLG000004", "1.1.0", "HOST",
                        List.of("HOST000001", "HOST000002", "HOST000003", "HOST000009"), 60, "SUCCESS"),
                new TaskSeed("TASK000004", "文档处理集群主机采集", "PLG000003", "1.0.0", "HOST",
                        List.of("HOST000008"), 60, "NOT_DISPATCHED"));
        for (int i = 0; i < tasks.size(); i++) {
            TaskSeed t = tasks.get(i);
            boolean dispatched = !"NOT_DISPATCHED".equals(t.status());
            OffsetDateTime at = seedTime(9, i + 1);
            int inserted = jdbc.update(
                    """
                    INSERT INTO ops.mon_task (task_id, plugin_id, plugin_version, deploy_status, dispatched_at, task_name,
                        obj_model, targets, interval_sec, params, updated_at, reset_epoch)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, '{}'::jsonb, ?, ?) ON CONFLICT DO NOTHING
                    """,
                    t.id(), t.plugin(), t.version(), t.status(), dispatched ? at : null, t.name(),
                    t.model(), toJson(t.targets()), t.interval(), at, epoch);
            if (inserted != 1) {
                continue;
            }
            for (String ci : t.targets()) {
                jdbc.update(
                        """
                        INSERT INTO ops.mon_task_target (task_id, ci_id, dispatch_batch, status, collect_state, dispatched_at, reset_epoch)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        t.id(), ci, dispatched ? 1 : 0, dispatched ? "SUCCESS" : "PENDING",
                        dispatched ? "NORMAL" : null, dispatched ? at : null, epoch);
            }
        }
    }

    private void seedPolicies(int epoch) {
        record PolicySeed(String id, String name, String metric, String model, String task, List<String> targets,
                int threshold, String level, String status) {}
        List<String> infer = List.of("HOST000001", "HOST000002", "HOST000003");
        List<String> train = List.of("HOST000009", "HOST000010", "HOST000011", "HOST000012");
        List<PolicySeed> policies = List.of(
                new PolicySeed("POL000001", "推理服务器算力卡过热", "accel_temp", "CARD", "TASK000001", infer, 85, "MAJOR", "ENABLED"),
                new PolicySeed("POL000002", "推理服务器算力卡高负载", "accel_util", "CARD", "TASK000001", infer, 90, "MINOR", "ENABLED"),
                new PolicySeed("POL000003", "训练服务器 CPU 高负载", "cpu_util", "HOST", "TASK000002", train, 90, "MINOR", "ENABLED"),
                new PolicySeed("POL000004", "训练服务器内存高占用", "mem_util", "HOST", "TASK000002", train, 90, "MINOR", "ENABLED"),
                new PolicySeed("POL000005", "服务器设备温度偏高", "device_temp", "HOST", "TASK000003",
                        List.of("HOST000001", "HOST000002", "HOST000003", "HOST000009"), 75, "MAJOR", "ENABLED"),
                new PolicySeed("POL000006", "算力卡显存高占用", "accel_mem", "CARD", "TASK000001", infer, 95, "INFO", "DISABLED"));
        for (int i = 0; i < policies.size(); i++) {
            PolicySeed p = policies.get(i);
            int inserted = jdbc.update(
                    """
                    INSERT INTO ops.mon_policy (policy_id, space_id, metric_code, policy_name, policy_type, task_ids, obj_model,
                        targets, recover_cond, active_time, notify, status, updated_at, reset_epoch)
                    VALUES (?, 'SPACE-001', ?, ?, 'THRESHOLD', ?::jsonb, ?, ?::jsonb, '{"consecutive":3}'::jsonb,
                        '{"kind":"ALL_DAY"}'::jsonb, '{"target":"CMDB_OWNER"}'::jsonb, ?, ?, ?) ON CONFLICT DO NOTHING
                    """,
                    p.id(), p.metric(), p.name(), toJson(List.of(p.task())), p.model(), toJson(p.targets()),
                    p.status(), seedTime(9, 11 + i), epoch);
            if (inserted == 1) {
                jdbc.update(
                        """
                        INSERT INTO ops.mon_policy_rule (policy_id, level, operator, threshold, consecutive, reset_epoch)
                        VALUES (?, ?, '>', ?, 3, ?)
                        """,
                        p.id(), p.level(), p.threshold(), epoch);
            }
        }
    }

    private void seedShields(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.alert_shield_rule (rule_id, on_expire, status, name, shield_type, targets, time_range, reason, updated_at, reset_epoch)
                VALUES ('SH000001', 'RELEASE', 'ACTIVE', 'gpu-a03 计划维护屏蔽', 'TIME', '["HOST000003"]'::jsonb, ?::jsonb, ?::jsonb, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                toJson(Map.of("kind", "ONCE", "start_at", "2026-12-29T12:00:00.000+08:00", "end_at", "2026-12-29T18:00:00.000+08:00")),
                toJson(Map.of("kind", "MAINTAIN", "note", "更换散热风扇")), seedTime(11, 30), epoch);
        jdbc.update(
                """
                INSERT INTO ops.alert_shield_rule (rule_id, on_expire, status, name, shield_type, targets, upstream,
                    max_duration_min, downstream_match, reason, updated_at, reset_epoch)
                VALUES ('SH000002', 'RELEASE', 'ACTIVE', '核心交换机故障下游屏蔽', 'DEPENDENCY', '["NET000001"]'::jsonb, ?::jsonb,
                    120, '{"metric_code":"collect_interrupted"}'::jsonb, ?::jsonb, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                toJson(Map.of("ci_id", "NET000001", "metric_code", "net_device_down")),
                toJson(Map.of("kind", "OTHER", "note", "上游网络故障期间抑制下游采集中断告警")), seedTime(11, 0), epoch);
        jdbc.update(
                """
                INSERT INTO ops.alert_shield_rule (rule_id, on_expire, status, name, shield_type, targets, time_range, reason, updated_at, reset_epoch)
                VALUES ('SH000003', 'IGNORE', 'ENDED', 'gpu-d01 变更发布屏蔽', 'TIME', '["HOST000010"]'::jsonb, ?::jsonb, ?::jsonb, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                toJson(Map.of("kind", "ONCE", "start_at", "2026-12-28T02:00:00.000+08:00", "end_at", "2026-12-28T03:00:00.000+08:00")),
                toJson(Map.of("kind", "CHANGE", "note", "驱动版本升级")), seedTime(3, 0).minusDays(1), epoch);
    }

    private void seedEnrichRules(int epoch) {
        List<Map<String, String>> fill = List.of(
                Map.of("attr", "biz_id", "target", "biz_no"),
                Map.of("attr", "biz_name", "target", "biz_name"),
                Map.of("attr", "owner_name", "target", "owner_name"),
                Map.of("attr", "room", "target", "room"),
                Map.of("attr", "svc_level", "target", "svc_level"));
        jdbc.update(
                """
                INSERT INTO ops.alert_enrich_rule (rule_id, status, name, extract_rules, cmdb_model, match_key, fill_fields,
                    replace_rules, order_no, overwrite, on_miss, hits_24h, match_rate, updated_at, reset_epoch)
                VALUES ('EN000001', 'ENABLED', '按主机地址匹配算力服务器', ?::jsonb, 'HOST', ?::jsonb, ?::jsonb, '[]'::jsonb,
                    1, 'KEEP', 'MARK_PASS', 186, 0.97, ?, ?) ON CONFLICT DO NOTHING
                """,
                toJson(List.of(Map.of("source", "raw_content", "method", "REGEX",
                        "pattern", "host=(\\d+\\.\\d+\\.\\d+\\.\\d+)", "field", "src_addr"))),
                toJson(Map.of("alert_field", "src_addr", "ci_field", "intranet_ip")), toJson(fill), seedTime(7, 30), epoch);
        jdbc.update(
                """
                INSERT INTO ops.alert_enrich_rule (rule_id, status, name, match, extract_rules, fill_fields, replace_rules,
                    order_no, overwrite, on_miss, hits_24h, match_rate, updated_at, reset_epoch)
                VALUES ('EN000002', 'ENABLED', '过热告警标题规范化', '{"metric_code":"accel_temp"}'::jsonb, '[]'::jsonb, '[]'::jsonb,
                    ?::jsonb, 2, 'OVERWRITE', 'MARK_PASS', 42, 1, ?, ?) ON CONFLICT DO NOTHING
                """,
                toJson(List.of(Map.of("field", "title", "from", "accel_temp_high", "to", "算力卡过热", "mode", "TEXT"))),
                seedTime(7, 40), epoch);
    }

    private void seedAlerts(int epoch) {
        record AlertSeed(String id, String title, String level, String ci, String card, String metric, Integer value,
                String biz, String owner, String handle, String recover, boolean shielded, String source) {}
        List<AlertSeed> alerts = List.of(
                new AlertSeed("AL000001", "【智能客服推理】算力卡过热", "MAJOR", "HOST000001", "2", "accel_temp", 92, "BIZ-001", "ops01", "UNCLAIMED", "FIRING", false, "MONITOR"),
                new AlertSeed("AL000002", "推理服务访问异常", "MINOR", "HOST000002", null, null, null, "BIZ-001", "ops02", "UNCLAIMED", "RECOVERED", false, "LOG"),
                new AlertSeed("AL000003", "CPU 使用率持续偏高", "MINOR", "HOST000009", null, "cpu_util", 93, "BIZ-003", "ops03", "CLAIMED", "FIRING", false, "MONITOR"),
                new AlertSeed("AL000004", "内存使用率持续偏高", "MINOR", "HOST000010", null, "mem_util", 91, "BIZ-004", "admin01", "HANDLING", "FIRING", false, "MONITOR"),
                new AlertSeed("AL000005", "算力卡显存使用率偏高", "INFO", "HOST000002", "1", "accel_mem", 96, "BIZ-001", "ops02", "UNCLAIMED", "FIRING", false, "MONITOR"),
                new AlertSeed("AL000006", "设备温度偏高", "MAJOR", "HOST000003", null, "device_temp", 78, "BIZ-001", null, "UNCLAIMED", "FIRING", false, "MONITOR"),
                new AlertSeed("AL000007", "风扇状态异常", "MINOR", "HOST000011", null, "fan_state", 1, "BIZ-004", "admin01", "CLAIMED", "RECOVERED", false, "MONITOR"),
                new AlertSeed("AL000008", "算力卡功耗偏高", "INFO", "HOST000003", "3", "accel_power", 410, "BIZ-001", null, "UNCLAIMED", "FIRING", false, "MONITOR"),
                new AlertSeed("AL000009", "磁盘状态异常", "MAJOR", "HOST000012", null, "disk_state", 1, "BIZ-004", null, "UNCLAIMED", "FIRING", false, "MONITOR"),
                new AlertSeed("AL000010", "登录失败次数超限", "MAJOR", "HOST000001", null, null, null, "BIZ-001", "ops01", "HANDLING", "FIRING", false, "LOG"),
                new AlertSeed("AL000011", "算力卡过热（维护窗口）", "MAJOR", "HOST000003", "1", "accel_temp", 88, "BIZ-001", null, "UNCLAIMED", "FIRING", true, "MONITOR"),
                new AlertSeed("AL000012", "电源状态异常", "CRITICAL", "HOST000009", null, "power_state", 1, "BIZ-003", "ops03", "CLOSED", "RECOVERED", false, "MONITOR"));
        for (int i = 0; i < alerts.size(); i++) {
            AlertSeed a = alerts.get(i);
            String ruleId = "LOG".equals(a.source()) ? "LA-00" + (i + 1) : "POL000001";
            String claimant = "UNCLAIMED".equals(a.handle()) ? null : a.owner() == null ? "admin01" : a.owner();
            boolean closed = "CLOSED".equals(a.handle());
            String ticketNo = closed || "AL000004".equals(a.id()) || "AL000010".equals(a.id()) ? "TK20261229010" + (i + 1) : null;
            OffsetDateTime occurred = seedTime(10 + i / 3, (i * 7) % 60);
            OffsetDateTime seen = seedTime(13, (i * 5) % 60);
            String cardOrEmpty = a.card() == null ? "" : a.card();
            String dedup = AlertPipeline.dedupKey(a.source(), ruleId, a.ci(), a.card(), a.ci(), a.metric());
            int inserted = jdbc.update(
                    """
                    INSERT INTO ops.alert_event (alert_id, source, rule_id, object_key, card_id, group_key, metric_code, dedup_key,
                        ci_id, biz_id, title, level, last_value, enrich_attrs, owner_user_id, claimant_id, handle_mode,
                        recover_status, handle_status, shielded, initial_shielded, repeat_count, recur_count, occurred_at,
                        last_seen_at, recovered_at, closed_at, close_reason, ticket_no, updated_at, reset_epoch)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]'::jsonb, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    a.id(), a.source(), ruleId, a.ci() + (cardOrEmpty.isEmpty() ? "" : ":" + cardOrEmpty), a.card(), a.ci(),
                    a.metric(), dedup, a.ci(), a.biz(), a.title(), a.level(), a.value(), a.owner(), claimant,
                    "HANDLING".equals(a.handle()) ? "RESPOND_ONLY" : null, a.recover(), a.handle(), a.shielded(), a.shielded(),
                    i % 3, occurred, seen, "RECOVERED".equals(a.recover()) ? seedTime(13, 30) : null,
                    closed ? seedTime(13, 40) : null, closed ? "TICKET_CLOSED" : null, ticketNo, seen, epoch);
            if (inserted != 1) {
                continue;
            }
            seedAlertAction("ACT-E-" + a.id(), a.id(), "ENRICH", Map.of("rule_id", "EN000001"), occurred, epoch);
            if (a.shielded()) {
                seedAlertAction("ACT-S-" + a.id(), a.id(), "SHIELD", Map.of("rule_id", "SH000001"), occurred, epoch);
                jdbc.update(
                        """
                        INSERT INTO ops.alert_shield_hit (hit_id, alert_id, rule_id, on_expire, start_at, plan_end_at, reset_epoch)
                        VALUES (?, ?, 'SH000001', 'RELEASE', ?, ?, ?) ON CONFLICT DO NOTHING
                        """,
                        "HIT-SH000001-" + a.id(), a.id(), seedTime(12, 0), seedTime(18, 0), epoch);
            }
            if (ticketNo != null) {
                jdbc.update(
                        """
                        INSERT INTO ops.ticket (ticket_no, title, status, assignee_id, source_alert_id, reset_epoch)
                        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
                        """,
                        ticketNo, a.title(), closed ? "CLOSED" : "PROCESSING", claimant, a.id(), epoch);
                jdbc.update(
                        """
                        INSERT INTO ops.alert_ticket_rel (alert_id, ticket_no, active, linked_at, reset_epoch)
                        VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
                        """,
                        a.id(), ticketNo, !closed, occurred, epoch);
            }
        }
    }

    private void seedAlertAction(String actionId, String alertId, String action, Map<String, String> detail, OffsetDateTime at, int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.alert_action (action_id, alert_id, action, operator_id, detail, occurred_at, created_at, reset_epoch)
                VALUES (?, ?, ?, 'SYSTEM', ?::jsonb, ?, ?, ?) ON CONFLICT DO NOTHING
                """,
                actionId, alertId, action, toJson(detail), at, at, epoch);
    }

    private void seedIngestCredential(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.ingest_credential (cred_id, cred_name, token_hash, status, reset_epoch)
                VALUES ('CRED000001', '演示采集端', ?, 'ACTIVE', ?) ON CONFLICT DO NOTHING
                """,
                sha256(DEMO_COLLECTOR_TOKEN), epoch);
    }

    /** 序列起点接在预置编号之后。 */
    private void seedSequences(int epoch) {
        Map<String, Integer> next = Map.of(
                "mon_plugin", 6, "mon_task", 5, "mon_policy", 7, "alert", 13,
                "alert_shield", 4, "alert_enrich", 3, "ticket", 201);
        next.forEach((key, value) -> jdbc.update(
                """
                INSERT INTO ops.sys_sequence (seq_key, next_val, reset_epoch) VALUES (?, ?, ?)
                ON CONFLICT (seq_key) DO UPDATE SET next_val = GREATEST(ops.sys_sequence.next_val, EXCLUDED.next_val)
                """,
                key, value, epoch));
    }

    private static OffsetDateTime seedTime(int hour, int minute) {
        return OffsetDateTime.of(2026, 12, 29, hour, minute, 0, 0, DateTimes.TZ);
    }

    private static String toJson(Object value) {
        if (value == null) {
            return null;
        }
        try {
            return JSON.writeValueAsString(value);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static String sha256(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private void seedRoles() {
        Object[][] roles = {
                {"R1", "系统管理员"},
                {"R2", "业务负责人"},
                {"R3", "项目经理"},
                {"R4", "运维工程师"},
                {"R5", "服务台"},
                {"R6", "安全管理员"},
                {"R7", "普通运维"},
                {"R8", "访客"}
        };
        for (Object[] role : roles) {
            jdbc.update(
                    """
                    INSERT INTO ops.sys_role (role_code, role_name, reset_epoch)
                    VALUES (?, ?, ?)
                    ON CONFLICT (role_code) DO NOTHING
                    """,
                    role[0], role[1], EPOCH);
        }
    }

    private void seedOrgBasics() {
        jdbc.update(
                """
                INSERT INTO ops.cmdb_company (company_id, company_name, reset_epoch)
                VALUES ('CO-001', '星河科技', ?)
                ON CONFLICT (company_id) DO NOTHING
                """,
                EPOCH);
        jdbc.update(
                """
                INSERT INTO ops.cmdb_func_group (func_group_id, group_name, reset_epoch)
                VALUES ('FG-001', '集中运维组', ?)
                ON CONFLICT (func_group_id) DO NOTHING
                """,
                EPOCH);
        jdbc.update(
                """
                INSERT INTO ops.cmdb_org (org_id, org_name, reset_epoch)
                VALUES ('ORG-001', '数字业务部', ?)
                ON CONFLICT (org_id) DO NOTHING
                """,
                EPOCH);
        for (int i = 1; i <= 4; i++) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_project (project_id, project_name, reset_epoch)
                    VALUES (?, ?, ?)
                    ON CONFLICT (project_id) DO NOTHING
                    """,
                    "PRJ-00" + i, "演示项目" + i, EPOCH);
        }
        for (String model : List.of("G1", "G2", "N1", "N2")) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_device_model (device_model, model_desc, reset_epoch)
                    VALUES (?, ?, ?)
                    ON CONFLICT (device_model) DO NOTHING
                    """,
                    model, model + " 算力主机", EPOCH);
        }
    }

    private void seedPeopleAndUsers() {
        seedPeopleAndUsers(EPOCH);
    }

    private void seedPeopleAndUsers(int epoch) {
        reconcileOps04PersonConflict(epoch);
        record PersonSeed(
                String personId,
                String name,
                String empNo,
                String email,
                String userId,
                String role,
                boolean canHandleEntry) {}
        // 既有 9 账号保持可登录；另补 10 个故事线基线账号（口令统一 demo-password）。
        List<PersonSeed> people = List.of(
                new PersonSeed("P000001", "陈启明", "ADMIN01", "admin01@example.com", "admin01", "R1", false),
                new PersonSeed("P000002", "林书华", "ADMIN02", "admin02@demo.example", "admin02", "R1", false),
                new PersonSeed("P000003", "周敏", "AUDIT01", "audit01@demo.example", "audit01", "R2", false),
                new PersonSeed("P000004", "吴迪", "AUDIT02", "audit02@demo.example", "audit02", "R2", false),
                new PersonSeed("P000005", "郑浩", "SUPER01", "super01@demo.example", "super01", "R3", false),
                new PersonSeed("P000006", "李明", "OPS01", "ops01@example.com", "ops01", "R4", false),
                new PersonSeed("P000007", "赵强", "OPS02", "ops02@example.com", "ops02", "R4", false),
                new PersonSeed("P000008", "孙悦", "OPS03", "ops03@example.com", "ops03", "R4", false),
                new PersonSeed("P000009", "何静", "DESK01", "desk01@example.com", "desk01", "R5", false),
                new PersonSeed("P000010", "高远", "SEC01", "sec01@example.com", "sec01", "R6", false),
                new PersonSeed("P000011", "刘洋", "APPLY01", "apply01@demo.example", "apply01", "R7", false),
                new PersonSeed("P000012", "黄蕾", "SPONSOR01", "sponsor01@demo.example", "sponsor01", "R7", true),
                new PersonSeed("P000013", "马超", "TRAIN01", "train01@demo.example", "train01", "R7", true),
                new PersonSeed("P000014", "访客甲", "GUEST01", "guest01@example.com", "guest01", "R8", false),
                new PersonSeed("P000015", "停用甲", "OFF01", "off01@example.com", "off01", "R7", false),
                new PersonSeed("P000017", "罗青", "OPS04", "ops04@example.com", "ops04", "R4", false),
                new PersonSeed("P000201", "用户甲", "USER01", "user01@demo.example", "user01", "R7", false),
                new PersonSeed("P000202", "用户乙", "USER02", "user02@demo.example", "user02", "R7", false),
                new PersonSeed("P000203", "用户丙", "USER03", "user03@demo.example", "user03", "R7", false));

        String hash = passwords.encode(demoPassword);
        for (PersonSeed person : people) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_person (
                        person_id, name, emp_no, email, person_type, company_id, func_group_id,
                        onboard_role, admin_created, presence_status, reset_epoch
                    ) VALUES (?, ?, ?, ?, 'INTERNAL', 'CO-001', 'FG-001', 'R7', true, 'ONSITE', ?)
                    ON CONFLICT (person_id) DO NOTHING
                    """,
                    person.personId(),
                    person.name(),
                    person.empNo(),
                    person.email(),
                    epoch);
            String status = "off01".equals(person.userId()) ? "DISABLED" : "ACTIVE";
            jdbc.update(
                    """
                    INSERT INTO ops.sys_user (
                        user_id, person_id, username, email, password_hash, status, can_handle_entry, reset_epoch
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (user_id) DO NOTHING
                    """,
                    person.userId(),
                    person.personId(),
                    person.userId(),
                    person.email(),
                    hash,
                    status,
                    person.canHandleEntry(),
                    epoch);
            jdbc.update(
                    """
                    INSERT INTO ops.sys_user_role (user_id, role_code, reset_epoch)
                    VALUES (?, ?, ?)
                    ON CONFLICT (user_id, role_code) DO NOTHING
                    """,
                    person.userId(),
                    person.role(),
                    epoch);
            jdbc.update(
                    """
                    UPDATE ops.cmdb_person
                    SET user_id = COALESCE(user_id, ?),
                        sponsor_user_id = COALESCE(sponsor_user_id, 'admin01'),
                        updated_at = ?
                    WHERE person_id = ?
                    """,
                    person.userId(),
                    DateTimes.now(),
                    person.personId());
            if (person.canHandleEntry()) {
                jdbc.update(
                        """
                        UPDATE ops.sys_user
                        SET can_handle_entry = true, updated_at = ?
                        WHERE user_id = ? AND deleted = false
                        """,
                        DateTimes.now(),
                        person.userId());
            }
        }
    }

    /**
     * 旧库兼容：若 ops04 仍挂在 P000011，则迁到 P000017，腾出 P000011 给 apply01。
     */
    private void reconcileOps04PersonConflict(int epoch) {
        List<Map<String, Object>> ops04 = jdbc.queryForList(
                "SELECT user_id, person_id FROM ops.sys_user WHERE user_id = 'ops04' AND deleted = false");
        if (ops04.isEmpty()) {
            return;
        }
        String personId = (String) ops04.getFirst().get("person_id");
        if (!"P000011".equals(personId)) {
            return;
        }
        Integer applyExists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.sys_user WHERE user_id = 'apply01' AND deleted = false", Integer.class);
        jdbc.update(
                """
                INSERT INTO ops.cmdb_person (
                    person_id, name, emp_no, email, person_type, company_id, func_group_id,
                    onboard_role, admin_created, presence_status, reset_epoch
                ) VALUES ('P000017', '罗青', 'OPS04', 'ops04@example.com', 'INTERNAL', 'CO-001', 'FG-001',
                    'R4', true, 'ONSITE', ?)
                ON CONFLICT (person_id) DO NOTHING
                """,
                epoch);
        jdbc.update("UPDATE ops.cmdb_person SET user_id = NULL, updated_at = ? WHERE person_id = 'P000011'", DateTimes.now());
        jdbc.update(
                "UPDATE ops.sys_user SET person_id = 'P000017', updated_at = ? WHERE user_id = 'ops04'",
                DateTimes.now());
        jdbc.update(
                "UPDATE ops.cmdb_person SET user_id = 'ops04', name = '罗青', emp_no = 'OPS04', updated_at = ? WHERE person_id = 'P000017'",
                DateTimes.now());
        jdbc.update(
                """
                UPDATE ops.cmdb_maintainer
                SET person_id = 'P000017', updated_at = ?
                WHERE person_id = 'P000011' AND ci_id = 'HOST000009' AND deleted = false
                """,
                DateTimes.now());
        if (applyExists == null || applyExists < 1) {
            jdbc.update(
                    """
                    UPDATE ops.cmdb_person
                    SET name = '刘洋', emp_no = 'APPLY01', email = 'apply01@demo.example',
                        onboard_role = 'R7', updated_at = ?
                    WHERE person_id = 'P000011'
                    """,
                    DateTimes.now());
        }
    }

    private void ensureHost000009Maintainer(int epoch) {
        jdbc.update(
                """
                UPDATE ops.cmdb_maintainer
                SET person_id = 'P000017', updated_at = ?
                WHERE maint_id = 'M-HOST000009' AND person_id = 'P000011' AND deleted = false
                """,
                DateTimes.now());
        jdbc.update(
                """
                INSERT INTO ops.cmdb_maintainer (
                    maint_id, person_id, ci_id, is_primary, status, reset_epoch
                ) VALUES ('M-HOST000009', 'P000017', 'HOST000009', true, 'ACTIVE', ?)
                ON CONFLICT (maint_id) DO NOTHING
                """,
                epoch);
    }

    private void seedStorylineWaitEntry(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.cmdb_person (
                    person_id, name, emp_no, email, person_type, company_id, func_group_id,
                    sponsor_user_id, onboard_role, admin_created, presence_status, reset_epoch
                ) VALUES (
                    'P000101', '王磊', 'WANGLEI', 'wanglei@demo.example', 'OUTSOURCE',
                    'CO-001', 'FG-001', 'admin01', 'R4', true, 'WAIT_ENTRY', ?
                )
                ON CONFLICT (person_id) DO NOTHING
                """,
                epoch);
        // 故事线人员不得预置账号；若误挂 sys_user 则保持可被第 7 步检出。
        jdbc.update(
                """
                UPDATE ops.cmdb_person
                SET name = '王磊', emp_no = 'WANGLEI', email = 'wanglei@demo.example',
                    presence_status = CASE WHEN presence_status = 'OFFBOARDED' THEN presence_status ELSE 'WAIT_ENTRY' END,
                    onboard_role = 'R4', user_id = NULL, updated_at = ?
                WHERE person_id = 'P000101'
                  AND NOT EXISTS (SELECT 1 FROM ops.sys_user u WHERE u.person_id = 'P000101' AND u.deleted = false)
                """,
                DateTimes.now());
    }

    private void seedBizTopology() {
        Object[][] biz = {
                {"BIZ-001", "智能客服推理", "PRJ-001", "L1"},
                {"BIZ-002", "智能文档处理", "PRJ-002", "L2"},
                {"BIZ-003", "模型训练平台", "PRJ-003", "L2"},
                {"BIZ-004", "内部测试环境", "PRJ-004", "L3"}
        };
        for (Object[] row : biz) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_biz (
                        biz_id, biz_name, org_id, project_id, owner_user_id, ops_owner_user_id,
                        lifecycle, biz_level, reset_epoch
                    ) VALUES (?, ?, 'ORG-001', ?, 'admin01', 'admin01', 'RUNNING', ?, ?)
                    ON CONFLICT (biz_id) DO NOTHING
                    """,
                    row[0], row[1], row[2], row[3], EPOCH);
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_cluster (cluster_id, cluster_name, biz_id, env, reset_epoch)
                    VALUES (?, ?, ?, 'PROD', ?)
                    ON CONFLICT (cluster_id) DO NOTHING
                    """,
                    "CLU-" + row[0], row[1] + "集群", row[0], EPOCH);
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_module (module_id, module_name, cluster_id, module_type, reset_epoch)
                    VALUES (?, ?, ?, 'INFER', ?)
                    ON CONFLICT (module_id) DO NOTHING
                    """,
                    "MOD-" + row[0], row[1] + "模块", "CLU-" + row[0], EPOCH);
        }
    }

    private void seedConfigurationItems() {
        record HostSeed(
                String ciId, String name, String model, String bizId, String status, String maintainerPersonId, int ipSuffix) {}
        List<HostSeed> hosts = List.of(
                new HostSeed("HOST000001", "gpu-a01", "G1", "BIZ-001", "ONLINE", "P000006", 19),
                new HostSeed("HOST000002", "gpu-a02", "G1", "BIZ-001", "ONLINE", "P000007", 20),
                new HostSeed("HOST000003", "gpu-a03", "G1", "BIZ-001", "ONLINE", null, 21),
                new HostSeed("HOST000004", "gpu-b01", "N2", "BIZ-002", "ONLINE", "P000008", 22),
                new HostSeed("HOST000005", "gpu-b02", "N2", "BIZ-002", "ONLINE", "P000008", 23),
                new HostSeed("HOST000006", "gpu-b03", "N2", "BIZ-002", "ONLINE", "P000008", 24),
                new HostSeed("HOST000007", "gpu-b04", "N2", "BIZ-002", "ONLINE", "P000008", 25),
                new HostSeed("HOST000008", "gpu-b05", "N2", "BIZ-002", "OFFLINE", "P000008", 26),
                new HostSeed("HOST000009", "gpu-c01", "N2", "BIZ-003", "ONLINE", "P000017", 27),
                new HostSeed("HOST000010", "gpu-d01", "G2", "BIZ-004", "ONLINE", "P000001", 28),
                new HostSeed("HOST000011", "gpu-d02", "N1", "BIZ-004", "ONLINE", "P000001", 29),
                new HostSeed("HOST000012", "gpu-d03", "N1", "BIZ-004", "ONLINE", null, 30));

        int i = 0;
        for (HostSeed host : hosts) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_ci (ci_id, ci_type, ci_name, reset_epoch, updated_at)
                    VALUES (?, 'HOST', ?, ?, ?)
                    ON CONFLICT (ci_id) DO NOTHING
                    """,
                    host.ciId(),
                    host.name(),
                    EPOCH,
                    OffsetDateTime.of(2026, 12, (i % 8) + 1, 10, 10 + i, 0, 0, DateTimes.TZ));
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_host (
                        ci_id, module_id, hostname, intranet_ip, device_model, os, run_status, reset_epoch
                    ) VALUES (?, ?, ?, ?, ?, 'Linux', ?, ?)
                    ON CONFLICT (ci_id) DO NOTHING
                    """,
                    host.ciId(),
                    "MOD-" + host.bizId(),
                    host.name(),
                    "10.10.8." + host.ipSuffix(),
                    host.model(),
                    host.status(),
                    EPOCH);
            if (host.maintainerPersonId() != null) {
                jdbc.update(
                        """
                        INSERT INTO ops.cmdb_maintainer (
                            maint_id, person_id, ci_id, is_primary, status, reset_epoch
                        ) VALUES (?, ?, ?, true, 'ACTIVE', ?)
                        ON CONFLICT (maint_id) DO NOTHING
                        """,
                        "M-" + host.ciId(), host.maintainerPersonId(), host.ciId(), EPOCH);
            }
            i++;
        }

        Object[][] netdevs = {
                {"NET000001", "sw-core-01", "10.10.0.1", "BIZ-002", "admin01"},
                {"NET000002", "sw-core-02", "10.10.0.2", "BIZ-001", null}
        };
        for (int n = 0; n < netdevs.length; n++) {
            Object[] row = netdevs[n];
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_ci (ci_id, ci_type, ci_name, reset_epoch, updated_at)
                    VALUES (?, 'NETDEV', ?, ?, ?)
                    ON CONFLICT (ci_id) DO NOTHING
                    """,
                    row[0],
                    row[1],
                    EPOCH,
                    OffsetDateTime.of(2026, 12, 19, n + 1, 0, 0, 0, DateTimes.TZ));
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_netdev (ci_id, device_name, mgmt_ip, biz_id, owner_user_id, reset_epoch)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT (ci_id) DO NOTHING
                    """,
                    row[0], row[1], row[2], row[3], row[4], EPOCH);
        }

        Object[][] services = {
                {"SVC000001", "infer-gateway", "HOST000001"},
                {"SVC000002", "infer-worker", "HOST000002"},
                {"SVC000003", "doc-parser", "HOST000004"},
                {"SVC000004", "doc-indexer", "HOST000005"},
                {"SVC000005", "train-scheduler", "HOST000009"},
                {"SVC000006", "test-runner", "HOST000010"},
                {"SVC000007", "train-worker", "HOST000009"},
                {"SVC000008", "report-exporter", "HOST000011"}
        };
        for (int s = 0; s < services.length; s++) {
            Object[] row = services[s];
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_ci (ci_id, ci_type, ci_name, reset_epoch, updated_at)
                    VALUES (?, 'SERVICE', ?, ?, ?)
                    ON CONFLICT (ci_id) DO NOTHING
                    """,
                    row[0],
                    row[1],
                    EPOCH,
                    OffsetDateTime.of(2026, 12, 18, s + 1, 0, 0, 0, DateTimes.TZ));
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_service (
                        ci_id, process_name, start_cmd, port, protocol, health_check, host_ci_id, reset_epoch
                    ) VALUES (?, ?, ?, ?, 'TCP', '/health', ?, ?)
                    ON CONFLICT (ci_id) DO NOTHING
                    """,
                    row[0], row[1], "systemctl start " + row[1], 8000 + s, row[2], EPOCH);
        }
    }

    private void seedRelations() {
        OffsetDateTime now = DateTimes.now();
        Object[][] relations = {
                {"REL-SVC000001", "SVC000001", "HOST000001", "RUNS_ON"},
                {"REL-SVC000002", "SVC000002", "HOST000002", "RUNS_ON"},
                {"REL-SVC000003", "SVC000003", "HOST000004", "RUNS_ON"},
                {"REL-SVC000004", "SVC000004", "HOST000005", "RUNS_ON"},
                {"REL-SVC000005", "SVC000005", "HOST000009", "RUNS_ON"},
                {"REL-SVC000006", "SVC000006", "HOST000010", "RUNS_ON"},
                {"REL-HOST000001", "HOST000001", "NET000002", "CONNECTS_TO"},
                {"REL-HOST000004", "HOST000004", "NET000001", "CONNECTS_TO"},
                {"REL-HOST000008", "HOST000008", "NET000001", "CONNECTS_TO"}
        };
        for (Object[] row : relations) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_relation (
                        rel_id, src_ci_id, dst_ci_id, rel_type, valid_from, source, reset_epoch
                    ) VALUES (?, ?, ?, ?, ?, 'SYNC', ?)
                    ON CONFLICT (rel_id) DO NOTHING
                    """,
                    row[0], row[1], row[2], row[3], now, EPOCH);
        }
    }

    private void seedPendingPerson() {
        jdbc.update(
                """
                INSERT INTO ops.cmdb_person (
                    person_id, name, emp_no, email, person_type, company_id, func_group_id,
                    sponsor_user_id, onboard_role, admin_created, presence_status, reset_epoch
                ) VALUES (
                    'P000100', '待开账号', 'E000100', 'pending01@example.com', 'INTERNAL',
                    'CO-001', 'FG-001', 'admin01', 'R7', true, 'READY', ?
                )
                ON CONFLICT (person_id) DO NOTHING
                """,
                EPOCH);
    }

    private void seedSpaces() {
        jdbc.update(
                """
                INSERT INTO ops.sys_space (space_id, space_name, reset_epoch)
                VALUES ('SPACE-001', '平台默认空间', ?)
                ON CONFLICT (space_id) DO NOTHING
                """,
                EPOCH);
        for (String userId : List.of("admin01", "ops01", "sec01")) {
            jdbc.update(
                    """
                    INSERT INTO ops.sys_space_member (space_id, user_id, reset_epoch)
                    VALUES ('SPACE-001', ?, ?)
                    ON CONFLICT (space_id, user_id) DO NOTHING
                    """,
                    userId, EPOCH);
        }
    }

    private void seedDemoControl() {
        jdbc.update(
                """
                INSERT INTO demo_ctl.demo_control (ctrl_id, reset_epoch, t0, paused, reset_status)
                VALUES ('DEFAULT', ?, ?, false, 'SUCCESS')
                ON CONFLICT (ctrl_id) DO NOTHING
                """,
                EPOCH,
                OffsetDateTime.of(2026, 12, 1, 0, 0, 0, 0, DateTimes.TZ));
    }
}
