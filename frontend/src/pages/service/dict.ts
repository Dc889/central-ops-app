// 服务台字典：接口只传编码，中文名在此统一渲染（接口契约 1.6）。
export const TICKET_TYPE: Record<string, string> = { ENTRY: "入场", INCIDENT: "事件", REQUEST: "请求" };
export const TICKET_STATUS: Record<string, string> = {
  DRAFT_INCOMPLETE: "待补充", PENDING_ACCEPT: "待受理", PROCESSING: "处理中", RETURNED: "已退回", SUSPENDED: "已挂起",
  FINISHED: "已结束", CLOSED: "已关闭", WITHDRAWN: "已撤回", TERMINATED: "已终止",
};
export const STAGE_STATUS: Record<string, string> = {
  NOT_STARTED: "未开始", PENDING_ACCEPT: "待受理", PROCESSING: "处理中", RETURNED: "已退回", PASSED: "已通过", CANCELLED: "已取消",
};
export const SOURCE: Record<string, string> = { WEB: "网页", EMAIL: "邮件", ALERT: "告警" };
export const URGENCY: Record<string, string> = { LOW: "低", MEDIUM: "中", HIGH: "高", CRITICAL: "紧急" };
export const FLOW_TYPE: Record<string, string> = { ENTRY: "入场流程", INCIDENT: "事件流程", REQUEST: "请求流程" };
export const ENTRY_TYPE: Record<string, string> = { RESIDENT: "常驻", TEMP: "临时", URGENT: "紧急" };
export const FLOW_STATUS: Record<string, string> = { DRAFT: "草稿", PUBLISHED: "已发布", DISABLED: "已停用" };
export const SLA_STATUS: Record<string, string> = { DRAFT: "草稿", ENABLED: "启用", DISABLED: "停用" };
export const ENABLE_STATUS: Record<string, string> = { ENABLED: "启用", DISABLED: "停用" };
export const CATALOG_STATUS: Record<string, string> = { ONLINE: "上架", OFFLINE: "下架" };
export const CONN_STATUS: Record<string, string> = { UNTESTED: "未测试", SUCCESS: "成功", FAILED: "失败" };
export const SENDER_POLICY: Record<string, string> = { PLATFORM_USER: "仅平台用户", DOMAIN: "指定邮箱域名" };
export const UNIT: Record<string, string> = { MINUTE: "分钟", HOUR: "小时", WORKDAY: "工作日" };
export const SCOPE_MODE: Record<string, string> = { ALL: "不限", INCLUDE: "生效范围", EXCLUDE: "不生效范围" };
export const TRIGGER_EVENT: Record<string, string> = { FINISHED: "工单结束", CLOSED: "工单关闭", TERMINATED: "工单终止" };
export const ANSWER_STATUS: Record<string, string> = { PENDING: "待填写", SUBMITTED: "已提交", EXPIRED: "已过期", INVALID: "已失效" };
export const FOLLOWUP_STATUS: Record<string, string> = { PENDING: "待回访", DONE: "已回访" };
export const RESPONDENT_TYPE: Record<string, string> = { USER: "个人", GROUP: "用户组", TICKET_ROLE: "工单相关人" };
export const TICKET_ROLE: Record<string, string> = { APPLICANT: "申请人", DEPT_HEAD: "申请人部门负责人", BIZ_OWNER: "业务负责人" };
export const GROUP_MODE: Record<string, string> = { ALL: "每人都填", ANY: "任意一人填写" };
export const ACL_TYPE: Record<string, string> = { ALL: "全员", ROLE: "指定角色", GROUP: "指定用户组", USER: "指定个人" };
export const ROLE_NAME: Record<string, string> = { R1: "运维管理员", R2: "合规审核员", R3: "监理", R4: "一线运维工程师", R5: "服务台坐席", R7: "申请人" };
export const MATCH_FIELD: Record<string, string> = { ticket_type: "工单类型", entry_type: "入场类型", biz_level: "业务重要等级", urgency: "紧急程度", source: "来源" };
export const ACTION_NAME: Record<string, string> = {
  A05: "受理", A06: "撤回", A07: "受理", A09: "通过", A10: "通过", A12: "退回", A13: "挂起", A14: "恢复", A15: "放弃办理",
  A16: "重新提交", A19: "改派", A20: "改派", A21: "终止", A22: "确认关闭",
};

export const label = (dict: Record<string, string>, v: string | null | undefined) => (v ? dict[v] ?? v : "—");
export const options = (dict: Record<string, string>) => Object.entries(dict).map(([value, l]) => ({ value, label: l }));
export const dash = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
export function fmtTime(v: string | null | undefined): string {
  if (!v) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(v);
  return m ? m[1] + " " + m[2] : v;
}
export const ABNORMAL_TICKET = new Set(["RETURNED", "SUSPENDED", "TERMINATED"]);
