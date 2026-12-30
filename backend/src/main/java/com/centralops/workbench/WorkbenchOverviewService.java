package com.centralops.workbench;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** 运维总览：基于 CMDB 实时资产 + 虚构演示告警/工单快照。 */
@Service
public class WorkbenchOverviewService {
    private final JdbcTemplate jdbc;

    public WorkbenchOverviewService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Map<String, Object> overview() {
        List<Map<String, Object>> cis = jdbc.query(
                """
                SELECT c.ci_id, c.ci_type, c.ci_name,
                       COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AS biz_id,
                       b.biz_name,
                       h.run_status,
                       mp.name AS primary_maintainer
                FROM ops.cmdb_ci c
                LEFT JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                LEFT JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                LEFT JOIN ops.cmdb_netdev n ON n.ci_id = c.ci_id AND n.deleted = false
                LEFT JOIN ops.cmdb_service s ON s.ci_id = c.ci_id AND s.deleted = false
                LEFT JOIN ops.v_host_biz svc_biz ON svc_biz.ci_id = s.host_ci_id
                LEFT JOIN ops.cmdb_biz b ON b.biz_id = COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AND b.deleted = false
                LEFT JOIN ops.cmdb_maintainer m ON m.ci_id = c.ci_id AND m.deleted = false
                    AND m.status = 'ACTIVE' AND m.is_primary = true
                LEFT JOIN ops.cmdb_person mp ON mp.person_id = m.person_id AND mp.deleted = false
                WHERE c.deleted = false
                ORDER BY c.ci_id
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("ci_id", rs.getString("ci_id"));
                    row.put("ci_type", rs.getString("ci_type"));
                    row.put("ci_name", rs.getString("ci_name"));
                    row.put("biz_id", rs.getString("biz_id"));
                    row.put("biz_name", rs.getString("biz_name"));
                    row.put("run_status", rs.getString("run_status"));
                    row.put("primary_maintainer", rs.getString("primary_maintainer"));
                    return row;
                });

        List<Map<String, Object>> nodes = new ArrayList<>();
        int hostIndex = 0;
        for (Map<String, Object> ci : cis) {
            if (!"HOST".equals(ci.get("ci_type"))) {
                continue;
            }
            boolean online = "ONLINE".equals(ci.get("run_status"));
            Map<String, Object> node = new LinkedHashMap<>();
            node.put("name", ci.get("ci_name"));
            node.put("business", ci.get("biz_name"));
            node.put("owner", ci.get("primary_maintainer"));
            node.put("online", online);
            node.put("cpu", online ? 28 + hostIndex * 11 % 55 : null);
            node.put("memory", online ? 42 + hostIndex * 9 % 41 : null);
            node.put("gpu", online ? 35 + hostIndex * 13 % 58 : null);
            nodes.add(node);
            hostIndex++;
        }
        List<Map<String, Object>> onlineNodes = nodes.stream().filter(n -> Boolean.TRUE.equals(n.get("online"))).toList();
        Set<String> businesses = new LinkedHashSet<>();
        for (Map<String, Object> n : nodes) {
            if (n.get("business") != null) {
                businesses.add(String.valueOf(n.get("business")));
            }
        }
        long netdev = cis.stream().filter(c -> "NETDEV".equals(c.get("ci_type"))).count();
        long service = cis.stream().filter(c -> "SERVICE".equals(c.get("ci_type"))).count();

        List<Map<String, Object>> assets = List.of(
                measure("业务系统", businesses.size()),
                measure("算力服务器", nodes.size()),
                measure("在线服务器", onlineNodes.size()),
                measure("离线服务器", nodes.size() - onlineNodes.size()),
                measure("网络设备", netdev),
                measure("进程与服务", service));

        List<Map<String, Object>> alertRows = demoAlerts();
        List<Map<String, Object>> ticketRows = demoTickets();
        List<Map<String, Object>> alerts = alertRows.stream()
                .map(r -> activity(String.valueOf(r.get("title")), String.valueOf(r.get("level")), String.valueOf(r.get("time"))))
                .toList();
        List<Map<String, Object>> tickets = ticketRows.stream()
                .map(r -> activity(String.valueOf(r.get("title")), String.valueOf(r.get("level")), String.valueOf(r.get("time"))))
                .toList();
        List<Map<String, Object>> active = alertRows.stream()
                .filter(r -> !"已恢复".equals(r.get("status")))
                .toList();
        List<Map<String, Object>> levels = List.of("严重", "重要", "次要").stream()
                .map(label -> measure(label, active.stream().filter(a -> label.equals(a.get("level"))).count()))
                .toList();

        List<Map<String, Object>> load = new ArrayList<>();
        for (String label : businesses) {
            List<Map<String, Object>> subset = onlineNodes.stream()
                    .filter(n -> label.equals(n.get("business")))
                    .toList();
            int value = 0;
            if (!subset.isEmpty()) {
                double sum = subset.stream().mapToInt(n -> ((Number) n.get("gpu")).intValue()).sum();
                value = (int) Math.round(sum / subset.size());
            }
            load.add(measure(label, value));
        }

        String sla = "97.5%";
        String today = LocalDate.now(ZoneOffset.ofHours(8)).toString();
        long todayTickets = tickets.stream().filter(t -> String.valueOf(t.get("time")).startsWith(today)).count();
        String onlineRate = nodes.isEmpty()
                ? "—"
                : String.format("%.1f%%", onlineNodes.size() * 100.0 / nodes.size());
        List<Map<String, Object>> metrics = List.of(
                metric("资产总数", String.valueOf(cis.size() + businesses.size())),
                metric("节点在线率", onlineRate),
                metric("活动告警", String.valueOf(active.size())),
                metric("今日工单", String.valueOf(todayTickets)),
                metric("SLA 达标率", sla));

        List<Map<String, Object>> trend = demoTrend();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("assets", assets);
        out.put("nodes", nodes);
        out.put("alerts", alerts);
        out.put("tickets", tickets);
        out.put("levels", levels);
        out.put("load", load);
        out.put("metrics", metrics);
        out.put("sla", sla);
        out.put("trend", trend);
        return out;
    }

    private static Map<String, Object> measure(String label, long value) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("label", label);
        m.put("value", value);
        return m;
    }

    private static Map<String, Object> metric(String label, String value) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("label", label);
        m.put("value", value);
        return m;
    }

    private static Map<String, Object> activity(String title, String level, String time) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("title", title);
        m.put("level", level);
        m.put("time", time);
        return m;
    }

    private static List<Map<String, Object>> demoAlerts() {
        String[] titles = {"CPU 利用率超限", "内存利用率超限", "GPU 利用率超限", "显存利用率超限", "磁盘占用率超限", "网络丢包率超限"};
        String[] levels = {"重要", "严重", "次要", "重要", "次要", "次要"};
        String[] status = {"已恢复", "待处理", "处理中", "已恢复", "待处理", "处理中"};
        List<Map<String, Object>> rows = new ArrayList<>();
        for (int i = 0; i < titles.length; i++) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("title", titles[i]);
            row.put("level", levels[i]);
            row.put("status", status[i]);
            row.put("time", "2026-12-29 " + String.format("%02d", 14 - i) + ":15:00");
            rows.add(row);
        }
        return rows;
    }

    private static List<Map<String, Object>> demoTickets() {
        String[] titles = {"节点接入", "推理服务发布", "模型加载", "容量调整", "网络变更", "采集巡检"};
        String[] status = {"处理中", "待审核", "处理中", "已完成", "处理中", "已完成"};
        List<Map<String, Object>> rows = new ArrayList<>();
        for (int i = 0; i < titles.length; i++) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("title", titles[i]);
            row.put("level", status[i]);
            row.put("time", "2026-12-29 " + String.format("%02d", 13 - i) + ":15:00");
            rows.add(row);
        }
        return rows;
    }

    private static List<Map<String, Object>> demoTrend() {
        int[] counts = {17, 21, 15, 24, 18, 13};
        List<Map<String, Object>> rows = new ArrayList<>();
        for (int i = counts.length - 1; i >= 0; i--) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("label", String.format("%02d:15", 14 - i));
            row.put("value", counts[i]);
            rows.add(row);
        }
        return rows;
    }
}
