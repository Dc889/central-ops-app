// 接口只传编码，中文名由前端字典渲染（接口契约 1.6、1.7）。
export const CATEGORY: Record<string, string> = { HOST: "主机", HARDWARE: "硬件健康", CARD: "算力卡" };
export const OBJ_MODEL: Record<string, string> = { HOST: "算力服务器", CARD: "算力卡" };
export const VALUE_TYPE: Record<string, string> = { NUMBER: "数值", STATE: "状态" };
export const PLUGIN_TYPE: Record<string, string> = { AGENT: "采集代理", EXPORTER: "指标导出器", SNMP: "SNMP", BMC: "IPMI 或 Redfish", SCRIPT: "脚本" };
export const PLUGIN_STATUS: Record<string, string> = { UNDEPLOYED: "未部署", DEPLOYED: "已部署", DEPLOY_ERROR: "部署异常", DISABLED: "已停用" };
export const TASK_STATUS: Record<string, string> = { NOT_DISPATCHED: "待下发", DISPATCHING: "下发中", SUCCESS: "成功", PARTIAL: "部分成功", FAILED: "失败", STOPPED: "已停止" };
export const TARGET_DISPATCH: Record<string, string> = { PENDING: "待下发", SUCCESS: "成功", FAILED: "失败" };
export const COLLECT_STATE: Record<string, string> = { NORMAL: "正常", INTERRUPTED: "采集中断", STOPPED: "已停止" };
export const POLICY_TYPE: Record<string, string> = { THRESHOLD: "指标阈值", STATE: "状态异常", NODATA: "无数据" };
export const ENABLE_STATUS: Record<string, string> = { ENABLED: "启用", DISABLED: "停用" };
export const LEVEL: Record<string, string> = { CRITICAL: "紧急", MAJOR: "重要", MINOR: "一般", INFO: "提示" };
export const HANDLE_STATUS: Record<string, string> = { UNCLAIMED: "未认领", CLAIMED: "已认领", HANDLING: "处理中", CLOSED: "已关闭" };
export const RECOVER_STATUS: Record<string, string> = { FIRING: "未恢复", RECOVERED: "已恢复" };
export const CLOSE_REASON: Record<string, string> = { RESOLVED: "已解决", FALSE_ALARM: "误报", DUPLICATE: "重复告警", OTHER: "其他", TICKET_CLOSED: "工单关闭", SHIELD_RECOVERED: "屏蔽期间恢复", SHIELD_IGNORED: "屏蔽到期忽略" };
export const SHIELD_TYPE: Record<string, string> = { TIME: "时间屏蔽", DEPENDENCY: "依赖屏蔽" };
export const SHIELD_STATUS: Record<string, string> = { SCHEDULED: "未开始", ACTIVE: "生效中", ENDED: "已结束", DISABLED: "已停用" };
export const SHIELD_REASON: Record<string, string> = { MAINTAIN: "计划维护", CHANGE: "变更发布", DEBUG: "设备调试", OTHER: "其他" };
export const ON_EXPIRE: Record<string, string> = { RELEASE: "转为活动告警", IGNORE: "保持屏蔽并系统关闭" };
export const OVERWRITE: Record<string, string> = { KEEP: "保留原值", OVERWRITE: "覆盖" };
export const ACTION: Record<string, string> = { ENRICH: "丰富规则", SHIELD: "屏蔽规则", CLAIM: "认领", ASSIGN: "分派", START: "开始处理", TO_TICKET: "转工单", CLOSE: "人工关闭", CONCLUSION: "保存分析结论" };
export const DEVICE_MODELS = ["N1", "N2", "G1", "G2"];

export const label = (dict: Record<string, string>, v: unknown) => (v === null || v === undefined || v === "" ? "—" : dict[String(v)] ?? String(v));
export const dash = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
export function fmtTime(v: unknown): string {
  if (typeof v !== "string" || !v) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(v);
  return m ? m[1] + " " + m[2] : v;
}
export const options = (dict: Record<string, string>) => Object.entries(dict).map(([value, label]) => ({ value, label }));
