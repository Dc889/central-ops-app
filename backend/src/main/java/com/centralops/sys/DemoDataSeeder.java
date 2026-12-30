package com.centralops.sys;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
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
 * 第 1 天切片演示数据：账号与 CMDB 台账对齐 mock/server.mjs 与设计文档 5.5.1 / 5.5.2。
 * 仅在库为空时写入一次。
 */
@Component
public class DemoDataSeeder implements ApplicationRunner {
    private static final Logger LOG = LoggerFactory.getLogger(DemoDataSeeder.class);
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);
    private static final int EPOCH = 1;

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final String demoPassword;

    public DemoDataSeeder(
            JdbcTemplate jdbc,
            PasswordEncoder passwords,
            @Value("${centralops.demo-password}") String demoPassword) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.demoPassword = demoPassword;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        Integer roles = jdbc.queryForObject("SELECT COUNT(*) FROM ops.sys_role", Integer.class);
        if (roles != null && roles > 0) {
            return;
        }
        LOG.info("Seeding P1 day-1 demo data");
        seedRoles();
        seedOrgBasics();
        seedPeopleAndUsers();
        seedBizTopology();
        seedConfigurationItems();
        seedRelations();
        seedPendingPerson();
        seedDemoControl();
        LOG.info("P1 day-1 demo data ready");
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
                    """,
                    role[0], role[1], EPOCH);
        }
    }

    private void seedOrgBasics() {
        jdbc.update(
                """
                INSERT INTO ops.cmdb_company (company_id, company_name, reset_epoch)
                VALUES ('CO-001', '星河科技', ?)
                """,
                EPOCH);
        jdbc.update(
                """
                INSERT INTO ops.cmdb_func_group (func_group_id, group_name, reset_epoch)
                VALUES ('FG-001', '集中运维组', ?)
                """,
                EPOCH);
        jdbc.update(
                """
                INSERT INTO ops.cmdb_org (org_id, org_name, reset_epoch)
                VALUES ('ORG-001', '数字业务部', ?)
                """,
                EPOCH);
        for (int i = 1; i <= 4; i++) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_project (project_id, project_name, reset_epoch)
                    VALUES (?, ?, ?)
                    """,
                    "PRJ-00" + i, "演示项目" + i, EPOCH);
        }
        for (String model : List.of("G1", "G2", "N1", "N2")) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_device_model (device_model, model_desc, reset_epoch)
                    VALUES (?, ?, ?)
                    """,
                    model, model + " 算力主机", EPOCH);
        }
    }

    private void seedPeopleAndUsers() {
        record PersonSeed(String personId, String name, String empNo, String email, String userId, String role) {}
        List<PersonSeed> people = List.of(
                new PersonSeed("P000001", "陈启明", "E000001", "admin01@example.com", "admin01", "R1"),
                new PersonSeed("P000006", "李明", "E000006", "ops01@example.com", "ops01", "R4"),
                new PersonSeed("P000007", "赵强", "E000007", "ops02@example.com", "ops02", "R4"),
                new PersonSeed("P000008", "孙悦", "E000008", "ops03@example.com", "ops03", "R4"),
                new PersonSeed("P000009", "何静", "E000009", "desk01@example.com", "desk01", "R5"),
                new PersonSeed("P000010", "高远", "E000010", "sec01@example.com", "sec01", "R6"),
                new PersonSeed("P000011", "许诺", "E000011", "ops04@example.com", "ops04", "R4"),
                new PersonSeed("P000014", "访客甲", "E000014", "guest01@example.com", "guest01", "R8"),
                new PersonSeed("P000015", "停用甲", "E000015", "off01@example.com", "off01", "R7"));

        for (PersonSeed person : people) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_person (
                        person_id, name, emp_no, email, person_type, company_id, func_group_id,
                        onboard_role, admin_created, presence_status, reset_epoch
                    ) VALUES (?, ?, ?, ?, 'INTERNAL', 'CO-001', 'FG-001', 'R7', true, 'ONSITE', ?)
                    """,
                    person.personId(), person.name(), person.empNo(), person.email(), EPOCH);
        }

        String hash = passwords.encode(demoPassword);
        for (PersonSeed person : people) {
            String status = "off01".equals(person.userId()) ? "DISABLED" : "ACTIVE";
            jdbc.update(
                    """
                    INSERT INTO ops.sys_user (
                        user_id, person_id, username, email, password_hash, status, reset_epoch
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    person.userId(), person.personId(), person.userId(), person.email(), hash, status, EPOCH);
            jdbc.update(
                    """
                    INSERT INTO ops.sys_user_role (user_id, role_code, reset_epoch)
                    VALUES (?, ?, ?)
                    """,
                    person.userId(), person.role(), EPOCH);
            jdbc.update(
                    """
                    UPDATE ops.cmdb_person
                    SET user_id = ?, sponsor_user_id = 'admin01', updated_at = ?
                    WHERE person_id = ?
                    """,
                    person.userId(), OffsetDateTime.now(TZ), person.personId());
        }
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
                    """,
                    row[0], row[1], row[2], row[3], EPOCH);
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_cluster (cluster_id, cluster_name, biz_id, env, reset_epoch)
                    VALUES (?, ?, ?, 'PROD', ?)
                    """,
                    "CLU-" + row[0], row[1] + "集群", row[0], EPOCH);
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_module (module_id, module_name, cluster_id, module_type, reset_epoch)
                    VALUES (?, ?, ?, 'INFER', ?)
                    """,
                    "MOD-" + row[0], row[1] + "模块", "CLU-" + row[0], EPOCH);
        }
    }

    private void seedConfigurationItems() {
        record HostSeed(
                String ciId, String name, String model, String bizId, String status, String maintainerPersonId, String maintainerName, int ipSuffix) {}
        List<HostSeed> hosts = List.of(
                new HostSeed("HOST000001", "gpu-a01", "G1", "BIZ-001", "ONLINE", "P000006", "李明", 19),
                new HostSeed("HOST000002", "gpu-a02", "G1", "BIZ-001", "ONLINE", "P000007", "赵强", 20),
                new HostSeed("HOST000003", "gpu-a03", "G1", "BIZ-001", "ONLINE", null, null, 21),
                new HostSeed("HOST000004", "gpu-b01", "N2", "BIZ-002", "ONLINE", "P000008", "孙悦", 22),
                new HostSeed("HOST000005", "gpu-b02", "N2", "BIZ-002", "ONLINE", "P000008", "孙悦", 23),
                new HostSeed("HOST000006", "gpu-b03", "N2", "BIZ-002", "ONLINE", "P000008", "孙悦", 24),
                new HostSeed("HOST000007", "gpu-b04", "N2", "BIZ-002", "ONLINE", "P000008", "孙悦", 25),
                new HostSeed("HOST000008", "gpu-b05", "N2", "BIZ-002", "OFFLINE", "P000008", "孙悦", 26),
                new HostSeed("HOST000009", "gpu-c01", "N2", "BIZ-003", "ONLINE", "P000011", "许诺", 27),
                new HostSeed("HOST000010", "gpu-d01", "G2", "BIZ-004", "ONLINE", "P000001", "陈启明", 28),
                new HostSeed("HOST000011", "gpu-d02", "N1", "BIZ-004", "ONLINE", "P000001", "陈启明", 29),
                new HostSeed("HOST000012", "gpu-d03", "N1", "BIZ-004", "ONLINE", null, null, 30));

        int i = 0;
        for (HostSeed host : hosts) {
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_ci (ci_id, ci_type, ci_name, reset_epoch, updated_at)
                    VALUES (?, 'HOST', ?, ?, ?)
                    """,
                    host.ciId(),
                    host.name(),
                    EPOCH,
                    OffsetDateTime.of(2026, 12, (i % 8) + 1, 10, 10 + i, 0, 0, TZ));
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_host (
                        ci_id, module_id, hostname, intranet_ip, device_model, os, run_status, reset_epoch
                    ) VALUES (?, ?, ?, ?, ?, 'Linux', ?, ?)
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
                        """,
                        "M-" + host.ciId(), host.maintainerPersonId(), host.ciId(), EPOCH);
            }
            i++;
        }

        Object[][] netdevs = {
                {"NET000001", "sw-core-01", "10.10.0.1", "BIZ-002", "P000001"},
                {"NET000002", "sw-core-02", "10.10.0.2", "BIZ-001", null}
        };
        for (int n = 0; n < netdevs.length; n++) {
            Object[] row = netdevs[n];
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_ci (ci_id, ci_type, ci_name, reset_epoch, updated_at)
                    VALUES (?, 'NETDEV', ?, ?, ?)
                    """,
                    row[0],
                    row[1],
                    EPOCH,
                    OffsetDateTime.of(2026, 12, 19, n + 1, 0, 0, 0, TZ));
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_netdev (ci_id, device_name, mgmt_ip, biz_id, owner_user_id, reset_epoch)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    row[0],
                    row[1],
                    row[2],
                    row[3],
                    row[4] == null ? null : "admin01",
                    EPOCH);
        }

        Object[][] services = {
                {"SVC000001", "infer-gateway", "HOST000001", "BIZ-001"},
                {"SVC000002", "infer-worker", "HOST000002", "BIZ-001"},
                {"SVC000003", "doc-parser", "HOST000004", "BIZ-002"},
                {"SVC000004", "doc-indexer", "HOST000005", "BIZ-002"},
                {"SVC000005", "train-scheduler", "HOST000009", "BIZ-003"},
                {"SVC000006", "test-runner", "HOST000010", "BIZ-004"},
                {"SVC000007", "train-worker", "HOST000009", "BIZ-003"},
                {"SVC000008", "report-exporter", "HOST000011", "BIZ-004"}
        };
        for (int s = 0; s < services.length; s++) {
            Object[] row = services[s];
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_ci (ci_id, ci_type, ci_name, reset_epoch, updated_at)
                    VALUES (?, 'SERVICE', ?, ?, ?)
                    """,
                    row[0],
                    row[1],
                    EPOCH,
                    OffsetDateTime.of(2026, 12, 18, s + 1, 0, 0, 0, TZ));
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_service (
                        ci_id, process_name, start_cmd, port, protocol, health_check, host_ci_id, reset_epoch
                    ) VALUES (?, ?, ?, ?, 'TCP', '/health', ?, ?)
                    """,
                    row[0], row[1], "systemctl start " + row[1], 8000 + s, row[2], EPOCH);
        }
    }

    private void seedRelations() {
        OffsetDateTime now = OffsetDateTime.now(TZ);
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
                """,
                EPOCH);
    }

    private void seedDemoControl() {
        jdbc.update(
                """
                INSERT INTO demo_ctl.demo_control (ctrl_id, reset_epoch, t0, paused, reset_status)
                VALUES ('DEFAULT', ?, ?, false, 'SUCCESS')
                """,
                EPOCH,
                OffsetDateTime.of(2026, 12, 1, 0, 0, 0, 0, TZ));
    }
}

