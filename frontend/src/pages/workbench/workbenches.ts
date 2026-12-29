// 工作台与页内 Tabs 定义。招标必演示项 F01–F34 与页内 Tab 的对应关系见
// docs/architecture/05_招标必演示项与真实菜单对照表.md。页内 Tab 通过 ?tab= 参数定位，便于演示时直接打开。
export interface WorkbenchTab {
  key: string;
  label: string;
  /** 列表列头；尚未接入数据时按正式列表样式展示列头与空状态。 */
  columns: string[];
}

export interface Workbench {
  path: string;
  tabs: WorkbenchTab[];
  /** 无页内 Tab 的工作台使用的列表列头。 */
  columns?: string[];
}

export const WORKBENCHES: Workbench[] = [
  { path: "/service/entry", tabs: [
    { key: "tickets", label: "工单列表", columns: ["工单编号", "服务项", "申请人", "当前阶段", "工单状态", "提交时间", "更新时间"] },
    { key: "catalog", label: "服务目录", columns: ["目录编号", "服务项名称", "所属分类", "绑定流程", "SLA 策略", "上架状态", "更新时间"] },
    { key: "flows", label: "流程配置", columns: ["流程编号", "流程名称", "入场类型", "阶段数", "版本", "状态", "更新时间"] },
  ] },
  { path: "/service/settings", tabs: [
    { key: "sla", label: "SLA 策略", columns: ["策略编号", "策略名称", "适用流程", "服务时间", "响应时限", "解决时限", "状态"] },
    { key: "mail", label: "邮件渠道", columns: ["渠道编号", "渠道名称", "收件邮箱", "绑定流程", "最近测试结果", "状态"] },
  ] },
  { path: "/service/survey", tabs: [
    { key: "design", label: "问卷设计", columns: ["问卷编号", "问卷名称", "评价维度", "评分范围", "有效期", "状态", "更新时间"] },
    { key: "triggers", label: "触发规则", columns: ["规则编号", "规则名称", "触发时机", "生效范围", "延迟发送", "抽样比例", "状态"] },
    { key: "respondents", label: "回访名单", columns: ["方案编号", "方案名称", "填写人", "填写方式", "关联问卷", "状态"] },
  ] },
  { path: "/monitor/alerts", tabs: [
    { key: "overview", label: "告警总览", columns: ["告警编号", "告警名称", "级别", "告警对象", "所属业务", "责任人", "状态", "发生时间"] },
    { key: "analysis", label: "告警分析", columns: ["统计维度", "告警总数", "严重", "重要", "次要", "已恢复", "平均恢复时长"] },
    { key: "shield", label: "屏蔽规则", columns: ["规则编号", "规则名称", "屏蔽类型", "屏蔽对象", "生效时段", "状态", "更新时间"] },
    { key: "enrich", label: "丰富规则", columns: ["规则编号", "规则名称", "匹配条件", "补充字段", "优先级", "状态", "更新时间"] },
  ] },
  { path: "/monitor/compute", tabs: [
    { key: "tasks", label: "采集任务", columns: ["任务编号", "任务名称", "采集插件", "对象模型", "采集对象数", "采集周期", "状态"] },
    { key: "policies", label: "监控策略", columns: ["策略编号", "策略名称", "监控指标", "触发条件", "告警级别", "绑定任务", "状态"] },
    { key: "metrics", label: "监控指标", columns: ["指标标识", "指标名称", "对象模型", "单位", "来源", "更新时间"] },
    { key: "plugins", label: "采集插件", columns: ["插件编号", "插件名称", "适用型号", "指标映射数", "版本", "状态", "更新时间"] },
  ] },
  { path: "/logs/explore", tabs: [
    { key: "dashboard", label: "日志仪表盘", columns: ["仪表盘编号", "仪表盘名称", "图表数", "创建人", "更新时间"] },
    { key: "clusters", label: "聚类分析", columns: ["规则编号", "规则名称", "日志类型", "聚类方式", "相似度", "最近执行时间", "状态"] },
  ] },
  { path: "/logs/governance", tabs: [
    { key: "cleaning", label: "清洗规则", columns: ["规则编号", "规则名称", "日志类型", "解析方式", "优先级", "状态", "更新时间"] },
    { key: "masking", label: "脱敏规则", columns: ["规则编号", "规则名称", "日志类型", "脱敏字段", "脱敏方式", "生效时机", "状态"] },
    { key: "storage", label: "存储配置", columns: ["配置项", "集群", "策略", "状态", "更新时间"] },
    { key: "alerts", label: "日志告警", columns: ["规则编号", "规则名称", "日志类型", "规则类型", "告警级别", "状态", "更新时间"] },
  ] },
  { path: "/ai/models", tabs: [
    { key: "access", label: "模型接入", columns: ["模型编号", "模型名称", "接入方式", "适配器", "连通状态", "更新时间"] },
    { key: "grants", label: "授权管理", columns: ["授权编号", "应用", "模型", "授权对象", "授权状态", "生效时间"] },
    { key: "limits", label: "限流策略", columns: ["策略编号", "策略名称", "限流维度", "限制对象", "阈值", "超限措施", "状态"] },
  ] },
  { path: "/ai/kb", tabs: [], columns: ["知识库编号", "知识库名称", "检索方式", "文档数", "可读范围", "更新时间"] },
  { path: "/ai/agents", tabs: [], columns: ["智能体编号", "智能体名称", "所属应用", "绑定模型", "版本", "发布状态", "更新时间"] },
  { path: "/bi/screens", tabs: [
    { key: "cockpits", label: "演示舱", columns: ["演示舱编号", "演示舱名称", "包含大屏数", "轮播间隔", "授权对象", "更新时间"] },
    { key: "templates", label: "大屏模板", columns: ["模板编号", "模板名称", "组件数", "创建人", "更新时间"] },
    { key: "materials", label: "素材库", columns: ["素材编号", "素材名称", "素材类型", "文件大小", "上传人", "上传时间"] },
    { key: "sources", label: "大屏数据源", columns: ["数据源编号", "数据源名称", "数据源类型", "连接状态", "更新时间"] },
  ] },
  { path: "/bi/reports", tabs: [
    { key: "datasets", label: "数据集", columns: ["数据集编号", "数据集名称", "数据源", "字段数", "创建人", "更新时间"] },
    { key: "sources", label: "数据源", columns: ["数据源编号", "数据源名称", "数据源类型", "连接状态", "创建人", "更新时间"] },
  ] },
  { path: "/gateway", tabs: [
    { key: "permissions", label: "应用与权限", columns: ["申请编号", "应用", "接口名称", "权限等级", "申请人", "审批状态", "提交时间"] },
    { key: "usage", label: "调用监控", columns: ["统计对象", "请求总次数", "错误请求次数", "平均响应时间", "可用率"] },
  ] },
];

export function findWorkbench(path: string): Workbench | undefined {
  return WORKBENCHES.find((w) => w.path === path);
}
