// 工作台与页内 Tabs 定义。招标必演示项 F01–F34 与页内 Tab 的对应关系见
// docs/architecture/05_招标必演示项与真实菜单对照表.md。页内 Tab 通过 ?tab= 参数定位，便于演示时直接打开。
export interface WorkbenchTab {
  key: string;
  label: string;
}

export interface Workbench {
  path: string;
  tabs: WorkbenchTab[];
}

export const WORKBENCHES: Workbench[] = [
  { path: "/service/entry", tabs: [
    { key: "tickets", label: "工单列表" },
    { key: "catalog", label: "服务目录" },
    { key: "flows", label: "流程配置" },
  ] },
  { path: "/service/settings", tabs: [
    { key: "sla", label: "SLA 策略" },
    { key: "mail", label: "邮件渠道" },
  ] },
  { path: "/service/survey", tabs: [
    { key: "design", label: "问卷设计" },
    { key: "triggers", label: "触发规则" },
    { key: "respondents", label: "回访名单" },
  ] },
  { path: "/monitor/alerts", tabs: [
    { key: "overview", label: "告警总览" },
    { key: "analysis", label: "告警分析" },
    { key: "shield", label: "屏蔽规则" },
    { key: "enrich", label: "丰富规则" },
  ] },
  { path: "/monitor/compute", tabs: [
    { key: "overview", label: "实时监控总览" },
    { key: "tasks", label: "采集任务" },
    { key: "policies", label: "监控策略" },
    { key: "metrics", label: "监控指标" },
    { key: "plugins", label: "采集插件" },
  ] },
  { path: "/logs/explore", tabs: [
    { key: "dashboard", label: "日志仪表盘" },
    { key: "clusters", label: "聚类分析" },
  ] },
  { path: "/logs/governance", tabs: [
    { key: "cleaning", label: "清洗规则" },
    { key: "masking", label: "脱敏规则" },
    { key: "storage", label: "存储配置" },
    { key: "alerts", label: "日志告警" },
  ] },
  { path: "/ai/models", tabs: [
    { key: "access", label: "模型接入" },
    { key: "grants", label: "授权管理" },
    { key: "limits", label: "限流策略" },
  ] },
  { path: "/ai/kb", tabs: [] },
  { path: "/ai/agents", tabs: [] },
  { path: "/bi/screens", tabs: [
    { key: "cockpits", label: "演示舱" },
    { key: "templates", label: "大屏模板" },
    { key: "materials", label: "素材库" },
    { key: "sources", label: "大屏数据源" },
  ] },
  { path: "/bi/reports", tabs: [
    { key: "datasets", label: "数据集" },
    { key: "sources", label: "数据源" },
  ] },
  { path: "/gateway", tabs: [
    { key: "permissions", label: "应用与权限" },
    { key: "usage", label: "调用监控" },
  ] },
];

export function findWorkbench(path: string): Workbench | undefined {
  return WORKBENCHES.find((w) => w.path === path);
}
