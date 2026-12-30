package com.centralops.sys;

import com.centralops.common.UserPrincipal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 侧边栏菜单按 1.7.2 与 mock/server.mjs 对齐：7 大业务域、叶子入口不超过 16。 */
public final class MenuCatalog {
    private static final Set<String> CMDB_READ = Set.of("R1", "R4", "R5", "R6");

    private MenuCatalog() {}

    public static boolean canReadCmdb(UserPrincipal user) {
        return user.roles().stream().anyMatch(CMDB_READ::contains);
    }

    public static List<Map<String, Object>> menusFor(UserPrincipal user) {
        boolean canCmdb = canReadCmdb(user);
        List<Map<String, Object>> menus = new ArrayList<>();
        menus.add(leaf("overview", "运维总览", "/overview"));
        List<Map<String, Object>> assetChildren = new ArrayList<>();
        if (canCmdb) {
            assetChildren.add(leaf("cmdb", "CMDB 台账", "/cmdb"));
        }
        if (!assetChildren.isEmpty()) {
            menus.add(group("asset", "资产中心", assetChildren));
        }
        menus.add(group("service", "服务台", List.of(
                leaf("svc-entry", "入场工单", "/service/entry"),
                leaf("svc-settings", "服务台配置", "/service/settings"),
                leaf("svc-survey", "满意度回访", "/service/survey"))));
        menus.add(group("monitor", "监控告警", List.of(
                leaf("mon-alerts", "告警中心", "/monitor/alerts"),
                leaf("mon-compute", "算力监控", "/monitor/compute"))));
        menus.add(group("logs", "日志中心", List.of(
                leaf("log-explore", "日志检索与看板", "/logs/explore"),
                leaf("log-governance", "日志治理", "/logs/governance"))));
        menus.add(group("ai", "AI 中心", List.of(
                leaf("ai-models", "模型服务", "/ai/models"),
                leaf("ai-kb", "知识库", "/ai/kb"),
                leaf("ai-agents", "智能体", "/ai/agents"))));
        menus.add(group("insight", "数据洞察", List.of(
                leaf("bi-screens", "数据大屏", "/bi/screens"),
                leaf("bi-reports", "自助报表", "/bi/reports"))));
        menus.add(group("platform", "平台管理", List.of(
                leaf("gw-manage", "API 网关", "/gateway"),
                leaf("sys-access", "系统与权限", "/system"))));
        return menus;
    }

    public static List<String> permsFor(UserPrincipal user) {
        return canReadCmdb(user) ? List.of("cmdb:read") : List.of();
    }

    private static Map<String, Object> leaf(String key, String label, String path) {
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("key", key);
        node.put("label", label);
        node.put("path", path);
        return node;
    }

    private static Map<String, Object> group(String key, String label, List<Map<String, Object>> children) {
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("key", key);
        node.put("label", label);
        node.put("children", children);
        return node;
    }
}
