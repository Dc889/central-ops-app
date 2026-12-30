// P3 服务主线模拟数据与接口：F01 入场流程、统一工单中心、F02 SLA、F03 邮件渠道、F04 服务目录、F24–F26 满意度回访。
// 路径、入参、出参与错误码按 docs/architecture/03_前后端接口协议与后端函数清单.md 第 4 章、第 9 章。数据全部为虚构演示数据。

const T = (hm) => "2026-12-29T" + hm + ".000+08:00";

const ENTRY_STAGES = [
  { stage_kind: "BG_CHECK", stage_name: "背景核查", seq: 1, handler_type: "ROLE", handler_ref: "R2", approve_mode: "SINGLE", handlers: [] },
  { stage_kind: "INTERVIEW", stage_name: "面试", seq: 2, handler_type: "SPONSOR", handler_ref: null, approve_mode: "SINGLE", handlers: [] },
  { stage_kind: "TRAINING", stage_name: "安全培训", seq: 3, handler_type: "USER", handler_ref: "train01", approve_mode: "SINGLE", handlers: [] },
  { stage_kind: "ENTRY_CHECK", stage_name: "入场", seq: 4, handler_type: "ROLE", handler_ref: "R3", approve_mode: "SINGLE", handlers: [] },
];
const ENTRY_MATERIALS = [
  { material_def_id: "MD01", name: "身份证明", required_stage: "BG_CHECK", required: true, check_timing: "ON_SUBMIT" },
  { material_def_id: "MD02", name: "背景核查授权书", required_stage: "BG_CHECK", required: true, check_timing: "ON_SUBMIT" },
  { material_def_id: "MD03", name: "无犯罪记录证明", required_stage: "BG_CHECK", required: true, check_timing: "ON_SUBMIT" },
  { material_def_id: "MD04", name: "学历证明", required_stage: "ENTRY_CHECK", required: true, check_timing: "ON_PASS" },
  { material_def_id: "MD05", name: "保密承诺书", required_stage: "ENTRY_CHECK", required: true, check_timing: "ON_PASS" },
  { material_def_id: "MD06", name: "体检报告", required_stage: "ENTRY_CHECK", required: false, check_timing: "ON_PASS" },
];
const REQUEST_STAGES = [
  { stage_kind: "ACCEPT", stage_name: "受理", seq: 1, handler_type: "ROLE", handler_ref: "R5", approve_mode: "SINGLE", handlers: [] },
  { stage_kind: "HANDLE", stage_name: "办理", seq: 2, handler_type: "INHERIT", handler_ref: null, approve_mode: "SINGLE", handlers: [] },
  { stage_kind: "APPLICANT_CLOSE", stage_name: "确认关闭", seq: 3, handler_type: "APPLICANT", handler_ref: null, approve_mode: "SINGLE", handlers: [] },
];

// 阶段候选人：入场各阶段由具备办理资格的账号组成，事件与请求由服务台坐席和运维人员组成。
const STAGE_POOL = {
  BG_CHECK: ["admin01", "desk01"],
  INTERVIEW: ["admin01", "ops01"],
  TRAINING: ["admin01", "ops03"],
  ENTRY_CHECK: ["admin01", "desk01"],
  EXTRA: ["admin01"],
  ACCEPT: ["desk01", "ops01", "admin01"],
  HANDLE: ["desk01", "ops01", "admin01"],
  APPLICANT_CLOSE: [],
};

const PERSONS = [
  { person_id: "P000102", name: "周宁", sponsor_user_id: "admin01" },
  { person_id: "P000103", name: "吴桐", sponsor_user_id: "admin01" },
  { person_id: "P000104", name: "郑岚", sponsor_user_id: "ops01" },
  { person_id: "P000105", name: "冯川", sponsor_user_id: "ops03" },
  { person_id: "P000106", name: "蒋黎", sponsor_user_id: "admin01" },
];
const PERSON_ACCOUNT = { P000102: "apply01" };
const EXTRA_NAMES = { apply01: "许安", admin02: "沈舟", train01: "唐宁", sponsor01: "顾言", audit01: "苏晴", audit02: "陆晨", super01: "韩松" };

export function createP3Store() {
  const flows = [
    { flow_id: "FL000001", flow_name: "常驻人员入场流程", flow_type: "ENTRY", entry_type: "RESIDENT", current_flow_version: 1, is_builtin: false, status: "PUBLISHED", row_version: 2, updated_at: T("09:10:00"), draft_version: null, stages: ENTRY_STAGES, materials: ENTRY_MATERIALS },
    { flow_id: "FL000002", flow_name: "临时人员入场流程", flow_type: "ENTRY", entry_type: "TEMP", current_flow_version: 1, is_builtin: false, status: "PUBLISHED", row_version: 2, updated_at: T("09:20:00"), draft_version: null, stages: ENTRY_STAGES, materials: ENTRY_MATERIALS },
    { flow_id: "FL000003", flow_name: "紧急入场流程", flow_type: "ENTRY", entry_type: "URGENT", current_flow_version: 0, is_builtin: false, status: "DRAFT", row_version: 1, updated_at: T("09:30:00"), draft_version: 1, stages: ENTRY_STAGES, materials: ENTRY_MATERIALS },
    { flow_id: "FL900001", flow_name: "事件处理流程", flow_type: "INCIDENT", entry_type: null, current_flow_version: 1, is_builtin: true, status: "PUBLISHED", row_version: 1, updated_at: T("08:00:00"), draft_version: null, stages: REQUEST_STAGES, materials: [] },
    { flow_id: "FL900002", flow_name: "服务请求流程", flow_type: "REQUEST", entry_type: null, current_flow_version: 1, is_builtin: true, status: "PUBLISHED", row_version: 1, updated_at: T("08:00:00"), draft_version: null, stages: REQUEST_STAGES, materials: [] },
  ];
  const slas = [
    { sla_id: "SLA000001", sla_name: "核心业务入场服务", status: "ENABLED", flow_ids: ["FL000001"], priority: 10,
      match_rules: { logic: "AND", conditions: [{ field: "biz_level", op: "EQ", value: "L1" }] },
      response_target: { value: 2, unit: "HOUR" }, resolve_target: { value: 24, unit: "HOUR" },
      start_cond: { response: "SUBMITTED", resolve: "SUBMITTED" }, cancel_cond: "CANCEL_ON_ABORT", pause_cond: "SUSPEND_RETURN",
      stop_cond: { response: "STAGE_ACCEPTED", resolve: "FINISHED" }, reset_cond: {},
      calendar: { work_hours: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }], use_holiday: true },
      escalation: [{ pct: 80, target: "HANDLER" }], current_snapshot_id: "SLAS000001", response_rate: 0.96, resolve_rate: 0.92, holiday_warning: null, row_version: 2, updated_at: T("09:40:00") },
    { sla_id: "SLA000002", sla_name: "一般业务入场服务", status: "ENABLED", flow_ids: ["FL000001", "FL000002"], priority: 50,
      match_rules: { logic: "AND", conditions: [] },
      response_target: { value: 4, unit: "HOUR" }, resolve_target: { value: 3, unit: "WORKDAY" },
      start_cond: { response: "SUBMITTED", resolve: "SUBMITTED" }, cancel_cond: "CANCEL_ON_ABORT", pause_cond: "SUSPEND_RETURN",
      stop_cond: { response: "STAGE_ACCEPTED", resolve: "FINISHED" }, reset_cond: {},
      calendar: { work_hours: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }], use_holiday: false },
      escalation: [], current_snapshot_id: "SLAS000002", response_rate: 0.9, resolve_rate: 0.88, holiday_warning: null, row_version: 1, updated_at: T("09:45:00") },
    { sla_id: "SLA000003", sla_name: "紧急服务请求", status: "ENABLED", flow_ids: ["FL900002"], priority: 1,
      match_rules: { logic: "AND", conditions: [{ field: "urgency", op: "EQ", value: "CRITICAL" }] },
      response_target: { value: 30, unit: "MINUTE" }, resolve_target: { value: 2, unit: "HOUR" },
      start_cond: { response: "SUBMITTED", resolve: "SUBMITTED" }, cancel_cond: "CANCEL_ON_ABORT", pause_cond: "SUSPEND_RETURN",
      stop_cond: { response: "STAGE_ACCEPTED", resolve: "FINISHED" }, reset_cond: {},
      calendar: { work_hours: "ALL_DAY", use_holiday: false },
      escalation: [], current_snapshot_id: "SLAS000003", response_rate: 1, resolve_rate: 0.95, holiday_warning: null, row_version: 1, updated_at: T("09:50:00") },
    { sla_id: "SLA000004", sla_name: "临时入场服务", status: "DRAFT", flow_ids: [], priority: 80,
      match_rules: { logic: "AND", conditions: [] },
      response_target: { value: 8, unit: "HOUR" }, resolve_target: { value: 5, unit: "WORKDAY" },
      start_cond: { response: "SUBMITTED", resolve: "FIRST_ACCEPTED" }, cancel_cond: "CANCEL_ON_ABORT", pause_cond: "SUSPEND_RETURN",
      stop_cond: { response: "STAGE_ACCEPTED", resolve: "CLOSED" }, reset_cond: {},
      calendar: { work_hours: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }], use_holiday: false },
      escalation: [], current_snapshot_id: null, response_rate: null, resolve_rate: null, holiday_warning: null, row_version: 1, updated_at: T("10:00:00") },
  ];
  const catalogs = [
    { catalog_id: "CAT000001", parent_id: null, node_type: "CATEGORY", name: "人员入场", template_id: null, flow_id: null, sla_id: null, biz_scope: [], acl: [{ subject_type: "ALL", subject_id: null }], status: "ONLINE", sort_no: 1, description: null, icon: null, row_version: 1, updated_at: T("10:10:00") },
    { catalog_id: "CAT000002", parent_id: "CAT000001", node_type: "ITEM", name: "核心系统驻场入场", template_id: "TPL01", flow_id: "FL000001", sla_id: "SLA000001", biz_scope: ["BIZ-001"], acl: [{ subject_type: "GROUP", subject_id: "GRP-APPLICANT" }], status: "ONLINE", sort_no: 1, description: "核心业务系统驻场人员入场申请", icon: null, row_version: 2, updated_at: T("10:12:00") },
    { catalog_id: "CAT000003", parent_id: "CAT000001", node_type: "ITEM", name: "临时人员入场", template_id: "TPL02", flow_id: "FL000002", sla_id: "SLA000002", biz_scope: [], acl: [{ subject_type: "ALL", subject_id: null }], status: "ONLINE", sort_no: 2, description: "短期驻场人员入场申请", icon: null, row_version: 1, updated_at: T("10:14:00") },
    { catalog_id: "CAT000004", parent_id: null, node_type: "CATEGORY", name: "服务请求", template_id: null, flow_id: null, sla_id: null, biz_scope: [], acl: [{ subject_type: "ALL", subject_id: null }], status: "ONLINE", sort_no: 2, description: null, icon: null, row_version: 1, updated_at: T("10:16:00") },
    { catalog_id: "CAT000005", parent_id: "CAT000004", node_type: "ITEM", name: "账号权限申请", template_id: null, flow_id: "FL900002", sla_id: "SLA000003", biz_scope: [], acl: [{ subject_type: "ALL", subject_id: null }], status: "OFFLINE", sort_no: 1, description: "业务系统账号与权限开通", icon: null, row_version: 1, updated_at: T("10:18:00") },
  ];
  const channels = [
    { channel_id: "MAIL000001", channel_name: "入场申请邮箱", mailbox: "entry@demo.example", protocol: "IMAP", host: "imap.demo.example", port: 993, use_tls: true, username: "entry@demo.example", secret_masked: "******",
      smtp_host: "smtp.demo.example", smtp_port: 465, smtp_tls: true, ticket_type: "ENTRY", default_biz_id: "BIZ-001", flow_id: "FL000001", sender_policy: "PLATFORM_USER", domains: [],
      mapping: [], poll_seconds: 30, auto_reply: true, status: "ENABLED", conn_status: "SUCCESS", fail_streak: 0, today_created: 2, row_version: 2, updated_at: T("10:30:00") },
    { channel_id: "MAIL000002", channel_name: "服务请求邮箱", mailbox: "request@demo.example", protocol: "POP3", host: "pop.demo.example", port: 995, use_tls: true, username: "request@demo.example", secret_masked: "******",
      smtp_host: "smtp.demo.example", smtp_port: 465, smtp_tls: true, ticket_type: "REQUEST", default_biz_id: "BIZ-002", flow_id: "FL900002", sender_policy: "DOMAIN", domains: ["demo.example"],
      mapping: [], poll_seconds: 60, auto_reply: false, status: "DISABLED", conn_status: "UNTESTED", fail_streak: 0, today_created: 0, row_version: 1, updated_at: T("10:32:00") },
  ];
  const inbox = [
    { inbox_id: "INB000001", channel_id: "MAIL000001", from_addr: "apply01@demo.example", subject: "驻场入场申请 P000103", received_at: T("11:00:00"), status: "CREATED", ticket_no: "TK202612290005", fail_reason: null },
    { inbox_id: "INB000002", channel_id: "MAIL000002", from_addr: "guest@demo.example", subject: "账号开通", received_at: T("11:20:00"), status: "PENDING_CONFIRM", ticket_no: null, fail_reason: null },
  ];
  const surveys = [
    { survey_id: "SV000001", name: "入场服务满意度问卷", priority: 10, description: "入场工单结束后发送", status: "ENABLED", current_survey_version: 1, scale: 5, valid_days: 7, suggest_show: true, suggest_required_low: true,
      dimensions: [
        { dim_id: "D1", dim_name: "响应速度", sort_no: 1, required: true },
        { dim_id: "D2", dim_name: "处理质量", sort_no: 2, required: true },
        { dim_id: "D3", dim_name: "服务沟通", sort_no: 3, required: true },
      ], row_version: 2, updated_at: T("13:00:00") },
    { survey_id: "SV000002", name: "服务请求满意度问卷", priority: 20, description: null, status: "DISABLED", current_survey_version: 1, scale: 5, valid_days: 7, suggest_show: true, suggest_required_low: true,
      dimensions: [
        { dim_id: "D1", dim_name: "响应速度", sort_no: 1, required: true },
        { dim_id: "D2", dim_name: "办理结果", sort_no: 2, required: true },
      ], row_version: 1, updated_at: T("13:05:00") },
  ];
  const respondents = [
    { respondent_id: "RSP000001", name: "工单申请人", current_respondent_version: 1, row_version: 1, updated_at: T("13:10:00"),
      config: { type: ["TICKET_ROLE", "USER"], user_ids: ["admin02"], group_ids: [], ticket_roles: ["APPLICANT"], group_mode: null, exclude_handlers: true } },
    { respondent_id: "RSP000002", name: "业务负责人", current_respondent_version: 1, row_version: 1, updated_at: T("13:12:00"),
      config: { type: ["TICKET_ROLE"], user_ids: [], group_ids: [], ticket_roles: ["BIZ_OWNER"], group_mode: null, exclude_handlers: true } },
  ];
  const triggers = [
    { trigger_id: "TRG000001", name: "入场工单结束回访", survey_id: "SV000001", respondent_id: "RSP000001", events: ["FINISHED", "CLOSED"], scope_mode: "INCLUDE", flow_ids: ["FL000001"], delay_min: 0, sample_pct: 100, cooldown: 20, status: "ENABLED", row_version: 1, updated_at: T("13:20:00") },
  ];
  const answers = [
    { answer_id: "ANS000001", survey_id: "SV000001", ticket_no: "TK202612290004", respondent_id: "apply01", scores: { D1: 5, D2: 5, D3: 5 }, total_score: 100, suggestion: "办理及时", status: "SUBMITTED", submitted_at: T("15:00:00") },
    { answer_id: "ANS000002", survey_id: "SV000001", ticket_no: "TK202612290004", respondent_id: "admin02", scores: { D1: 2, D2: 2, D3: 2 }, total_score: 40, suggestion: "背景核查等待时间较长", status: "SUBMITTED", submitted_at: T("15:10:00") },
    { answer_id: "ANS000003", survey_id: "SV000001", ticket_no: "TK202612290006", respondent_id: "apply01", scores: { D1: 4, D2: 5, D3: 4 }, total_score: 86.67, suggestion: null, status: "SUBMITTED", submitted_at: T("16:00:00") },
    { answer_id: "ANS000004", survey_id: "SV000001", ticket_no: "TK202612290007", respondent_id: "apply01", scores: {}, total_score: null, suggestion: null, status: "PENDING", submitted_at: null },
  ];
  const followups = [
    { followup_id: "FU000001", answer_id: "ANS000002", status: "PENDING", result: null, operator_id: null, finished_at: null, row_version: 1, updated_at: T("15:10:00") },
  ];
  const store = {
    flows, slas, catalogs, channels, inbox, surveys, respondents, triggers, answers, followups,
    tickets: [],
    seq: { flow: 3, sla: 4, catalog: 5, channel: 2, survey: 2, respondent: 2, trigger: 1, ticket: 7, followup: 1, action: 0 },
  };
  seedTickets(store);
  return store;
}

