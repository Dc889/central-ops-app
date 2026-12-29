const scopes = [
  ["R1", "运维管理员", "流程、服务目录、监控与告警规则、接口审批"],
  ["R4", "一线运维工程师", "本组告警、脱敏日志、智能体运行"],
  ["R5", "服务台坐席", "工单受理、告警分派、回访跟进"],
  ["R6", "安全与数据管理员", "日志治理、模型授权、知识库与数据集"],
  ["R8", "只读访客", "公开菜单查看"],
  ["R7", "停用账号", "禁止登录"],
];

export function systemTable(tab, accounts) {
  const users = Object.values(accounts);
  if (tab === "users") return users.map(({ user_id, person_id, name, roles, status }) => ({
    user_id, person_id, name, role: scopes.find(([id]) => id === roles[0])?.[1], status,
  }));
  if (tab === "roles") return scopes.map(([role, name, scope]) => ({
    role, name, scope, count: users.filter(user => user.roles.includes(role)).length,
  }));
  if (tab === "audit") return audit;
  return null;
}

const audit = [
  ["10:42:06", "李明", "监控告警", "确认告警", "gpu-b05", "成功"],
  ["10:31:24", "何静", "服务台", "受理工单", "智能文档处理", "成功"],
  ["10:18:52", "高远", "日志中心", "更新清洗规则", "堡垒机登录日志", "成功"],
  ["09:55:13", "访客甲", "资产中心", "查看配置项", "gpu-a01", "拒绝"],
  ["09:43:21", "陈启明", "平台管理", "核准权限", "智能客服推理", "成功"],
  ["09:27:38", "孙悦", "资产中心", "查看配置项", "gpu-b01", "成功"],
].map(([time, operator, module, action, object, result], i) => ({
  id: "AUD-" + (101 + i), time: "2026-12-29 " + time, operator, module, action, object, result, address: "10.10.8." + (20 + i),
}));