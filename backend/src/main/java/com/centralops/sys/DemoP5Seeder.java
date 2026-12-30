package com.centralops.sys;

import com.centralops.common.JsonSupport;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** P5 大屏 / 报表 / 网关演示种子：主键幂等补齐。 */
@Component
public class DemoP5Seeder {
    private static final Logger LOG = LoggerFactory.getLogger(DemoP5Seeder.class);
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);

    private final JdbcTemplate jdbc;
    private final JsonSupport json;

    public DemoP5Seeder(JdbcTemplate jdbc, JsonSupport json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Transactional
    public void ensureP5Seed(int epoch) {
        LOG.info("Ensuring P5 demo seed data");
        OffsetDateTime t = OffsetDateTime.now(TZ).minusHours(1);
        seedGwApps(epoch, t);
        seedGwCatalog(epoch, t);
        seedVis(epoch, t);
        seedRpt(epoch, t);
        seedSequences();
        LOG.info("P5 demo seed data ready");
    }

    private void seedGwApps(int epoch, OffsetDateTime t) {
        Object[][] apps = {
            {"GWAPP000001", "值班助手", "duty-assistant", "admin01", "BIZ-001", 50},
            {"GWAPP000002", "运维门户", "ops-portal", "sec01", "BIZ-002", 20},
            {"GWAPP000003", "网关验收应用", "gateway-check", "admin01", null, 100}
        };
        for (Object[] a : apps) {
            jdbc.update(
                    """
                    INSERT INTO ops.gw_app (
                      app_id, app_name, space_id, owner_user_id, biz_id, status,
                      app_code, rate_limit, ip_allowlist, reset_epoch, created_at, updated_at)
                    VALUES (?, ?, 'SPACE-001', ?, ?, 'ACTIVE', ?, ?, '[]'::jsonb, ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    a[0], a[1], a[3], a[4], a[2], a[5], epoch, t, t);
            jdbc.update(
                    """
                    INSERT INTO ops.gw_app_member (app_id, user_id, member_role, reset_epoch, created_at, updated_at)
                    VALUES (?, ?, 'OWNER', ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    a[0], a[3], epoch, t, t);
        }
        Object[][] members = {
            {"GWAPP000001", "ops01"}, {"GWAPP000001", "sec01"},
            {"GWAPP000002", "admin01"},
            {"GWAPP000003", "ops01"}
        };
        for (Object[] m : members) {
            jdbc.update(
                    """
                    INSERT INTO ops.gw_app_member (app_id, user_id, member_role, reset_epoch, created_at, updated_at)
                    VALUES (?, ?, 'MEMBER', ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    m[0], m[1], epoch, t, t);
        }
    }

    private void seedGwCatalog(int epoch, OffsetDateTime t) {
        Object[][] comps = {
            {"CMDB", "配置管理", "http://127.0.0.1:18080"},
            {"MON", "监控告警", "http://127.0.0.1:18080"},
            {"SVC", "服务工单", "http://127.0.0.1:18080"},
            {"VERIFY", "验证服务", "http://127.0.0.1:18080"}
        };
        for (Object[] c : comps) {
            jdbc.update(
                    """
                    INSERT INTO ops.gw_component (component_id, component_name, upstream_url, reset_epoch, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    c[0], c[1], c[2], epoch, t, t);
        }
        Object[][] apis = {
            {"API-M10-012", "查询主机信息", "CMDB", "/open/hosts", "APPLY", "biz_id"},
            {"API-M10-013", "查询人员信息", "CMDB", "/open/persons", "HIGH", "biz_id"},
            {"API-M10-019", "查询主机详情", "CMDB", "/open/hosts/detail", "APPLY", "biz_id"},
            {"API-M10-020", "查询业务系统列表", "CMDB", "/open/businesses", "APPLY", "biz_id"},
            {"API-M10-014", "查询告警列表", "MON", "/open/alerts", "APPLY", "biz_id"},
            {"API-M10-021", "查询告警详情", "MON", "/open/alerts/detail", "APPLY", "biz_id"},
            {"API-M10-022", "查询最新指标", "MON", "/open/metrics/latest", "APPLY", "biz_id"},
            {"API-M10-023", "查询活动告警数", "MON", "/open/alerts/count", "APPLY", "biz_id"},
            {"API-M10-015", "查询工单列表", "SVC", "/open/tickets", "APPLY", "biz_id"},
            {"API-M10-024", "查询工单详情", "SVC", "/open/tickets/detail", "HIGH", "biz_id"},
            {"API-M10-025", "查询目录申请量", "SVC", "/open/catalog/count", "APPLY", "biz_id"},
            {"API-M10-026", "查询满意度", "SVC", "/open/quality", "APPLY", "biz_id"},
            {"API-M10-027", "连通检测", "VERIFY", "/open/ping", "PUBLIC", null},
            {"API-M10-028", "验收专用接口", "VERIFY", "/open/acceptance", "APPLY", null},
            {"API-M10-029", "查询服务时间", "VERIFY", "/open/time", "APPLY", null}
        };
        for (Object[] a : apis) {
            jdbc.update(
                    """
                    INSERT INTO ops.gw_api (
                      api_id, component_id, api_name, method, path, biz_param, perm_level, reset_epoch, created_at, updated_at)
                    VALUES (?, ?, ?, 'GET', ?, ?, ?, ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    a[0], a[2], a[1], a[3], a[5], a[4], epoch, t, t);
        }
    }

    private void seedVis(int epoch, OffsetDateTime t) {
        jdbc.update(
                """
                INSERT INTO ops.vis_datasource (
                  source_id, conn_status, last_test_at, cache_sec, name, source_type, host, port, database,
                  username, secret, logic_key, reset_epoch, created_by, created_at, updated_at)
                VALUES ('VS000001', 'SUCCESS', ?, 2, '告警统计库', 'MYSQL', '10.10.8.30', 3306, 'ops',
                  'readonly', 'demo', 'alert_stats', ?, 'sec01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                t, epoch, t, t);
        jdbc.update(
                """
                INSERT INTO ops.vis_datasource (
                  source_id, conn_status, last_test_at, cache_sec, name, source_type, url, method, headers, data_path,
                  logic_key, reset_epoch, created_by, created_at, updated_at)
                VALUES ('VS000002', 'SUCCESS', ?, 2, '主机负载接口', 'API', 'http://10.10.8.30:8080/api/hosts', 'GET',
                  '{}'::jsonb, 'rows', 'host_load', ?, 'sec01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                t, epoch, t, t);
        jdbc.update(
                """
                INSERT INTO ops.vis_datasource (
                  source_id, conn_status, last_test_at, cache_sec, name, source_type, host, port, database,
                  username, secret, logic_key, reset_epoch, created_by, created_at, updated_at)
                VALUES ('VS000003', 'SUCCESS', ?, 2, '机房温度时序库', 'INFLUXDB', '10.10.8.30', 8086, 'demobucket',
                  'demoorg', 'demo', 'temperature', ?, 'sec01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                t, epoch, t, t);

        jdbc.update(
                """
                INSERT INTO ops.vis_template (
                  template_id, template_version, name, width, height, category, background, widgets, status,
                  reset_epoch, created_by, created_at, updated_at)
                VALUES ('VT000001', 1, '算力运行总览', 1920, 1080, '算力运行', '{"color":"#0b1728"}'::jsonb,
                  '[]'::jsonb, 'PUBLISHED', ?, 'admin01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t, t);
        jdbc.update(
                """
                INSERT INTO ops.vis_template (
                  template_id, template_version, name, width, height, category, background, widgets, status,
                  reset_epoch, created_by, created_at, updated_at)
                VALUES ('VT000002', 1, '对账总览', 1920, 1080, '运行对账', '{"color":"#0b1728"}'::jsonb,
                  '[]'::jsonb, 'PUBLISHED', ?, 'admin01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t, t);
        jdbc.update(
                """
                INSERT INTO ops.vis_template (
                  template_id, template_version, name, width, height, category, background, widgets, status,
                  reset_epoch, created_by, created_at, updated_at)
                VALUES ('VT000003', 1, '服务质量总览', 1920, 1080, '服务质量', '{"color":"#0b1728"}'::jsonb,
                  '[]'::jsonb, 'PUBLISHED', ?, 'admin01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t, t);
        jdbc.update(
                """
                INSERT INTO ops.vis_template (
                  template_id, template_version, name, width, height, category, background, widgets, status,
                  reset_epoch, created_by, created_at, updated_at)
                VALUES ('VT000004', 1, '值班简报草稿', 1920, 1080, '算力运行', '{"color":"#0b1728"}'::jsonb,
                  '[]'::jsonb, 'DRAFT', ?, 'admin01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t, t);

        for (int i = 1; i <= 3; i++) {
            String sid = "SC00000" + i;
            String tid = "VT00000" + i;
            String name = switch (i) {
                case 1 -> "算力运行总览";
                case 2 -> "对账总览";
                default -> "服务质量总览";
            };
            jdbc.update(
                    """
                    INSERT INTO ops.vis_screen (
                      screen_id, name, template_id, source_template_version, snapshot, bindings, status,
                      reset_epoch, created_by, created_at, updated_at)
                    VALUES (?, ?, ?, 1, '{"width":1920,"height":1080,"background":{"color":"#0b1728"},"widgets":[]}'::jsonb,
                      '[]'::jsonb, 'READY', ?, 'admin01', ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    sid, name, tid, epoch, t, t);
        }

        jdbc.update(
                """
                INSERT INTO ops.vis_cockpit (
                  cockpit_id, name, layout, interval_sec, transition, reset_epoch, created_by, created_at, updated_at)
                VALUES ('CK000001', '运维值班演示舱', 'SINGLE', 10, 'FADE', ?, 'admin01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t, t);
        for (int i = 1; i <= 3; i++) {
            jdbc.update(
                    """
                    INSERT INTO ops.vis_cockpit_item (cockpit_id, seq, screen_id, reset_epoch, created_at, updated_at)
                    VALUES ('CK000001', ?, ?, ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    i, "SC00000" + i, epoch, t, t);
        }
        String[] users = {"admin01", "sec01", "desk01", "ops01"};
        for (int i = 0; i < users.length; i++) {
            jdbc.update(
                    """
                    INSERT INTO ops.vis_cockpit_grant (
                      grant_id, cockpit_id, subject_type, subject_id, status, reset_epoch, created_at, updated_at)
                    VALUES (?, 'CK000001', 'USER', ?, 'ACTIVE', ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    "CG00000" + (i + 1), users[i], epoch, t, t);
        }
    }

    private void seedRpt(int epoch, OffsetDateTime t) {
        Object[][] drivers = {
            {"RS000001", "告警业务库", "MYSQL", 3306, "com.mysql.cj.jdbc.Driver"},
            {"RS000003", "运维分析库", "DORIS", 9030, "com.mysql.cj.jdbc.Driver"},
            {"RS000004", "资源台账库", "ORACLE", 1521, "oracle.jdbc.OracleDriver"},
            {"RS000005", "历史归档库", "HIVE", 10000, "org.apache.hive.jdbc.HiveDriver"}
        };
        for (Object[] d : drivers) {
            jdbc.update(
                    """
                    INSERT INTO ops.rpt_datasource (
                      source_id, conn_status, last_test_at, source_type, conn_name, description, host, port,
                      username, password, db_name, driver, jdbc_params, auth_mode, enabled,
                      reset_epoch, created_by, created_at, updated_at)
                    VALUES (?, 'SUCCESS', ?, ?, ?, '', '10.10.8.30', ?, 'readonly', 'demo', 'ops', ?, '{}'::jsonb,
                      ?, true, ?, 'sec01', ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    d[0], t, d[2], d[1], d[3], d[4],
                    "HIVE".equals(d[2]) ? "LDAP" : null,
                    epoch, t, t);
        }
        jdbc.update(
                """
                INSERT INTO ops.rpt_folder (folder_id, parent_id, name, reset_epoch, created_by, created_at, updated_at)
                VALUES ('RF000001', NULL, '运维月报', ?, 'sec01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t, t);
        jdbc.update(
                """
                INSERT INTO ops.rpt_folder (folder_id, parent_id, name, reset_epoch, created_by, created_at, updated_at)
                VALUES ('RF000002', NULL, '资源分析', ?, 'sec01', ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t, t);
        Object[][] datasets = {
            {"DS000001", "跨模块对账", "RS000001", "RF000001", "demo_alert", "sec01"},
            {"DS000002", "业务服务工单统计", "RS000003", "RF000001", "service_ticket", "admin01"},
            {"DS000003", "主机资源利用率", "RS000004", "RF000002", "host_resource", "sec01"}
        };
        for (Object[] d : datasets) {
            int inserted = jdbc.update(
                    """
                    INSERT INTO ops.rpt_dataset (
                      dataset_id, source_id, folder_id, table_name, name, mode, filters, calc,
                      reset_epoch, created_by, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 'TABLE', '[]'::jsonb, '[]'::jsonb, ?, ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """,
                    d[0], d[2], d[3], d[4], d[1], epoch, d[5], t, t);
            if (inserted == 1) {
                List<Map<String, Object>> fields = List.of(
                        Map.of("field_key", "id", "alias", "编号", "field_role", "DIM", "field_type", "INTEGER", "hidden", false, "sort_no", 1),
                        Map.of("field_key", "biz_id", "alias", "业务编号", "field_role", "DIM", "field_type", "STRING", "hidden", false, "sort_no", 2));
                int sort = 1;
                for (Map<String, Object> f : fields) {
                    jdbc.update(
                            """
                            INSERT INTO ops.rpt_dataset_field (
                              dataset_id, field_key, alias, field_role, field_type, hidden, sort_no, reset_epoch, created_at, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT DO NOTHING
                            """,
                            d[0], f.get("field_key"), f.get("alias"), f.get("field_role"), f.get("field_type"),
                            f.get("hidden"), sort++, epoch, t, t);
                }
            }
        }
    }

    private void seedSequences() {
        Object[][] seqs = {
            {"vis_source", 100}, {"rpt_source", 100}, {"vis_asset", 100}, {"vis_template", 100},
            {"vis_screen", 100}, {"vis_cockpit", 100}, {"vis_grant", 100}, {"rpt_folder", 100},
            {"rpt_dataset", 100}, {"file_table", 100}, {"gw_app", 100}, {"gw_request", 100},
            {"gw_grant", 100}, {"app_cred", 100}, {"test_conn", 100}
        };
        for (Object[] s : seqs) {
            jdbc.update(
                    """
                    INSERT INTO ops.sys_sequence (seq_key, next_val, reset_epoch)
                    VALUES (?, ?, 1)
                    ON CONFLICT (seq_key) DO UPDATE SET next_val = GREATEST(ops.sys_sequence.next_val, EXCLUDED.next_val)
                    """,
                    s[0], s[1]);
        }
    }

}