function mkTicket(store, t) {
  const flow = store.flows.find((f) => f.flow_id === t.flow_id);
  const defs = flow ? flow.stages : ENTRY_STAGES;
  const idx = t.stage_index ?? 0;
  const stages = defs.map((s, i) => ({
    stage_id: t.ticket_no + "-S" + (i + 1), stage_kind: s.stage_kind, stage_name: s.stage_name, seq: s.seq, round_no: t.round_no ?? 1,
    status: t.status === "FINISHED" || t.status === "CLOSED" ? "PASSED" : i < idx ? "PASSED" : i > idx ? "NOT_STARTED" : (t.stage_status ?? (t.status === "PENDING_ACCEPT" ? "PENDING_ACCEPT" : t.status === "RETURNED" ? "RETURNED" : t.status === "SUSPENDED" ? "PROCESSING" : "PROCESSING")),
    assignee_id: i === idx ? (t.assignee_id ?? null) : null,
    candidates: STAGE_POOL[s.stage_kind] ? [...STAGE_POOL[s.stage_kind]] : [],
  }));
  const cur = stages[Math.min(idx, stages.length - 1)];
  const ticket = {
    ticket_no: t.ticket_no, ticket_type: t.ticket_type, title: t.title, flow_id: t.flow_id, flow_version: 1, catalog_id: t.catalog_id ?? null,
    source: t.source ?? "WEB", biz_id: t.biz_id, biz_level: t.biz_level ?? "L1", urgency: t.urgency ?? "MEDIUM",
    created_by: t.created_by ?? t.applicant_id, applicant_id: t.applicant_id, person_id: t.person_id ?? null,
    status: t.status, current_stage_id: cur ? cur.stage_id : null, sla_id: t.sla_id ?? null, sla_snapshot_id: t.sla_id ? t.sla_id.replace("SLA", "SLAS") : null,
    event_seq: 1, submitted_at: t.submitted_at, first_accepted_at: t.first_accepted_at ?? null, finished_at: t.finished_at ?? null, closed_at: t.closed_at ?? null,
    close_mode: t.status === "CLOSED" ? "APPLICANT" : null, suspend_seconds: 0, row_version: 1, updated_at: t.updated_at ?? t.submitted_at,
    sla_state: { response: t.first_accepted_at ? "DONE" : "RUNNING", resolve: t.finished_at ? "DONE" : "RUNNING" },
    plan_entry_date: t.plan_entry_date ?? null, plan_leave_date: t.plan_leave_date ?? null, reason: t.reason ?? null, description: t.description ?? null,
    suspended_by: null,
  };
  const materials = t.ticket_type === "ENTRY" ? ENTRY_MATERIALS.map((m, i) => ({
    material_id: t.ticket_no + "-M" + (i + 1), material_def_id: m.material_def_id, name: m.name, required: m.required, required_stage: m.required_stage,
    file_name: i < 3 || t.status === "FINISHED" || t.status === "CLOSED" ? m.name + ".pdf" : null,
  })) : [];
  const actions = [{ action_code: "A01", action_name: "提交工单", operator_id: ticket.created_by, stage_id: null, comment: null, occurred_at: ticket.submitted_at }];
  if (ticket.first_accepted_at) actions.push({ action_code: "A05", action_name: "受理", operator_id: t.accepted_by ?? "admin01", stage_id: stages[0].stage_id, comment: null, occurred_at: ticket.first_accepted_at });
  if (ticket.finished_at) actions.push({ action_code: "A10", action_name: "通过", operator_id: "admin01", stage_id: stages[stages.length - 1].stage_id, comment: "材料齐全", occurred_at: ticket.finished_at });
  if (ticket.closed_at) actions.push({ action_code: "A22", action_name: "确认关闭", operator_id: ticket.applicant_id, stage_id: null, comment: null, occurred_at: ticket.closed_at });
  store.tickets.push({ ticket, stages, materials, actions, checks: [], approvals: [] });
}

function seedTickets(store) {
  mkTicket(store, { ticket_no: "TK202612290001", ticket_type: "ENTRY", title: "核心系统驻场入场 - 周宁", flow_id: "FL000001", catalog_id: "CAT000002", biz_id: "BIZ-001", applicant_id: "apply01", person_id: "P000102", status: "PENDING_ACCEPT", sla_id: "SLA000001", submitted_at: T("09:05:00"), plan_entry_date: "2026-12-29", plan_leave_date: "2027-06-27", reason: "核心系统驻场开发" });
  mkTicket(store, { ticket_no: "TK202612290002", ticket_type: "ENTRY", title: "核心系统驻场入场 - 吴桐", flow_id: "FL000001", catalog_id: "CAT000002", biz_id: "BIZ-001", applicant_id: "apply01", person_id: "P000103", status: "PROCESSING", stage_index: 0, assignee_id: "desk01", accepted_by: "desk01", first_accepted_at: T("09:40:00"), sla_id: "SLA000001", submitted_at: T("09:20:00"), plan_entry_date: "2026-12-30", plan_leave_date: "2027-06-28" });
  mkTicket(store, { ticket_no: "TK202612290003", ticket_type: "ENTRY", title: "临时人员入场 - 郑岚", flow_id: "FL000002", catalog_id: "CAT000003", biz_id: "BIZ-002", biz_level: "L2", applicant_id: "admin01", person_id: "P000104", status: "PENDING_ACCEPT", sla_id: "SLA000002", submitted_at: T("10:00:00"), plan_entry_date: "2027-01-04", plan_leave_date: "2027-03-04" });
  mkTicket(store, { ticket_no: "TK202612290004", ticket_type: "ENTRY", title: "核心系统驻场入场 - 冯川", flow_id: "FL000001", catalog_id: "CAT000002", biz_id: "BIZ-001", applicant_id: "apply01", person_id: "P000105", status: "FINISHED", stage_index: 3, finished_at: T("14:30:00"), first_accepted_at: T("09:10:00"), sla_id: "SLA000001", submitted_at: T("08:50:00") });
  mkTicket(store, { ticket_no: "TK202612290005", ticket_type: "ENTRY", title: "邮件入场申请 - 蒋黎", flow_id: "FL000001", catalog_id: null, source: "EMAIL", biz_id: "BIZ-001", applicant_id: "apply01", person_id: "P000106", status: "PROCESSING", stage_index: 1, assignee_id: "admin01", accepted_by: "desk01", first_accepted_at: T("11:05:00"), sla_id: "SLA000001", submitted_at: T("11:00:00") });
  mkTicket(store, { ticket_no: "TK202612290006", ticket_type: "REQUEST", title: "账号权限申请", flow_id: "FL900002", catalog_id: "CAT000005", biz_id: "BIZ-002", biz_level: "L2", applicant_id: "apply01", status: "RETURNED", stage_index: 1, assignee_id: "desk01", first_accepted_at: T("10:30:00"), sla_id: null, submitted_at: T("10:10:00"), description: "申请文档处理系统只读权限" });
  mkTicket(store, { ticket_no: "TK202612290007", ticket_type: "REQUEST", title: "网络访问开通", flow_id: "FL900002", biz_id: "BIZ-003", biz_level: "L2", applicant_id: "ops01", status: "CLOSED", stage_index: 2, finished_at: T("15:00:00"), closed_at: T("15:30:00"), first_accepted_at: T("13:30:00"), submitted_at: T("13:00:00"), description: "开通训练平台访问" });
}

export function createP3Handler(ctx) {
  const { store, users, biz, nowIso, paginate } = ctx;
  const nameOf = (uid) => (users[uid] ? users[uid].name : EXTRA_NAMES[uid] || uid || null);
  const hasRole = (user, roles) => user.roles.some((r) => roles.includes(r));
  const bizName = (id) => (biz.find((b) => b.biz_id === id) || {}).biz_name || null;
  const personName = (pid) => (PERSONS.find((p) => p.person_id === pid) || {}).name || null;
  const nextId = (key, prefix, width = 6) => prefix + String(++store.seq[key]).padStart(width, "0");

  const flowOut = (f) => ({ ...f, inflight_count: store.tickets.filter((x) => x.ticket.flow_id === f.flow_id && !["CLOSED", "WITHDRAWN", "TERMINATED"].includes(x.ticket.status)).length });

  function avoided(t, uid) {
    if (t.ticket_type === "INCIDENT") return false;
    if (uid === t.applicant_id || uid === t.created_by) return true;
    return !!(t.person_id && PERSON_ACCOUNT[t.person_id] === uid);
  }

  function allowed(rec, user) {
    const t = rec.ticket;
    const stage = rec.stages.find((s) => s.stage_id === t.current_stage_id);
    const out = [];
    const r1 = hasRole(user, ["R1"]);
    const uid = user.user_id;
    const avoid = avoided(t, uid);
    const candidate = !!stage && (stage.candidates.includes(uid) || r1);
    const handler = !!stage && (stage.assignee_id === uid || (r1 && stage.assignee_id === null));
    if (t.status === "PENDING_ACCEPT") {
      if (candidate && !avoid) out.push("A05");
      if ((uid === t.applicant_id || uid === t.created_by) && !t.first_accepted_at) out.push("A06");
      if (r1) out.push("A19");
    } else if (t.status === "PROCESSING") {
      const nextPending = stage && stage.status === "PENDING_ACCEPT";
      if (nextPending && candidate && !avoid) out.push("A07");
      if (!nextPending && handler && !avoid) out.push("A09", "A12", "A13");
      if (r1 || (handler && !avoid)) out.push("A20");
    } else if (t.status === "SUSPENDED") {
      if (r1 || t.suspended_by === uid) out.push("A14");
    } else if (t.status === "RETURNED") {
      if (uid === t.applicant_id || uid === t.created_by) out.push("A16", "A15");
    } else if (t.status === "FINISHED") {
      if (uid === t.applicant_id) out.push("A22");
    }
    if (r1 && ["PENDING_ACCEPT", "PROCESSING", "SUSPENDED", "RETURNED"].includes(t.status)) out.push("A21");
    return out;
  }

  const ticketRow = (rec) => {
    const t = rec.ticket;
    const stage = rec.stages.find((s) => s.stage_id === t.current_stage_id);
    return { ...t, biz_name: bizName(t.biz_id), applicant_name: nameOf(t.applicant_id), person_name: personName(t.person_id), current_stage_name: stage ? stage.stage_name : null, assignee_id: stage ? stage.assignee_id : null, assignee_name: stage && stage.assignee_id ? nameOf(stage.assignee_id) : null };
  };

  function detail(rec, user) {
    const t = rec.ticket;
    const acts = allowed(rec, user);
    return {
      ticket: { ...ticketRow(rec), flow_name: (store.flows.find((f) => f.flow_id === t.flow_id) || {}).flow_name || null, catalog_name: (store.catalogs.find((c) => c.catalog_id === t.catalog_id) || {}).name || null, sla_name: (store.slas.find((s) => s.sla_id === t.sla_id) || {}).sla_name || null },
      stages: rec.stages.map((s) => ({ ...s, assignee_name: s.assignee_id ? nameOf(s.assignee_id) : null, candidate_names: s.candidates.map(nameOf) })),
      approvals: rec.approvals,
      materials: rec.materials,
      checks: rec.checks,
      timers: [],
      actions: rec.actions.map((a) => ({ ...a, operator_name: nameOf(a.operator_id) })),
      allowed_actions: acts,
      avoidance: avoided(t, user.user_id) ? { hit: true, message: "不能审批与自己相关的工单" } : { hit: false, message: null },
    };
  }

  function logAction(rec, code, name, user, comment) {
    rec.actions.push({ action_code: code, action_name: name, operator_id: user.user_id, stage_id: rec.ticket.current_stage_id, comment: comment ?? null, occurred_at: nowIso() });
    rec.ticket.event_seq++;
  }

  const catalogVisible = (c, user) => {
    if (hasRole(user, ["R1"])) return true;
    if (c.acl.some((a) => a.subject_type === "ALL")) return !hasRole(user, ["R8"]) || true;
    if (c.acl.some((a) => a.subject_type === "ROLE" && user.roles.includes(a.subject_id))) return true;
    if (c.acl.some((a) => a.subject_type === "USER" && a.subject_id === user.user_id)) return true;
    if (c.acl.some((a) => a.subject_type === "GROUP") && hasRole(user, ["R7"])) return true;
    return false;
  };
  const treeOf = (list) => {
    const byParent = new Map();
    for (const c of list) {
      const k = c.parent_id || "";
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k).push(c);
    }
    const build = (pid) => (byParent.get(pid) || []).sort((a, b) => a.sort_no - b.sort_no).map((c) => ({ ...c, flow_name: (store.flows.find((f) => f.flow_id === c.flow_id) || {}).flow_name || null, sla_name: (store.slas.find((s) => s.sla_id === c.sla_id) || {}).sla_name || null, children: build(c.catalog_id) }));
    return build("");
  };

  const page = (list, q, fields, pk) => paginate(list, q, new Set(fields), pk);
  const kwOf = (q) => (q.get("keyword") || "").trim().toLowerCase();

  return async function handle(req, p, q, user, readBody, send) {
    const PREFIX = /^\/api\/v1\/(tickets(\/|$)|flows(\/|$)|slas(\/|$)|sla-holidays$|mail-channels(\/|$)|mail-inbox(\/|$)|catalogs(\/|$)|catalog\/templates$|portal\/catalogs(\/|$)|catalog-stats$|surveys(\/|$)|survey-triggers(\/|$)|survey-respondents(\/|$)|survey-followups(\/|$)|satisfaction\/stats$|service\/persons$)/;
    if (!PREFIX.test(p)) return false;
    const method = req.method;
    const fail = (code, errors, message) => { send(code, null, errors, {}, message); return true; };
    const invalid = (field, msg) => fail("VALIDATION_FAILED", [{ code: "VALIDATION_FAILED", field, msg }]);
    const ok = (data) => { send("OK", data); return true; };
    const body = method === "GET" ? {} : await readBody(req);
    if (body === null) return fail("BAD_REQUEST");
    const r1 = hasRole(user, ["R1"]);
    const versionOk = (obj) => Number.isInteger(body.row_version) && body.row_version === obj.row_version;
    const changed = (id, obj) => ({ id, status: obj.status, row_version: obj.row_version });

    // ---------------- 人员选项 ----------------
    if (p === "/api/v1/service/persons" && method === "GET") return ok(PERSONS);

    // ---------------- 流程 ----------------
    if (p === "/api/v1/flows" || p.startsWith("/api/v1/flows/")) {
      if (method === "GET" && !hasRole(user, ["R1", "R2", "R3", "R5"])) return fail("FORBIDDEN");
      if (method !== "GET" && !r1) return fail("FORBIDDEN");
      if (p === "/api/v1/flows") {
        if (method === "GET") {
          let list = store.flows;
          const k = kwOf(q);
          if (k) list = list.filter((f) => f.flow_name.toLowerCase().includes(k));
          for (const f of ["status", "flow_type", "entry_type"]) if (q.get(f)) list = list.filter((x) => x[f] === q.get(f));
          const r = page(list, q, ["flow_id", "flow_name", "updated_at"], "flow_id");
          if (r.errors) return fail("VALIDATION_FAILED", r.errors);
          return ok({ ...r, items: r.items.map(flowOut) });
        }
        if (method === "POST") {
          const name = String(body.flow_name || "").trim();
          if (name.length < 2 || name.length > 50) return invalid("flow_name", "流程名称须为 2–50 字");
          if (!["ENTRY", "INCIDENT", "REQUEST"].includes(body.flow_type)) return invalid("flow_type", "流程类型须为 ENTRY、INCIDENT 或 REQUEST");
          if (body.flow_type === "ENTRY" && !["RESIDENT", "TEMP", "URGENT"].includes(body.entry_type)) return invalid("entry_type", "入场流程须选择入场类型");
          if (store.flows.some((f) => f.flow_name === name)) return fail("DUPLICATE_NAME");
          const stages = Array.isArray(body.stages) && body.stages.length ? body.stages : body.flow_type === "ENTRY" ? ENTRY_STAGES : REQUEST_STAGES;
          const f = { flow_id: nextId("flow", "FL"), flow_name: name, flow_type: body.flow_type, entry_type: body.flow_type === "ENTRY" ? body.entry_type : null, current_flow_version: 0, is_builtin: false, status: "DRAFT", row_version: 1, updated_at: nowIso(), draft_version: 1, stages, materials: Array.isArray(body.materials) ? body.materials : body.flow_type === "ENTRY" ? ENTRY_MATERIALS : [] };
          store.flows.push(f);
          return ok(flowOut(f));
        }
      }
      const m = /^\/api\/v1\/flows\/([^/]+)(?:\/(copy|draft|validate|publish|disable|republish|disable-impact))?$/.exec(p);
      if (!m) return fail("NOT_FOUND");
      const f = store.flows.find((x) => x.flow_id === decodeURIComponent(m[1]));
      if (!f) return fail("NOT_FOUND");
      const act = m[2];
      if (!act && method === "GET") return ok(flowOut(f));
      if (!act && method === "DELETE") {
        if (f.is_builtin) return fail("STATE_CONFLICT", null, "预置流程不能删除");
        if (f.status === "PUBLISHED") return fail("STATE_CONFLICT", null, "已发布流程须先停用再删除");
        if (flowOut(f).inflight_count > 0) return fail("IN_USE");
        store.flows = store.flows.filter((x) => x !== f);
        return ok({ deleted: true });
      }
      if (act === "disable-impact" && method === "GET") return ok({ inflight_count: flowOut(f).inflight_count, catalogs: store.catalogs.filter((c) => c.flow_id === f.flow_id).map((c) => ({ catalog_id: c.catalog_id, name: c.name })) });
      if (method === "PUT" && act === "draft") {
        if (body.flow_name !== undefined) {
          const name = String(body.flow_name).trim();
          if (name.length < 2 || name.length > 50) return invalid("flow_name", "流程名称须为 2–50 字");
          if (store.flows.some((x) => x !== f && x.flow_name === name)) return fail("DUPLICATE_NAME");
          f.flow_name = name;
        }
        if (Array.isArray(body.stages)) f.stages = body.stages;
        if (Array.isArray(body.materials)) f.materials = body.materials;
        if (f.draft_version === null) f.draft_version = f.current_flow_version + 1;
        f.row_version++; f.updated_at = nowIso();
        return ok(flowOut(f));
      }
      if (method === "POST" && act === "copy") {
        const name = String(body.flow_name || f.flow_name + " 副本").trim();
        if (store.flows.some((x) => x.flow_name === name)) return fail("DUPLICATE_NAME");
        const c = { ...f, flow_id: nextId("flow", "FL"), flow_name: name, is_builtin: false, status: "DRAFT", current_flow_version: 0, draft_version: 1, row_version: 1, updated_at: nowIso(), stages: f.stages.map((s) => ({ ...s })), materials: f.materials.map((x) => ({ ...x })) };
        store.flows.push(c);
        return ok(flowOut(c));
      }
      if (method === "POST" && act === "validate") {
        const errors = [];
        if (f.flow_type === "ENTRY") {
          const kinds = f.stages.filter((s) => s.stage_kind !== "EXTRA").map((s) => s.stage_kind);
          if (kinds.join(",") !== "BG_CHECK,INTERVIEW,TRAINING,ENTRY_CHECK") errors.push({ stage: "流程阶段", msg: "入场流程须依次包含背景核查、面试、安全培训、入场四个阶段" });
          const training = f.stages.find((s) => s.stage_kind === "TRAINING");
          if (training && !training.handler_ref) errors.push({ stage: "安全培训", msg: "安全培训须指定培训负责人" });
        }
        return ok({ pass: errors.length === 0, errors });
      }
      if (method === "POST" && (act === "publish" || act === "republish" || act === "disable")) {
        if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
        if (!versionOk(f)) return fail("VERSION_CONFLICT");
        if (act === "disable") {
          if (f.status !== "PUBLISHED") return fail("STATE_CONFLICT", null, "仅已发布流程可停用");
          f.status = "DISABLED";
        } else {
          if (act === "publish" && f.status !== "DRAFT" && f.draft_version === null) return fail("STATE_CONFLICT", null, "没有待发布的草稿");
          if (act === "republish" && f.status !== "DISABLED") return fail("STATE_CONFLICT", null, "仅已停用流程可重新发布");
          f.status = "PUBLISHED";
          f.current_flow_version = f.draft_version ?? Math.max(1, f.current_flow_version);
          f.draft_version = null;
        }
        f.row_version++; f.updated_at = nowIso();
        return ok(changed(f.flow_id, f));
      }
      return fail("NOT_FOUND");
    }

    // ---------------- 工单 ----------------
    if (p === "/api/v1/tickets" || p.startsWith("/api/v1/tickets/")) {
      if (p === "/api/v1/tickets" && method === "GET") {
        let list = store.tickets;
        const view = q.get("view");
        if (view && !["TODO", "MINE", "ALL"].includes(view)) return invalid("view", "视图取值不在允许范围内");
        if (view === "MINE") list = list.filter((x) => x.ticket.applicant_id === user.user_id || x.ticket.created_by === user.user_id);
        if (view === "TODO") list = list.filter((x) => allowed(x, user).some((a) => ["A05", "A07", "A09", "A12", "A14"].includes(a)));
        if (!hasRole(user, ["R1", "R2", "R3", "R4", "R5", "R6"]) && view !== "MINE") list = list.filter((x) => x.ticket.applicant_id === user.user_id || x.ticket.created_by === user.user_id);
        const k = kwOf(q);
        if (k) list = list.filter((x) => [x.ticket.ticket_no, x.ticket.title, personName(x.ticket.person_id) || ""].some((s) => String(s).toLowerCase().includes(k)));
        for (const f of ["ticket_type", "status", "biz_id"]) {
          if (q.get(f)) {
            const vals = String(q.get(f)).split(",");
            list = list.filter((x) => vals.includes(x.ticket[f]));
          }
        }
        const rows = list.map(ticketRow);
        const r = page(rows, q, ["ticket_no", "submitted_at", "updated_at", "status"], "ticket_no");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        return ok(r);
      }
      if (p === "/api/v1/tickets/precheck" && method === "POST") {
        const errors = [];
        if (!["ENTRY", "INCIDENT", "REQUEST"].includes(body.ticket_type)) errors.push({ code: "VALIDATION_FAILED", field: "ticket_type", msg: "工单类型不正确" });
        if (!body.biz_id) errors.push({ code: "VALIDATION_FAILED", field: "biz_id", msg: "请选择业务系统" });
        if (body.ticket_type === "ENTRY" && !body.person_id) errors.push({ code: "VALIDATION_FAILED", field: "person_id", msg: "入场工单须选择人员档案" });
        const cat = body.catalog_id ? store.catalogs.find((c) => c.catalog_id === body.catalog_id) : null;
        const sla = cat && cat.sla_id ? store.slas.find((s) => s.sla_id === cat.sla_id) : null;
        return ok({ pass: errors.length === 0, errors, sla: sla ? { sla_id: sla.sla_id, sla_name: sla.sla_name } : null });
      }
      if (p === "/api/v1/tickets" && method === "POST") {
        if (!["ENTRY", "INCIDENT", "REQUEST"].includes(body.ticket_type)) return invalid("ticket_type", "工单类型须为 ENTRY、INCIDENT 或 REQUEST");
        if (!body.biz_id || !biz.some((b) => b.biz_id === body.biz_id)) return invalid("biz_id", "业务系统不存在");
        const cat = body.catalog_id ? store.catalogs.find((c) => c.catalog_id === body.catalog_id) : null;
        if (body.catalog_id && !cat) return invalid("catalog_id", "服务目录不存在");
        if (cat && cat.status !== "ONLINE") return fail("STATE_CONFLICT", null, "服务项已下架，不能提单");
        if (cat && !catalogVisible(cat, user)) return fail("FORBIDDEN", null, "您没有该服务项的申请权限");
        const flowId = cat ? cat.flow_id : body.flow_id;
        const flow = store.flows.find((f) => f.flow_id === flowId);
        if (!flow) return invalid("flow_id", "未指定流程或流程不存在");
        if (flow.status !== "PUBLISHED") return fail("STATE_CONFLICT", null, "流程未发布，不能提单");
        if (flow.flow_type !== body.ticket_type) return invalid("flow_id", "流程类型与工单类型不一致");
        if (body.ticket_type === "ENTRY") {
          if (!body.person_id || !PERSONS.some((x) => x.person_id === body.person_id)) return invalid("person_id", "入场工单须选择有效的人员档案");
          if (!body.plan_entry_date || !body.plan_leave_date) return invalid("plan_entry_date", "入场工单须填写计划入场日与计划离场日");
          if (String(body.plan_leave_date) <= String(body.plan_entry_date)) return invalid("plan_leave_date", "计划离场日须晚于计划入场日");
        } else if (!String(body.title || "").trim()) return invalid("title", "请填写标题");
        if (body.urgency && !["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(body.urgency)) return invalid("urgency", "紧急程度取值不正确");
        const applicant = body.applicant_id || user.user_id;
        const b = biz.find((x) => x.biz_id === body.biz_id);
        const slaId = cat && cat.sla_id ? cat.sla_id : (store.slas.find((s) => s.status === "ENABLED" && s.flow_ids.includes(flow.flow_id)) || {}).sla_id || null;
        const no = "TK" + nowIso().slice(0, 10).replace(/-/g, "") + String(++store.seq.ticket).padStart(4, "0");
        const person = PERSONS.find((x) => x.person_id === body.person_id);
        const title = String(body.title || "").trim() || (cat ? cat.name : flow.flow_name) + (person ? " - " + person.name : "");
        mkTicket(store, { ticket_no: no, ticket_type: body.ticket_type, title, flow_id: flow.flow_id, catalog_id: cat ? cat.catalog_id : null, biz_id: body.biz_id, biz_level: b.biz_level, urgency: body.urgency || "MEDIUM", applicant_id: applicant, created_by: user.user_id, person_id: body.person_id ?? null, status: "PENDING_ACCEPT", sla_id: slaId, submitted_at: nowIso(), plan_entry_date: body.plan_entry_date ?? null, plan_leave_date: body.plan_leave_date ?? null, reason: body.reason ?? null, description: body.description ?? null });
        const rec = store.tickets[store.tickets.length - 1];
        return ok({ ticket_no: no, status: rec.ticket.status, row_version: rec.ticket.row_version });
      }
      const m = /^\/api\/v1\/tickets\/([^/]+)(?:\/([a-z-]+))?$/.exec(p);
      if (!m) return fail("NOT_FOUND");
      const rec = store.tickets.find((x) => x.ticket.ticket_no === decodeURIComponent(m[1]));
      if (!rec) return fail("NOT_FOUND");
      const t = rec.ticket;
      const stage = rec.stages.find((s) => s.stage_id === t.current_stage_id);
      const act = m[2];
      if (!act && method === "GET") return ok(detail(rec, user));
      if (act === "transfer-candidates" && method === "GET") {
        const pool = stage ? stage.candidates : [];
        const ids = [...new Set([...pool, "admin01", "desk01", "ops01", "ops03"])].filter((uid) => users[uid] && users[uid].status === "ACTIVE");
        return ok(ids.map((uid) => ({ user_id: uid, name: nameOf(uid), avoided: avoided(t, uid), current: !!stage && stage.assignee_id === uid })));
      }
      if (method !== "POST") return fail("NOT_FOUND");
      if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
      if (body.row_version !== t.row_version) return fail("VERSION_CONFLICT", null, "该事项已被他人处理，当前状态已变化");
      if (["CLOSED", "WITHDRAWN", "TERMINATED"].includes(t.status)) return fail("STATE_CONFLICT", null, "工单已" + ({ CLOSED: "关闭", WITHDRAWN: "撤回", TERMINATED: "终止" })[t.status] + "，不能再操作");
      const acts = allowed(rec, user);
      const need = (codes, msg) => {
        if (codes.some((c) => acts.includes(c))) return null;
        if (avoided(t, user.user_id) && ["accept", "approve", "return", "suspend"].includes(act)) return fail("FORBIDDEN", null, "不能审批与自己相关的工单");
        if (t.status === "FINISHED" && act !== "close") return fail("STATE_CONFLICT", null, "工单已结束，只能确认关闭");
        return fail(msg === "STATE" ? "STATE_CONFLICT" : "FORBIDDEN", null, msg === "STATE" ? "当前状态不允许此操作" : "您不是当前阶段的处理人");
      };
      const done = () => { t.row_version++; t.updated_at = nowIso(); return ok({ ticket_no: t.ticket_no, status: t.status, current_stage_id: t.current_stage_id, stage_status: stage ? stage.status : null, row_version: t.row_version }); };
      const idx = rec.stages.indexOf(stage);

      if (act === "accept") {
        const e = need(["A05", "A07"]); if (e) return e;
        if (t.status === "PENDING_ACCEPT") { t.status = "PROCESSING"; t.first_accepted_at = t.first_accepted_at || nowIso(); }
        stage.status = "PROCESSING"; stage.assignee_id = user.user_id;
        logAction(rec, t.first_accepted_at && acts.includes("A07") ? "A07" : "A05", "受理", user, null);
        return done();
      }
      if (act === "approve") {
        const e = need(["A09"]); if (e) return e;
        stage.status = "PASSED";
        rec.approvals.push({ stage_id: stage.stage_id, user_id: user.user_id, decision: "APPROVED", round_no: stage.round_no, comment: body.comment ?? null, decided_at: nowIso() });
        const next = rec.stages[idx + 1];
        if (next && !(t.ticket_type !== "ENTRY" && next.stage_kind === "APPLICANT_CLOSE")) {
          next.status = "PENDING_ACCEPT"; next.assignee_id = null; t.current_stage_id = next.stage_id;
          logAction(rec, "A09", "通过", user, body.comment);
        } else {
          if (next) { next.status = "PENDING_ACCEPT"; t.current_stage_id = next.stage_id; }
          t.status = "FINISHED"; t.finished_at = nowIso();
          logAction(rec, "A10", "通过", user, body.comment || body.result || null);
        }
        return done();
      }
      if (act === "return") {
        const e = need(["A12"]); if (e) return e;
        const reason = String(body.reason || "").trim();
        if (reason.length < 5 || reason.length > 200) return invalid("reason", "退回原因须为 5–200 字");
        t.status = "RETURNED"; stage.status = "RETURNED";
        rec.approvals.push({ stage_id: stage.stage_id, user_id: user.user_id, decision: "RETURNED", round_no: stage.round_no, comment: reason, decided_at: nowIso() });
        logAction(rec, "A12", "退回", user, reason);
        return done();
      }
      if (act === "resubmit") {
        if (t.status !== "RETURNED") return fail("STATE_CONFLICT", null, "当前状态不允许此操作");
        if (!(user.user_id === t.applicant_id || user.user_id === t.created_by)) return fail("FORBIDDEN");
        t.status = "PENDING_ACCEPT";
        for (const s of rec.stages) { s.round_no = (s.round_no || 1) + 1; }
        const first = rec.stages[0];
        for (const s of rec.stages) { s.status = "NOT_STARTED"; s.assignee_id = null; }
        first.status = "PENDING_ACCEPT"; t.current_stage_id = first.stage_id;
        logAction(rec, "A16", "重新提交", user, body.comment ?? null);
        return done();
      }
      if (act === "suspend") {
        const e = need(["A13"]); if (e) return e;
        const reason = String(body.reason || "").trim();
        if (!reason) return invalid("reason", "请填写挂起原因");
        t.status = "SUSPENDED"; t.suspended_by = user.user_id;
        logAction(rec, "A13", "挂起", user, reason);
        return done();
      }
      if (act === "resume") {
        const e = need(["A14"]); if (e) return e;
        t.status = "PROCESSING"; t.suspended_by = null;
        logAction(rec, "A14", "恢复", user, null);
        return done();
      }
      if (act === "transfer") {
        const e = need(["A19", "A20"]); if (e) return e;
        const reason = String(body.reason || "").trim();
        if (reason.length < 5 || reason.length > 200) return invalid("reason", "改派原因须为 5–200 字");
        const target = body.target_user_id;
        if (!target || !users[target] || users[target].status !== "ACTIVE") return invalid("target_user_id", "目标处理人不存在或已停用");
        if (avoided(t, target)) return fail("FORBIDDEN", null, "目标处理人与该工单相关，按回避规则不能改派");
        const from = stage.assignee_id;
        stage.assignee_id = target;
        if (!stage.candidates.includes(target)) stage.candidates.push(target);
        logAction(rec, t.status === "PENDING_ACCEPT" ? "A19" : "A20", "改派", user, (from ? nameOf(from) + " → " : "") + nameOf(target) + "：" + reason);
        return done();
      }
      if (act === "withdraw") {
        const e = need(["A06"]); if (e) return e;
        t.status = "WITHDRAWN";
        logAction(rec, "A06", "撤回", user, null);
        return done();
      }
      if (act === "abandon") {
        const e = need(["A15"]); if (e) return e;
        t.status = "TERMINATED";
        logAction(rec, "A15", "放弃办理", user, null);
        return done();
      }
      if (act === "terminate") {
        const e = need(["A21"]); if (e) return e;
        t.status = "TERMINATED";
        logAction(rec, "A21", "终止", user, body.reason ?? null);
        return done();
      }
      if (act === "close") {
        if (t.status !== "FINISHED") return fail("STATE_CONFLICT", null, "当前状态不允许此操作");
        if (user.user_id !== t.applicant_id) return fail("FORBIDDEN", null, "仅申请人可确认关闭");
        t.status = "CLOSED"; t.closed_at = nowIso(); t.close_mode = "APPLICANT";
        logAction(rec, "A22", "确认关闭", user, null);
        return done();
      }
      return fail("NOT_FOUND");
    }

    // ---------------- SLA ----------------
    if (p === "/api/v1/slas" || p.startsWith("/api/v1/slas/") || p === "/api/v1/sla-holidays") {
      if (method === "GET" && !hasRole(user, ["R1", "R2", "R3", "R5"])) return fail("FORBIDDEN");
      if (p === "/api/v1/sla-holidays" && method === "GET") return ok({ year: 2027, days: [] });
      if (p === "/api/v1/slas/simulate" && method === "POST") {
        if (!hasRole(user, ["R1", "R2", "R3", "R5"])) return fail("FORBIDDEN");
        const start = Date.parse(body.start_at);
        if (!body.config || Number.isNaN(start)) return invalid("start_at", "须提供日历配置与开始时间");
        const target = body.config.resolve_target || { value: 24, unit: "HOUR" };
        const hours = target.unit === "WORKDAY" ? target.value * 8 : target.unit === "MINUTE" ? target.value / 60 : Number(target.value);
        const workday = !(body.config.calendar && body.config.calendar.work_hours === "ALL_DAY");
        let cur = start + 8 * 3600e3;
        let left = hours;
        const steps = [];
        if (!workday) { cur += hours * 3600e3; steps.push({ step: "全天计时", hours }); }
        else {
          while (left > 0) {
            const d = new Date(cur);
            const dow = d.getUTCDay();
            const h = d.getUTCHours() + d.getUTCMinutes() / 60;
            if (dow === 0 || dow === 6 || h >= 18) { cur += ((dow === 5 && h >= 18) || dow === 6 ? (dow === 6 ? 48 : 72) : 24) * 3600e3 - (h - 9) * 3600e3; continue; }
            if (h < 9) { cur += (9 - h) * 3600e3; continue; }
            const avail = 18 - h;
            const use = Math.min(avail, left);
            cur += use * 3600e3; left -= use;
            steps.push({ step: d.toISOString().slice(0, 10) + " 计入 " + use + " 小时", hours: use });
          }
        }
        const due = new Date(cur).toISOString().replace("Z", "+08:00");
        return ok({ due_at: due, steps });
      }
      if (method !== "GET" && p !== "/api/v1/slas/simulate" && !r1) return fail("FORBIDDEN");
      const validateSla = (b, partial) => {
        if (!partial || b.sla_name !== undefined) { const n = String(b.sla_name || "").trim(); if (!n || n.length > 50) return ["sla_name", "请填写 SLA 名称"]; }
        if (!partial || b.priority !== undefined) { if (!Number.isInteger(b.priority) || b.priority < 1 || b.priority > 999) return ["priority", "匹配优先级须为 1–999 的整数"]; }
        for (const f of ["response_target", "resolve_target"]) {
          if (!partial || b[f] !== undefined) { const v = b[f]; if (!v || !(Number(v.value) > 0) || !["MINUTE", "HOUR", "WORKDAY"].includes(v.unit)) return [f, "时长须大于 0，单位为分钟、小时或工作日"]; }
        }
        if (b.response_target && b.resolve_target) {
          const toH = (v) => v.unit === "WORKDAY" ? v.value * 8 : v.unit === "MINUTE" ? v.value / 60 : Number(v.value);
          if (toH(b.response_target) > toH(b.resolve_target)) return ["response_target", "响应时长不能大于解决时长"];
        }
        if (b.match_rules !== undefined && (typeof b.match_rules !== "object" || b.match_rules === null)) return ["match_rules", "匹配条件格式不正确"];
        return null;
      };
      if (p === "/api/v1/slas") {
        if (method === "GET") {
          let list = store.slas;
          const k = kwOf(q);
          if (k) list = list.filter((s) => s.sla_name.toLowerCase().includes(k));
          if (q.get("status")) list = list.filter((s) => s.status === q.get("status"));
          const r = page(list, q, ["sla_id", "sla_name", "priority", "updated_at"], "sla_id");
          if (r.errors) return fail("VALIDATION_FAILED", r.errors);
          return ok(r);
        }
        if (method === "POST") {
          const e = validateSla(body, false); if (e) return invalid(e[0], e[1]);
          const name = String(body.sla_name).trim();
          if (store.slas.some((s) => s.sla_name === name)) return fail("DUPLICATE_NAME");
          const s = { sla_id: nextId("sla", "SLA"), sla_name: name, status: "DRAFT", flow_ids: Array.isArray(body.flow_ids) ? body.flow_ids : [], priority: body.priority,
            match_rules: body.match_rules, response_target: body.response_target, resolve_target: body.resolve_target,
            start_cond: body.start_cond ?? { response: "SUBMITTED", resolve: "SUBMITTED" }, cancel_cond: body.cancel_cond ?? "CANCEL_ON_ABORT", pause_cond: body.pause_cond ?? "SUSPEND_RETURN",
            stop_cond: body.stop_cond ?? { response: "STAGE_ACCEPTED", resolve: "FINISHED" }, reset_cond: body.reset_cond ?? {},
            calendar: { work_hours: body.work_hours ?? [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }], use_holiday: !!body.use_holiday },
            escalation: Array.isArray(body.escalation) ? body.escalation : [], current_snapshot_id: null, response_rate: null, resolve_rate: null, holiday_warning: null, row_version: 1, updated_at: nowIso() };
          store.slas.push(s);
          return ok(s);
        }
      }
      const m = /^\/api\/v1\/slas\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
      if (!m) return fail("NOT_FOUND");
      const s = store.slas.find((x) => x.sla_id === decodeURIComponent(m[1]));
      if (!s) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") return ok(s);
      if (!m[2] && method === "PUT") {
        if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
        if (!versionOk(s)) return fail("VERSION_CONFLICT");
        const e = validateSla(body, true); if (e) return invalid(e[0], e[1]);
        if (body.sla_name !== undefined) {
          const name = String(body.sla_name).trim();
          if (store.slas.some((x) => x !== s && x.sla_name === name)) return fail("DUPLICATE_NAME");
          s.sla_name = name;
        }
        for (const f of ["flow_ids", "priority", "match_rules", "response_target", "resolve_target", "start_cond", "cancel_cond", "pause_cond", "stop_cond", "reset_cond", "escalation"]) if (body[f] !== undefined) s[f] = body[f];
        if (body.work_hours !== undefined) s.calendar = { ...s.calendar, work_hours: body.work_hours };
        if (body.use_holiday !== undefined) s.calendar = { ...s.calendar, use_holiday: !!body.use_holiday };
        s.row_version++; s.updated_at = nowIso();
        return ok(s);
      }
      if (!m[2] && method === "DELETE") {
        if (s.status === "ENABLED") return fail("STATE_CONFLICT", null, "启用中的 SLA 须先停用再删除");
        if (store.catalogs.some((c) => c.sla_id === s.sla_id)) return fail("IN_USE");
        store.slas = store.slas.filter((x) => x !== s);
        return ok({ deleted: true });
      }
      if (m[2] && method === "POST") {
        if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
        if (!versionOk(s)) return fail("VERSION_CONFLICT");
        if (m[2] === "enable") {
          if (s.status === "ENABLED") return fail("STATE_CONFLICT", null, "SLA 已启用");
          if (!s.flow_ids.length) return invalid("flow_ids", "启用前须至少绑定一个适用流程");
          if (s.flow_ids.some((id) => !store.flows.some((f) => f.flow_id === id && f.status === "PUBLISHED"))) return fail("STATE_CONFLICT", null, "适用流程未发布或已停用");
          s.status = "ENABLED"; s.current_snapshot_id = s.sla_id.replace("SLA", "SLAS") + "-" + (s.row_version + 1);
        } else {
          if (s.status !== "ENABLED") return fail("STATE_CONFLICT", null, "仅启用中的 SLA 可停用");
          s.status = "DISABLED";
        }
        s.row_version++; s.updated_at = nowIso();
        return ok(changed(s.sla_id, s));
      }
      return fail("NOT_FOUND");
    }

    // ---------------- 邮件渠道 ----------------
    if (p === "/api/v1/mail-channels" || p.startsWith("/api/v1/mail-channels/") || p === "/api/v1/mail-inbox" || p.startsWith("/api/v1/mail-inbox/")) {
      if (method === "GET" && !hasRole(user, ["R1", "R5"])) return fail("FORBIDDEN");
      if (p === "/api/v1/mail-inbox" && method === "GET") {
        let list = store.inbox;
        if (q.get("channel_id")) list = list.filter((x) => x.channel_id === q.get("channel_id"));
        const r = page(list.map((x) => ({ ...x, updated_at: x.received_at })), q, ["received_at", "updated_at"], "inbox_id");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        return ok(r);
      }
      if (method !== "GET" && !r1 && !(hasRole(user, ["R5"]) && /\/(confirm|ignore)$/.test(p))) return fail("FORBIDDEN");
      const validateCh = (b, partial) => {
        if (!partial || b.channel_name !== undefined) if (!String(b.channel_name || "").trim()) return ["channel_name", "请填写渠道名称"];
        if (!partial || b.mailbox !== undefined) if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(b.mailbox || ""))) return ["mailbox", "邮箱地址格式不正确"];
        if (!partial || b.protocol !== undefined) if (!["IMAP", "POP3"].includes(b.protocol)) return ["protocol", "收信协议须为 IMAP 或 POP3"];
        if (!partial || b.host !== undefined) if (!String(b.host || "").trim()) return ["host", "请填写收信服务器"];
        if (!partial || b.port !== undefined) if (!Number.isInteger(b.port) || b.port < 1 || b.port > 65535) return ["port", "端口须为 1–65535"];
        if (b.smtp_port !== undefined && b.smtp_port !== null && (!Number.isInteger(b.smtp_port) || b.smtp_port < 1 || b.smtp_port > 65535)) return ["smtp_port", "发信端口须为 1–65535"];
        if (!partial || b.ticket_type !== undefined) if (!["ENTRY", "INCIDENT", "REQUEST"].includes(b.ticket_type)) return ["ticket_type", "工单类型不正确"];
        if (!partial || b.flow_id !== undefined) {
          const f = store.flows.find((x) => x.flow_id === b.flow_id);
          if (!f || f.status !== "PUBLISHED") return ["flow_id", "绑定流程须为已发布流程"];
          if (b.ticket_type && f.flow_type !== b.ticket_type) return ["flow_id", "绑定流程类型与工单类型不一致"];
        }
        if (!partial || b.sender_policy !== undefined) if (!["PLATFORM_USER", "DOMAIN"].includes(b.sender_policy)) return ["sender_policy", "发件人范围不正确"];
        if (b.sender_policy === "DOMAIN" && !(Array.isArray(b.domains) && b.domains.length)) return ["domains", "指定邮箱域名时至少填写一个域名"];
        if (!partial || b.poll_seconds !== undefined) if (!Number.isInteger(b.poll_seconds) || b.poll_seconds < 2 || b.poll_seconds > 3600) return ["poll_seconds", "收取间隔须为 2–3600 秒"];
        if (["INCIDENT", "REQUEST"].includes(b.ticket_type) && !partial && !b.default_biz_id) return ["default_biz_id", "事件、请求渠道须选择默认业务系统"];
        return null;
      };
      if (p === "/api/v1/mail-channels/test" && method === "POST") {
        if (!["IMAP", "POP3", "SMTP"].includes(body.protocol)) return invalid("protocol", "协议须为 IMAP、POP3 或 SMTP");
        if (!String(body.host || "").trim()) return invalid("host", "请填写服务器地址");
        if (!Number.isInteger(body.port) || body.port < 1 || body.port > 65535) return invalid("port", "端口须为 1–65535");
        if (!String(body.username || "").trim()) return invalid("username", "请填写账号");
        const bad = /invalid|fail/i.test(body.host) || body.secret === "wrong";
        const ch = body.channel_id ? store.channels.find((c) => c.channel_id === body.channel_id) : null;
        if (ch && body.protocol !== "SMTP") { ch.conn_status = bad ? "FAILED" : "SUCCESS"; ch.fail_streak = bad ? ch.fail_streak + 1 : 0; }
        return ok({ conn_status: bad ? "FAILED" : "SUCCESS", latency_ms: bad ? 5000 : 120 + (body.port % 50), message: bad ? "连接失败，请检查服务器地址、端口与账号" : "连接成功" });
      }
      if (p === "/api/v1/mail-channels") {
        if (method === "GET") {
          let list = store.channels;
          const k = kwOf(q);
          if (k) list = list.filter((c) => c.channel_name.toLowerCase().includes(k) || c.mailbox.toLowerCase().includes(k));
          const r = page(list, q, ["channel_id", "channel_name", "updated_at"], "channel_id");
          if (r.errors) return fail("VALIDATION_FAILED", r.errors);
          return ok(r);
        }
        if (method === "POST") {
          const e = validateCh(body, false); if (e) return invalid(e[0], e[1]);
          const name = String(body.channel_name).trim();
          if (store.channels.some((c) => c.channel_name === name || c.mailbox === body.mailbox)) return fail("DUPLICATE_NAME");
          const c = { channel_id: nextId("channel", "MAIL"), channel_name: name, mailbox: body.mailbox, protocol: body.protocol, host: body.host, port: body.port, use_tls: body.use_tls !== false,
            username: body.username ?? body.mailbox, secret_masked: "******", smtp_host: body.smtp_host ?? null, smtp_port: body.smtp_port ?? null, smtp_tls: body.smtp_tls !== false,
            ticket_type: body.ticket_type, default_biz_id: body.default_biz_id ?? null, flow_id: body.flow_id, sender_policy: body.sender_policy, domains: body.domains ?? [], mapping: body.mapping ?? [],
            poll_seconds: body.poll_seconds, auto_reply: !!body.auto_reply, status: "DISABLED", conn_status: "UNTESTED", fail_streak: 0, today_created: 0, row_version: 1, updated_at: nowIso() };
          store.channels.push(c);
          return ok(c);
        }
      }
      const m = /^\/api\/v1\/mail-channels\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
      if (!m) return fail("NOT_FOUND");
      const c = store.channels.find((x) => x.channel_id === decodeURIComponent(m[1]));
      if (!c) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") return ok(c);
      if (!m[2] && method === "PUT") {
        if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
        if (!versionOk(c)) return fail("VERSION_CONFLICT");
        const e = validateCh({ ...body, ticket_type: body.ticket_type ?? c.ticket_type }, true); if (e) return invalid(e[0], e[1]);
        if (body.channel_name !== undefined || body.mailbox !== undefined) {
          const name = body.channel_name !== undefined ? String(body.channel_name).trim() : c.channel_name;
          const mb = body.mailbox ?? c.mailbox;
          if (store.channels.some((x) => x !== c && (x.channel_name === name || x.mailbox === mb))) return fail("DUPLICATE_NAME");
        }
        for (const f of ["channel_name", "mailbox", "protocol", "host", "port", "use_tls", "username", "smtp_host", "smtp_port", "smtp_tls", "ticket_type", "default_biz_id", "flow_id", "sender_policy", "domains", "mapping", "poll_seconds", "auto_reply"]) if (body[f] !== undefined) c[f] = f === "channel_name" ? String(body[f]).trim() : body[f];
        if (body.secret) c.secret_masked = "******";
        c.row_version++; c.updated_at = nowIso();
        return ok(c);
      }
      if (!m[2] && method === "DELETE") {
        if (c.status === "ENABLED") return fail("STATE_CONFLICT", null, "启用中的渠道须先停用再删除");
        store.channels = store.channels.filter((x) => x !== c);
        return ok({ deleted: true });
      }
      if (m[2] && method === "POST") {
        if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
        if (!versionOk(c)) return fail("VERSION_CONFLICT");
        if (m[2] === "enable") {
          if (c.status === "ENABLED") return fail("STATE_CONFLICT", null, "渠道已启用");
          if (c.conn_status !== "SUCCESS") return fail("STATE_CONFLICT", null, "启用前须测试连接成功");
          c.status = "ENABLED";
        } else {
          if (c.status !== "ENABLED") return fail("STATE_CONFLICT", null, "仅启用中的渠道可停用");
          c.status = "DISABLED";
        }
        c.row_version++; c.updated_at = nowIso();
        return ok(changed(c.channel_id, c));
      }
      return fail("NOT_FOUND");
    }

    // ---------------- 服务目录 ----------------
    if (p === "/api/v1/catalogs" || p.startsWith("/api/v1/catalogs/") || p === "/api/v1/catalog/templates" || p === "/api/v1/portal/catalogs" || p.startsWith("/api/v1/portal/catalogs/") || p === "/api/v1/catalog-stats") {
      if (p === "/api/v1/catalog/templates" && method === "GET") {
        if (!hasRole(user, ["R1", "R5"])) return fail("FORBIDDEN");
        return ok([{ template_id: "TPL01", name: "标准驻场入场", description: "核心业务系统驻场人员入场申请" }, { template_id: "TPL02", name: "临时入场", description: "短期驻场人员入场申请" }, { template_id: "TPL03", name: "核心区域入场", description: "核心区域作业人员入场申请" }]);
      }
      if (p === "/api/v1/portal/catalogs" && method === "GET") {
        const vis = store.catalogs.filter((c) => c.status === "ONLINE" && (c.node_type === "CATEGORY" || catalogVisible(c, user)));
        const nodes = treeOf(vis).map(function prune(n) { return { ...n, can_submit: n.node_type === "ITEM", children: n.children.map(prune) }; }).filter((n) => n.node_type === "ITEM" || n.children.length);
        return ok({ nodes });
      }
      const pm = /^\/api\/v1\/portal\/catalogs\/([^/]+)$/.exec(p);
      if (pm && method === "GET") {
        const c = store.catalogs.find((x) => x.catalog_id === decodeURIComponent(pm[1]));
        if (!c) return fail("NOT_FOUND");
        if (c.status !== "ONLINE" || !catalogVisible(c, user)) return fail("FORBIDDEN", null, "您没有该服务项的访问权限");
        return ok({ ...c, can_submit: true });
      }
      if (p === "/api/v1/catalog-stats" && method === "GET") {
        if (!hasRole(user, ["R1", "R5"])) return fail("FORBIDDEN");
        const id = q.get("catalog_id");
        const list = store.tickets.filter((x) => !id || x.ticket.catalog_id === id);
        return ok({ catalog_id: id, apply_count: list.length, finished_count: list.filter((x) => ["FINISHED", "CLOSED"].includes(x.ticket.status)).length });
      }
      if (method === "GET" && !hasRole(user, ["R1", "R5"])) return fail("FORBIDDEN");
      if (method !== "GET" && !r1) return fail("FORBIDDEN");
      if (p === "/api/v1/catalogs" && method === "GET") return ok({ nodes: treeOf(store.catalogs) });
      const validateCat = (b, partial, self) => {
        if (!partial || b.name !== undefined) if (!String(b.name || "").trim() || String(b.name).trim().length > 50) return ["name", "请填写目录名称（不超过 50 字）"];
        if (!partial) {
          if (!["CATEGORY", "ITEM"].includes(b.node_type)) return ["node_type", "节点类型须为分类或服务项"];
          if (!Array.isArray(b.acl) || !b.acl.length) return ["acl", "请设置访问权限"];
        }
        if (b.parent_id) {
          const par = store.catalogs.find((x) => x.catalog_id === b.parent_id);
          if (!par) return ["parent_id", "上级目录不存在"];
          if (par.node_type !== "CATEGORY") return ["parent_id", "上级只能是分类"];
          if (self && b.parent_id === self.catalog_id) return ["parent_id", "上级不能是自己"];
        }
        const type = partial && self ? self.node_type : b.node_type;
        if (type === "ITEM" && (!partial || b.flow_id !== undefined)) {
          const f = store.flows.find((x) => x.flow_id === b.flow_id);
          if (!f || f.status !== "PUBLISHED") return ["flow_id", "服务项须绑定已发布流程"];
        }
        if (b.sla_id) {
          const s = store.slas.find((x) => x.sla_id === b.sla_id);
          if (!s || s.status !== "ENABLED") return ["sla_id", "只能关联启用中的 SLA"];
        }
        if (b.description && String(b.description).length > 200) return ["description", "服务说明不超过 200 字"];
        return null;
      };
      if (p === "/api/v1/catalogs" && method === "POST") {
        const e = validateCat(body, false); if (e) return invalid(e[0], e[1]);
        const name = String(body.name).trim();
        const parent = body.parent_id || null;
        if (store.catalogs.some((c) => (c.parent_id || null) === parent && c.name === name)) return fail("DUPLICATE_NAME");
        const siblings = store.catalogs.filter((c) => (c.parent_id || null) === parent);
        const c = { catalog_id: nextId("catalog", "CAT"), parent_id: parent, node_type: body.node_type, name, template_id: body.template_id ?? null, flow_id: body.node_type === "ITEM" ? body.flow_id : null, sla_id: body.node_type === "ITEM" ? body.sla_id ?? null : null, biz_scope: body.biz_scope ?? [], acl: body.acl, status: "OFFLINE", sort_no: body.sort_no ?? siblings.length + 1, description: body.description ?? null, icon: body.icon ?? null, row_version: 1, updated_at: nowIso() };
        store.catalogs.push(c);
        return ok(c);
      }
      const m = /^\/api\/v1\/catalogs\/([^/]+)(?:\/(online|offline))?$/.exec(p);
      if (!m) return fail("NOT_FOUND");
      const c = store.catalogs.find((x) => x.catalog_id === decodeURIComponent(m[1]));
      if (!c) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") return ok(c);
      if (!m[2] && method === "PUT") {
        if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
        if (!versionOk(c)) return fail("VERSION_CONFLICT");
        if (body.node_type !== undefined && body.node_type !== c.node_type) return invalid("node_type", "节点类型创建后不可修改");
        const e = validateCat(body, true, c); if (e) return invalid(e[0], e[1]);
        if (body.name !== undefined) {
          const name = String(body.name).trim();
          const parent = body.parent_id !== undefined ? body.parent_id || null : c.parent_id;
          if (store.catalogs.some((x) => x !== c && (x.parent_id || null) === parent && x.name === name)) return fail("DUPLICATE_NAME");
          c.name = name;
        }
        for (const f of ["parent_id", "template_id", "flow_id", "sla_id", "biz_scope", "acl", "sort_no", "description", "icon"]) if (body[f] !== undefined) c[f] = f === "parent_id" ? body[f] || null : body[f];
        c.row_version++; c.updated_at = nowIso();
        return ok(c);
      }
      if (!m[2] && method === "DELETE") {
        if (c.status === "ONLINE") return fail("STATE_CONFLICT", null, "已上架的目录须先下架再删除");
        if (store.catalogs.some((x) => x.parent_id === c.catalog_id)) return fail("IN_USE", null, "分类下仍有子节点，不能删除");
        store.catalogs = store.catalogs.filter((x) => x !== c);
        return ok({ deleted: true });
      }
      if (m[2] && method === "POST") {
        if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
        if (!versionOk(c)) return fail("VERSION_CONFLICT");
        if (m[2] === "online") {
          if (c.status === "ONLINE") return fail("STATE_CONFLICT", null, "目录已上架");
          if (c.parent_id) { const par = store.catalogs.find((x) => x.catalog_id === c.parent_id); if (par && par.status !== "ONLINE") return fail("STATE_CONFLICT", null, "上级分类未上架"); }
          if (c.node_type === "ITEM" && !store.flows.some((f) => f.flow_id === c.flow_id && f.status === "PUBLISHED")) return fail("STATE_CONFLICT", null, "绑定流程不可用");
          c.status = "ONLINE";
        } else {
          if (c.status !== "ONLINE") return fail("STATE_CONFLICT", null, "目录已下架");
          c.status = "OFFLINE";
        }
        c.row_version++; c.updated_at = nowIso();
        return ok(changed(c.catalog_id, c));
      }
      return fail("NOT_FOUND");
    }

    // ---------------- 满意度回访 ----------------
    if (/^\/api\/v1\/(surveys|survey-triggers|survey-respondents|survey-followups)(\/|$)/.test(p) || p === "/api/v1/satisfaction/stats") {
      const followupWrite = /\/survey-followups\/[^/]+\/finish$/.test(p);
      if (method === "GET" && !hasRole(user, ["R1", "R5"])) return fail("FORBIDDEN");
      if (method !== "GET" && !(r1 || (followupWrite && hasRole(user, ["R5"])))) return fail("FORBIDDEN");

      if (p === "/api/v1/satisfaction/stats") {
        if (!q.get("from") || !q.get("to")) return invalid("from", "须提供统计起止时间");
        const submitted = store.answers.filter((a) => a.status === "SUBMITTED");
        const sat = submitted.filter((a) => a.total_score >= 80);
        const tickets = [...new Set(submitted.map((a) => a.ticket_no))];
        const satTickets = tickets.filter((no) => { const xs = submitted.filter((a) => a.ticket_no === no); return xs.reduce((s, a) => s + a.total_score, 0) / xs.length >= 80; });
        const pct = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : 0);
        return ok({ by_answer: { total: submitted.length, satisfied: sat.length, rate: pct(sat.length, submitted.length) }, by_ticket: { total: tickets.length, satisfied: satTickets.length, rate: pct(satTickets.length, tickets.length) }, groups: [], stat_cutoff: nowIso() });
      }

      const surveyOut = (s) => { const ans = store.answers.filter((a) => a.survey_id === s.survey_id && a.status === "SUBMITTED"); return { ...s, release: { survey_version: s.current_survey_version, scale: s.scale, valid_days: s.valid_days }, answer_count: ans.length, avg_score: ans.length ? Math.round((ans.reduce((x, a) => x + a.total_score, 0) / ans.length) * 100) / 100 : null }; };
      if (p === "/api/v1/surveys" || p.startsWith("/api/v1/surveys/")) {
        if (p === "/api/v1/surveys" && method === "GET") {
          let list = store.surveys;
          const k = kwOf(q);
          if (k) list = list.filter((s) => s.name.toLowerCase().includes(k));
          const r = page(list, q, ["survey_id", "name", "priority", "updated_at"], "survey_id");
          if (r.errors) return fail("VALIDATION_FAILED", r.errors);
          return ok({ ...r, items: r.items.map(surveyOut) });
        }
        if (p === "/api/v1/surveys" && method === "POST") {
          const name = String(body.name || "").trim();
          if (!name || name.length > 50) return invalid("name", "请填写问卷名称（不超过 50 字）");
          if (!Number.isInteger(body.priority) || body.priority < 1 || body.priority > 99) return invalid("priority", "优先级须为 1–99 的整数");
          if (!Array.isArray(body.dimensions) || body.dimensions.length < 1 || body.dimensions.length > 8) return invalid("dimensions", "评价维度须为 1–8 项");
          if (![5, 10].includes(body.scale)) return invalid("scale", "评分制度须为 5 分制或 10 分制");
          if (store.surveys.some((s) => s.name === name)) return fail("DUPLICATE_NAME");
          const status = body.status === "ENABLED" ? "ENABLED" : "DISABLED";
          const s = { survey_id: nextId("survey", "SV"), name, priority: body.priority, description: body.description ?? null, status, current_survey_version: 1, scale: body.scale, valid_days: body.valid_days ?? 7, suggest_show: body.suggest_show !== false, suggest_required_low: body.suggest_required_low !== false,
            dimensions: body.dimensions.map((d, i) => ({ dim_id: d.dim_id || "D" + (i + 1), dim_name: String(d.dim_name || d).trim(), sort_no: i + 1, required: d.required !== false })), row_version: 1, updated_at: nowIso() };
          store.surveys.push(s);
          return ok(surveyOut(s));
        }
        const m = /^\/api\/v1\/surveys\/([^/]+)(?:\/(enable|disable|results))?$/.exec(p);
        if (!m) return fail("NOT_FOUND");
        const s = store.surveys.find((x) => x.survey_id === decodeURIComponent(m[1]));
        if (!s) return fail("NOT_FOUND");
        if (!m[2] && method === "GET") return ok(surveyOut(s));
        if (m[2] === "results" && method === "GET") {
          const ans = store.answers.filter((a) => a.survey_id === s.survey_id);
          const sub = ans.filter((a) => a.status === "SUBMITTED");
          return ok({
            dims: s.dimensions.map((d) => { const vs = sub.map((a) => a.scores[d.dim_id]).filter((v) => typeof v === "number"); return { dim_id: d.dim_id, dim_name: d.dim_name, avg: vs.length ? Math.round((vs.reduce((x, v) => x + v, 0) / vs.length) * 100) / 100 : null }; }),
            distribution: [1, 2, 3, 4, 5].map((n) => ({ score: n, count: sub.filter((a) => Math.round((a.total_score / 100) * s.scale) === n).length })),
            suggestions: sub.filter((a) => a.suggestion).map((a) => ({ answer_id: a.answer_id, suggestion: a.suggestion })),
            answers: ans.map((a) => ({ ...a, respondent_name: nameOf(a.respondent_id), ticket_title: (store.tickets.find((x) => x.ticket.ticket_no === a.ticket_no) || { ticket: {} }).ticket.title || null })),
          });
        }
        if (!m[2] && method === "PUT") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (!versionOk(s)) return fail("VERSION_CONFLICT");
          if (body.name !== undefined) {
            const name = String(body.name).trim();
            if (!name || name.length > 50) return invalid("name", "请填写问卷名称（不超过 50 字）");
            if (store.surveys.some((x) => x !== s && x.name === name)) return fail("DUPLICATE_NAME");
            s.name = name;
          }
          if (body.priority !== undefined && (!Number.isInteger(body.priority) || body.priority < 1 || body.priority > 99)) return invalid("priority", "优先级须为 1–99 的整数");
          const dimsChanged = Array.isArray(body.dimensions) && JSON.stringify(body.dimensions.map((d) => d.dim_name || d)) !== JSON.stringify(s.dimensions.map((d) => d.dim_name));
          if (Array.isArray(body.dimensions)) {
            if (body.dimensions.length < 1 || body.dimensions.length > 8) return invalid("dimensions", "评价维度须为 1–8 项");
            s.dimensions = body.dimensions.map((d, i) => ({ dim_id: d.dim_id || "D" + (i + 1), dim_name: String(d.dim_name || d).trim(), sort_no: i + 1, required: d.required !== false }));
          }
          for (const f of ["priority", "description", "scale", "valid_days", "suggest_show", "suggest_required_low"]) if (body[f] !== undefined) s[f] = body[f];
          if (dimsChanged || body.valid_days !== undefined) s.current_survey_version++;
          s.row_version++; s.updated_at = nowIso();
          return ok(surveyOut(s));
        }
        if (!m[2] && method === "DELETE") {
          if (store.triggers.some((t) => t.survey_id === s.survey_id)) return fail("IN_USE");
          store.surveys = store.surveys.filter((x) => x !== s);
          return ok({ deleted: true });
        }
        if ((m[2] === "enable" || m[2] === "disable") && method === "POST") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (!versionOk(s)) return fail("VERSION_CONFLICT");
          if (m[2] === "enable" && !s.dimensions.length) return invalid("dimensions", "至少有一个评价维度才能启用");
          s.status = m[2] === "enable" ? "ENABLED" : "DISABLED";
          s.row_version++; s.updated_at = nowIso();
          return ok(changed(s.survey_id, s));
        }
        return fail("NOT_FOUND");
      }

      if (p === "/api/v1/survey-triggers" || p.startsWith("/api/v1/survey-triggers/")) {
        const out = (t) => ({ ...t, survey_name: (store.surveys.find((s) => s.survey_id === t.survey_id) || {}).name || null, respondent_name: (store.respondents.find((r) => r.respondent_id === t.respondent_id) || {}).name || null });
        if (p === "/api/v1/survey-triggers" && method === "GET") {
          let list = store.triggers;
          const k = kwOf(q);
          if (k) list = list.filter((t) => t.name.toLowerCase().includes(k));
          const r = page(list, q, ["trigger_id", "name", "updated_at"], "trigger_id");
          if (r.errors) return fail("VALIDATION_FAILED", r.errors);
          return ok({ ...r, items: r.items.map(out) });
        }
        const validateTr = (b, partial) => {
          if (!partial || b.name !== undefined) if (!String(b.name || "").trim()) return ["name", "请填写规则名称"];
          if (!partial || b.survey_id !== undefined) if (!store.surveys.some((s) => s.survey_id === b.survey_id && s.status === "ENABLED")) return ["survey_id", "关联问卷须为已启用问卷"];
          if (!partial || b.events !== undefined) if (!Array.isArray(b.events) || !b.events.length || b.events.some((e) => !["FINISHED", "CLOSED", "TERMINATED"].includes(e))) return ["events", "触发事件须选择工单结束、关闭或终止"];
          if (!partial || b.scope_mode !== undefined) if (!["ALL", "INCLUDE", "EXCLUDE"].includes(b.scope_mode)) return ["scope_mode", "生效流程方式不正确"];
          if (["INCLUDE", "EXCLUDE"].includes(b.scope_mode) && !(Array.isArray(b.flow_ids) && b.flow_ids.length)) return ["flow_ids", "请选择流程范围"];
          if (!partial || b.respondent_id !== undefined) if (!store.respondents.some((r) => r.respondent_id === b.respondent_id)) return ["respondent_id", "填写人方案不存在"];
          if (b.delay_min !== undefined && (!Number.isInteger(b.delay_min) || b.delay_min < 0 || b.delay_min > 10080)) return ["delay_min", "发送延迟须为 0–10080 分钟"];
          if (b.sample_pct !== undefined && (!Number.isInteger(b.sample_pct) || b.sample_pct < 1 || b.sample_pct > 100)) return ["sample_pct", "抽样比例须为 1–100"];
          if (b.cooldown !== undefined && (!Number.isInteger(b.cooldown) || b.cooldown < 1 || b.cooldown > 20)) return ["cooldown", "同日任务上限须为 1–20"];
          return null;
        };
        if (p === "/api/v1/survey-triggers" && method === "POST") {
          const e = validateTr(body, false); if (e) return invalid(e[0], e[1]);
          const name = String(body.name).trim();
          if (store.triggers.some((t) => t.name === name)) return fail("DUPLICATE_NAME");
          const t = { trigger_id: nextId("trigger", "TRG"), name, survey_id: body.survey_id, respondent_id: body.respondent_id, events: body.events, scope_mode: body.scope_mode, flow_ids: body.flow_ids ?? [], delay_min: body.delay_min ?? 0, sample_pct: body.sample_pct ?? 100, cooldown: body.cooldown ?? 3, status: body.status === "DISABLED" ? "DISABLED" : "ENABLED", row_version: 1, updated_at: nowIso() };
          store.triggers.push(t);
          return ok(out(t));
        }
        const m = /^\/api\/v1\/survey-triggers\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
        if (!m) return fail("NOT_FOUND");
        const t = store.triggers.find((x) => x.trigger_id === decodeURIComponent(m[1]));
        if (!t) return fail("NOT_FOUND");
        if (!m[2] && method === "GET") return ok(out(t));
        if (!m[2] && method === "PUT") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (!versionOk(t)) return fail("VERSION_CONFLICT");
          const e = validateTr(body, true); if (e) return invalid(e[0], e[1]);
          for (const f of ["name", "survey_id", "respondent_id", "events", "scope_mode", "flow_ids", "delay_min", "sample_pct", "cooldown"]) if (body[f] !== undefined) t[f] = f === "name" ? String(body[f]).trim() : body[f];
          t.row_version++; t.updated_at = nowIso();
          return ok(out(t));
        }
        if (!m[2] && method === "DELETE") { store.triggers = store.triggers.filter((x) => x !== t); return ok({ deleted: true }); }
        if (m[2] && method === "POST") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (!versionOk(t)) return fail("VERSION_CONFLICT");
          t.status = m[2] === "enable" ? "ENABLED" : "DISABLED";
          t.row_version++; t.updated_at = nowIso();
          return ok(changed(t.trigger_id, t));
        }
        return fail("NOT_FOUND");
      }

      if (p === "/api/v1/survey-respondents" || p.startsWith("/api/v1/survey-respondents/")) {
        if (p === "/api/v1/survey-respondents" && method === "GET") {
          let list = store.respondents;
          const k = kwOf(q);
          if (k) list = list.filter((r) => r.name.toLowerCase().includes(k));
          const r = page(list, q, ["respondent_id", "name", "updated_at"], "respondent_id");
          if (r.errors) return fail("VALIDATION_FAILED", r.errors);
          return ok(r);
        }
        const validateRp = (b, partial) => {
          if (!partial || b.name !== undefined) if (!String(b.name || "").trim()) return ["name", "请填写方案名称"];
          if (!partial || b.type !== undefined) {
            if (!Array.isArray(b.type) || !b.type.length || b.type.some((x) => !["USER", "GROUP", "TICKET_ROLE"].includes(x))) return ["type", "填写人类型须选择个人、用户组或工单相关人"];
            if (b.type.includes("USER") && !(Array.isArray(b.user_ids) && b.user_ids.length)) return ["user_ids", "选择个人时至少一人"];
            if (b.type.includes("GROUP") && !(Array.isArray(b.group_ids) && b.group_ids.length)) return ["group_ids", "选择用户组时至少一组"];
            if (b.type.includes("GROUP") && !["ALL", "ANY"].includes(b.group_mode)) return ["group_mode", "请选择组内填写方式"];
            if (b.type.includes("TICKET_ROLE") && !(Array.isArray(b.ticket_roles) && b.ticket_roles.length)) return ["ticket_roles", "请选择工单相关人"];
          }
          return null;
        };
        if (p === "/api/v1/survey-respondents" && method === "POST") {
          const e = validateRp(body, false); if (e) return invalid(e[0], e[1]);
          const name = String(body.name).trim();
          if (store.respondents.some((r) => r.name === name)) return fail("DUPLICATE_NAME");
          const r = { respondent_id: nextId("respondent", "RSP"), name, current_respondent_version: 1, row_version: 1, updated_at: nowIso(), config: { type: body.type, user_ids: body.user_ids ?? [], group_ids: body.group_ids ?? [], ticket_roles: body.ticket_roles ?? [], group_mode: body.group_mode ?? null, exclude_handlers: body.exclude_handlers !== false } };
          store.respondents.push(r);
          return ok(r);
        }
        const m = /^\/api\/v1\/survey-respondents\/([^/]+)$/.exec(p);
        if (!m) return fail("NOT_FOUND");
        const r = store.respondents.find((x) => x.respondent_id === decodeURIComponent(m[1]));
        if (!r) return fail("NOT_FOUND");
        if (method === "GET") return ok(r);
        if (method === "PUT") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (!versionOk(r)) return fail("VERSION_CONFLICT");
          const e = validateRp({ ...r.config, ...body }, true); if (e) return invalid(e[0], e[1]);
          if (body.name !== undefined) r.name = String(body.name).trim();
          for (const f of ["type", "user_ids", "group_ids", "ticket_roles", "group_mode", "exclude_handlers"]) if (body[f] !== undefined) r.config = { ...r.config, [f]: body[f] };
          r.current_respondent_version++; r.row_version++; r.updated_at = nowIso();
          return ok(r);
        }
        if (method === "DELETE") {
          if (store.triggers.some((t) => t.respondent_id === r.respondent_id)) return fail("IN_USE");
          store.respondents = store.respondents.filter((x) => x !== r);
          return ok({ deleted: true });
        }
        return fail("NOT_FOUND");
      }

      if (p === "/api/v1/survey-followups" || p.startsWith("/api/v1/survey-followups/")) {
        const out = (f) => {
          const a = store.answers.find((x) => x.answer_id === f.answer_id) || {};
          const tk = store.tickets.find((x) => x.ticket.ticket_no === a.ticket_no);
          return { ...f, ticket_no: a.ticket_no ?? null, ticket_title: tk ? tk.ticket.title : null, survey_id: a.survey_id ?? null, respondent_id: a.respondent_id ?? null, respondent_name: a.respondent_id ? nameOf(a.respondent_id) : null, total_score: a.total_score ?? null, suggestion: a.suggestion ?? null, submitted_at: a.submitted_at ?? null, operator_name: f.operator_id ? nameOf(f.operator_id) : null };
        };
        if (p === "/api/v1/survey-followups" && method === "GET") {
          let list = store.followups.map(out);
          const k = kwOf(q);
          if (k) list = list.filter((f) => [f.ticket_no, f.ticket_title, f.respondent_name].some((s) => String(s || "").toLowerCase().includes(k)));
          if (q.get("status")) list = list.filter((f) => f.status === q.get("status"));
          const r = page(list, q, ["followup_id", "updated_at", "status"], "followup_id");
          if (r.errors) return fail("VALIDATION_FAILED", r.errors);
          return ok(r);
        }
        const m = /^\/api\/v1\/survey-followups\/([^/]+)\/finish$/.exec(p);
        if (m && method === "POST") {
          const f = store.followups.find((x) => x.followup_id === decodeURIComponent(m[1]));
          if (!f) return fail("NOT_FOUND");
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (!versionOk(f)) return fail("VERSION_CONFLICT");
          if (f.status === "DONE") return fail("STATE_CONFLICT", null, "该回访已登记，不能重复登记");
          if (!String(body.result || "").trim()) return invalid("result", "请填写回访结果");
          f.status = "DONE"; f.result = String(body.result).trim(); f.operator_id = user.user_id; f.finished_at = nowIso();
          f.row_version++; f.updated_at = nowIso();
          return ok(changed(f.followup_id, f));
        }
        return fail("NOT_FOUND");
      }
    }
    return fail("NOT_FOUND");
  };
}
