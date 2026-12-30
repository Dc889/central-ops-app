#!/usr/bin/env node
// P3 服务主线契约验收：入场流程（1-01、1-10）、SLA 策略（1-02）、服务目录与受限目录权限（1-03、1-E13）、
// 入场工单提交与审批流转（1-04、1-05、1-07、1-11、1-12）、回避拦截、邮件渠道（1-08）、
// 问卷与触发规则（7-01、7-03）、填写人方案（7-02）、满意度统计（7-06）、低分回访登记（7-07）、非法参数 422 与演示轮次校验。
// 接口路径、字段与错误码依据 docs/architecture/03_前后端接口协议与后端函数清单.md 第 1、4、9 章。
// 目标地址：--target=<地址> 优先，其次环境变量 VERIFY_TARGET，默认 http://127.0.0.1:4010（Mock）。
// 演示账号口令：环境变量 VERIFY_PASSWORD，其次 MOCK_PASSWORD，默认与 Mock 一致。
// 用例新建的临时数据在用例结束时清理；全部通过退出码 0，任一失败退出码 1。

const DEFAULT_TARGET = "http://127.0.0.1:4010";
const TIMEOUT_MS = 10000;

function resolveTarget(argv, env) {
  let target = env.VERIFY_TARGET || DEFAULT_TARGET;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--target=")) target = a.slice("--target=".length);
    else if (a === "--target" && argv[i + 1]) target = argv[++i];
  }
  return target.replace(/\/+$/, "");
}

const TARGET = resolveTarget(process.argv.slice(2), process.env);
const PASSWORD = process.env.VERIFY_PASSWORD || process.env.MOCK_PASSWORD || "Mock@2026demo";

class CheckError extends Error {}
function expect(cond, reason) { if (!cond) throw new CheckError(reason); }
function show(v) {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s && s.length > 240 ? s.slice(0, 240) + "…" : String(s);
}

const epochs = new Map();

async function call(method, path, { cookie, body, epoch, noRequestId = false } = {}) {
  const requestId = crypto.randomUUID();
  const headers = { Accept: "application/json" };
  if (!noRequestId) headers["X-Request-Id"] = requestId;
  if (cookie) headers.Cookie = cookie;
  if (epoch !== undefined) headers["X-Reset-Epoch"] = String(epoch);
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(TARGET + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const cause = e && e.cause && (e.cause.code || e.cause.message);
    throw new CheckError("无法连接 " + TARGET + path + "（" + (cause || (e && e.name) || "请求失败") + "）");
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  return { status: res.status, json, text, setCookies };
}

function expectEnvelope(r) {
  expect(r.json && typeof r.json === "object", "响应不是 JSON 对象：" + show(r.text));
  for (const k of ["code", "message", "data", "errors", "request_id", "server_time"]) expect(k in r.json, "响应体缺少统一信封字段 " + k + "：" + show(r.json));
  expect(Array.isArray(r.json.errors), "响应体 errors 不是数组：" + show(r.json.errors));
  expect(typeof r.json.server_time === "string" && /\+08:00$/.test(r.json.server_time), "响应体 server_time 不是带 +08:00 的时间：" + show(r.json.server_time));
}

function expectOk(r, label) {
  expect(r.status === 200, label + " 期望 HTTP 200，实际 " + r.status + "：" + show(r.text));
  expectEnvelope(r);
  expect(r.json.code === "OK", label + " 期望 code=OK，实际 " + show(r.json.code));
  return r.json.data;
}

function expectError(r, status, code, label) {
  expect(r.status === status, label + " 期望 HTTP " + status + "，实际 " + r.status + "：" + show(r.text));
  expectEnvelope(r);
  expect(r.json.code === code, label + " 期望 code=" + code + "，实际 " + show(r.json.code));
}

function expectRejected(r, label) {
  expect(r.status >= 400 && r.status < 500, label + " 期望 4xx 拒绝，实际 " + r.status + "：" + show(r.text));
  expectEnvelope(r);
  expect(r.json.code !== "OK", label + " 期望非 OK 错误码");
}

function expectPage(r, label) {
  const d = expectOk(r, label);
  expect(d && Array.isArray(d.items), label + " 返回 data.items 不是数组：" + show(d));
  expect(Number.isInteger(d.total) && d.total >= 0, label + " 返回 data.total 不是非负整数");
  expect([20, 50, 100].includes(d.page_size), label + " 返回 data.page_size 不是 20、50 或 100：" + show(d.page_size));
  return d;
}

function sessionCookie(r) {
  for (const c of r.setCookies) {
    const m = /^\s*OPS_SID=([^;]*)/.exec(c);
    if (m && m[1]) return "OPS_SID=" + m[1];
  }
  return null;
}

async function loginAs(username) {
  const r = await call("POST", "/api/v1/auth/login", { body: { username, password: PASSWORD } });
  expectOk(r, username + " 登录");
  const cookie = sessionCookie(r);
  expect(cookie, username + " 登录成功但未下发 OPS_SID");
  const me = await call("GET", "/api/v1/auth/me", { cookie });
  const e = me.json && me.json.data && me.json.data.reset_epoch;
  epochs.set(cookie, Number.isInteger(e) ? e : 1);
  return cookie;
}

const write = (cookie, method, path, body, epoch) => call(method, path, { cookie, body: body ?? {}, epoch: epoch === undefined ? epochs.get(cookie) : epoch });
const get = (cookie, path) => call("GET", path, { cookie });

async function logout(cookie) {
  try { await call("POST", "/api/v1/auth/logout", { cookie, epoch: epochs.get(cookie) }); } catch {}
}

const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function ticketDetail(cookie, no) {
  return expectOk(await get(cookie, "/api/v1/tickets/" + no), "查询工单详情 " + no);
}

async function createEntryTicket(cookie, extra = {}) {
  const body = { ticket_type: "ENTRY", flow_id: "FL000001", biz_id: "BIZ-001", person_id: "P000102", plan_entry_date: "2027-01-05", plan_leave_date: "2027-07-05", reason: "验收用入场申请", ...extra };
  return expectOk(await write(cookie, "POST", "/api/v1/tickets", body), "提交入场工单");
}

const cases = [
  {
    id: "P3-01", name: "入场流程：新建草稿、发布前校验、发布后版本为 1（1-01）",
    async run() {
      const admin = await loginAs("admin01");
      let id = null;
      try {
        const f = expectOk(await write(admin, "POST", "/api/v1/flows", { flow_name: "验收常驻入场流程 " + stamp(), flow_type: "ENTRY", entry_type: "RESIDENT" }), "新建流程草稿");
        id = f.flow_id;
        expect(f.status === "DRAFT" && f.current_flow_version === 0, "新建流程期望 DRAFT 且版本 0，实际 " + show([f.status, f.current_flow_version]));
        const kinds = (f.stages || []).map((s) => s.stage_kind).join(",");
        expect(kinds === "BG_CHECK,INTERVIEW,TRAINING,ENTRY_CHECK", "入场流程四阶段顺序不符：" + kinds);
        const again = expectOk(await get(admin, "/api/v1/flows/" + id), "再次查询草稿");
        expect(again.status === "DRAFT" && again.current_flow_version === 0, "草稿保存后状态或版本变化");
        const v = expectOk(await write(admin, "POST", "/api/v1/flows/" + id + "/validate", {}), "发布前校验");
        expect(v.pass === true, "发布前校验未通过：" + show(v.errors));
        const p = expectOk(await write(admin, "POST", "/api/v1/flows/" + id + "/publish", { row_version: again.row_version }), "发布流程");
        expect(p.status === "PUBLISHED", "发布后状态期望 PUBLISHED，实际 " + show(p.status));
        const after = expectOk(await get(admin, "/api/v1/flows/" + id), "查询已发布流程");
        expect(after.current_flow_version === 1, "发布后流程版本期望 1，实际 " + show(after.current_flow_version));
        expectPage(await get(admin, "/api/v1/flows?page=1&page_size=20&flow_type=ENTRY"), "流程列表");
      } finally {
        if (id) {
          const cur = await get(admin, "/api/v1/flows/" + id);
          if (cur.json?.data?.status === "PUBLISHED") await write(admin, "POST", "/api/v1/flows/" + id + "/disable", { row_version: cur.json.data.row_version });
          await write(admin, "DELETE", "/api/v1/flows/" + id);
        }
        await logout(admin);
      }
    },
  },
  {
    id: "P3-02", name: "SLA 策略：新建、启用、试算跨周末截止时间、修改与停用（1-02、1-10）",
    async run() {
      const admin = await loginAs("admin01");
      let id = null;
      try {
        const s = expectOk(await write(admin, "POST", "/api/v1/slas", {
          sla_name: "验收核心业务入场服务 " + stamp(), flow_ids: ["FL000001"], priority: 10, use_holiday: true,
          match_rules: { logic: "AND", conditions: [{ field: "biz_level", op: "EQ", value: "L1" }] },
          response_target: { value: 2, unit: "HOUR" }, resolve_target: { value: 24, unit: "HOUR" },
          start_cond: { response: "SUBMITTED", resolve: "SUBMITTED" }, cancel_cond: "CANCEL_ON_ABORT", stop_cond: { response: "STAGE_ACCEPTED", resolve: "FINISHED" },
        }), "新建 SLA");
        id = s.sla_id;
        expect(s.status === "DRAFT", "新建 SLA 期望 DRAFT，实际 " + show(s.status));
        const en = expectOk(await write(admin, "POST", "/api/v1/slas/" + id + "/enable", { row_version: s.row_version }), "启用 SLA");
        expect(en.status === "ENABLED", "启用后状态期望 ENABLED，实际 " + show(en.status));
        const list = expectPage(await get(admin, "/api/v1/slas?page_size=100"), "SLA 列表");
        expect(list.items.some((x) => x.sla_id === id && x.status === "ENABLED"), "启用后的 SLA 未出现在列表");
        // 2026-12-31 是周四；周五 16:00 起算 24 个工作小时应跨过周末。
        const sim = expectOk(await write(admin, "POST", "/api/v1/slas/simulate", { config: { calendar: { work_hours: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }], use_holiday: true }, resolve_target: { value: 24, unit: "HOUR" } }, start_at: "2027-01-08T16:00:00+08:00" }), "SLA 试算");
        expect(typeof sim.due_at === "string" && /\+08:00$/.test(sim.due_at), "试算截止时间不是 +08:00：" + show(sim.due_at));
        expect(sim.due_at.slice(0, 10) >= "2027-01-13", "周五 16:00 起算 24 个工作小时应跨周末到下周三之后，实际 " + sim.due_at);
        const cur = expectOk(await get(admin, "/api/v1/slas/" + id), "查询 SLA 详情");
        const up = expectOk(await write(admin, "PUT", "/api/v1/slas/" + id, { row_version: cur.row_version, priority: 20 }), "修改 SLA 优先级");
        expect(up.priority === 20, "修改后优先级期望 20，实际 " + show(up.priority));
        const dis = expectOk(await write(admin, "POST", "/api/v1/slas/" + id + "/disable", { row_version: up.row_version }), "停用 SLA");
        expect(dis.status === "DISABLED", "停用后状态期望 DISABLED，实际 " + show(dis.status));
      } finally {
        if (id) await write(admin, "DELETE", "/api/v1/slas/" + id);
        await logout(admin);
      }
    },
  },
  {
    id: "P3-03", name: "服务目录：新建、编辑、上架下架、受限目录权限与越权拦截（1-03、1-E13）",
    async run() {
      const admin = await loginAs("admin01");
      const desk = await loginAs("desk01");
      const ops = await loginAs("ops01");
      let id = null;
      try {
        expectOk(await get(admin, "/api/v1/catalog/templates"), "目录模板");
        const c = expectOk(await write(admin, "POST", "/api/v1/catalogs", {
          name: "验收受限入场 " + stamp(), parent_id: "CAT000001", node_type: "ITEM", flow_id: "FL000001", sla_id: "SLA000001", biz_scope: ["BIZ-001"],
          acl: [{ subject_type: "ROLE", subject_id: "R1" }],
        }), "新建受限服务项");
        id = c.catalog_id;
        expect(c.status === "OFFLINE", "新建目录默认期望 OFFLINE，实际 " + show(c.status));
        const up = expectOk(await write(admin, "PUT", "/api/v1/catalogs/" + id, { row_version: c.row_version, description: "仅运维管理员可申请" }), "编辑目录");
        expect(up.description === "仅运维管理员可申请", "编辑后说明未更新");
        const on = expectOk(await write(admin, "POST", "/api/v1/catalogs/" + id + "/online", { row_version: up.row_version }), "上架目录");
        expect(on.status === "ONLINE", "上架后状态期望 ONLINE，实际 " + show(on.status));
        const tree = expectOk(await get(admin, "/api/v1/catalogs"), "管理端目录树");
        expect(Array.isArray(tree.nodes), "目录树缺少 nodes");
        const flat = [];
        const walk = (ns) => (ns || []).forEach((n) => { flat.push(n); walk(n.children); });
        walk(expectOk(await get(desk, "/api/v1/portal/catalogs"), "服务台坐席浏览目录").nodes);
        expect(!flat.some((n) => n.catalog_id === id), "受限目录对未授权的 desk01 可见");
        expectError(await get(desk, "/api/v1/portal/catalogs/" + id), 403, "FORBIDDEN", "未授权用户查看受限服务项");
        expectError(await write(desk, "POST", "/api/v1/tickets", { ticket_type: "ENTRY", catalog_id: id, biz_id: "BIZ-001", person_id: "P000103", plan_entry_date: "2027-01-05", plan_leave_date: "2027-07-05" }), 403, "FORBIDDEN", "未授权用户经受限目录提单");
        const mine = [];
        flat.length = 0;
        walk(expectOk(await get(admin, "/api/v1/portal/catalogs"), "管理员浏览目录").nodes);
        expect(flat.some((n) => n.catalog_id === id), "受限目录对授权的 admin01 不可见");
        expectError(await write(ops, "POST", "/api/v1/catalogs", { name: "越权目录", node_type: "CATEGORY", acl: [{ subject_type: "ALL" }] }), 403, "FORBIDDEN", "非管理员新建目录");
        expectError(await write(admin, "POST", "/api/v1/catalogs/" + id + "/online", { row_version: on.row_version }), 409, "STATE_CONFLICT", "重复上架");
        const off = expectOk(await write(admin, "POST", "/api/v1/catalogs/" + id + "/offline", { row_version: on.row_version }), "下架目录");
        expect(off.status === "OFFLINE", "下架后状态期望 OFFLINE，实际 " + show(off.status));
      } finally {
        if (id) {
          const cur = await get(admin, "/api/v1/catalogs/" + id);
          if (cur.json?.data?.status === "ONLINE") await write(admin, "POST", "/api/v1/catalogs/" + id + "/offline", { row_version: cur.json.data.row_version });
          await write(admin, "DELETE", "/api/v1/catalogs/" + id);
        }
        await logout(admin); await logout(desk); await logout(ops);
      }
    },
  },
  {
    id: "P3-04", name: "入场工单：提交、受理、逐阶段审批至已结束（1-04、1-05、1-07）",
    async run() {
      const admin = await loginAs("admin01");
      const desk = await loginAs("desk01");
      try {
        const c = await createEntryTicket(desk, { catalog_id: "CAT000003", flow_id: undefined, person_id: "P000104" });
        expect(c.status === "PENDING_ACCEPT", "提交后状态期望 PENDING_ACCEPT，实际 " + show(c.status));
        let d = await ticketDetail(admin, c.ticket_no);
        expect(d.ticket.person_id === "P000104", "工单未带 person_id");
        expect(d.ticket.ticket_type === "ENTRY", "工单类型不是 ENTRY");
        expect(Array.isArray(d.stages) && d.stages.length >= 4, "入场工单阶段少于 4 个");
        expect(d.allowed_actions.includes("A05"), "待受理工单对管理员缺少受理动作：" + show(d.allowed_actions));
        const list = expectPage(await get(admin, "/api/v1/tickets?ticket_type=ENTRY&status=PENDING_ACCEPT&keyword=" + c.ticket_no), "按类型、状态、关键字筛选工单");
        expect(list.items.length === 1 && list.items[0].ticket_no === c.ticket_no, "筛选结果未精确命中新建工单：" + show(list.items.map((x) => x.ticket_no)));
        const acc = expectOk(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/accept", { row_version: d.ticket.row_version, action_code: "A05", stage_id: d.ticket.current_stage_id }), "受理工单");
        expect(acc.status === "PROCESSING", "受理后状态期望 PROCESSING，实际 " + show(acc.status));
        d = await ticketDetail(admin, c.ticket_no);
        expect(d.ticket.first_accepted_at, "受理后未写入首次受理时间");
        expect(d.actions.some((a) => a.action_name === "受理"), "流转记录缺少受理");
        for (let i = 0; i < 12 && d.ticket.status === "PROCESSING"; i++) {
          const stage = d.stages.find((s) => s.stage_id === d.ticket.current_stage_id);
          if (stage && stage.status === "PENDING_ACCEPT") {
            expectOk(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/accept", { row_version: d.ticket.row_version, action_code: "A07", stage_id: stage.stage_id }), "受理下一阶段 " + stage.stage_name);
          } else {
            expectOk(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/approve", { row_version: d.ticket.row_version, action_code: "A09", stage_id: d.ticket.current_stage_id, comment: "材料齐全" }), "审批通过 " + (stage ? stage.stage_name : ""));
          }
          d = await ticketDetail(admin, c.ticket_no);
        }
        expect(d.ticket.status === "FINISHED", "逐阶段审批后状态期望 FINISHED，实际 " + show(d.ticket.status));
        expect(d.ticket.finished_at, "已结束工单缺少 finished_at");
        expect(d.stages.every((s) => s.status === "PASSED"), "已结束工单存在未通过阶段：" + show(d.stages.map((s) => s.status)));
        expect(d.actions.filter((a) => a.action_name === "通过").length >= 4, "流转记录中的通过次数不足");
        expectError(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/approve", { row_version: d.ticket.row_version, action_code: "A09" }), 409, "STATE_CONFLICT", "已结束工单再次审批");
      } finally {
        await logout(admin); await logout(desk);
      }
    },
  },
  {
    id: "P3-05", name: "工单退回、重新提交、改派与流转记录（1-11、1-18）",
    async run() {
      const admin = await loginAs("admin01");
      const desk = await loginAs("desk01");
      try {
        const c = await createEntryTicket(desk, { person_id: "P000105" });
        let d = await ticketDetail(admin, c.ticket_no);
        expectOk(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/accept", { row_version: d.ticket.row_version, action_code: "A05" }), "受理");
        d = await ticketDetail(admin, c.ticket_no);
        const firstAccepted = d.ticket.first_accepted_at;
        expectError(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/return", { row_version: d.ticket.row_version, action_code: "A12", reason: "短" }), 422, "VALIDATION_FAILED", "退回原因少于 5 字");
        const ret = expectOk(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/return", { row_version: d.ticket.row_version, action_code: "A12", reason: "背景核查材料不清晰" }), "退回工单");
        expect(ret.status === "RETURNED", "退回后状态期望 RETURNED，实际 " + show(ret.status));
        d = await ticketDetail(admin, c.ticket_no);
        const rs = expectOk(await write(desk, "POST", "/api/v1/tickets/" + c.ticket_no + "/resubmit", { row_version: d.ticket.row_version, action_code: "A16" }), "重新提交");
        expect(rs.status === "PENDING_ACCEPT", "重新提交后状态期望 PENDING_ACCEPT，实际 " + show(rs.status));
        d = await ticketDetail(admin, c.ticket_no);
        expect(d.ticket.first_accepted_at === firstAccepted, "重新提交后首次受理时间被改变");
        expect(d.stages[0].round_no === 2, "重新提交后轮次期望 2，实际 " + show(d.stages[0].round_no));
        const tr = expectOk(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/transfer", { row_version: d.ticket.row_version, action_code: "A19", target_user_id: "ops01", reason: "原处理人休假，改派一线运维" }), "改派工单");
        expect(tr.status === "PENDING_ACCEPT", "改派不应改变主状态");
        d = await ticketDetail(admin, c.ticket_no);
        expect(d.stages[0].assignee_id === "ops01", "改派后处理人期望 ops01，实际 " + show(d.stages[0].assignee_id));
        const names = d.actions.map((a) => a.action_name);
        for (const n of ["提交工单", "受理", "退回", "重新提交", "改派"]) expect(names.includes(n), "流转记录缺少“" + n + "”：" + names.join("、"));
        expectError(await write(admin, "POST", "/api/v1/tickets/" + c.ticket_no + "/accept", { row_version: 1, action_code: "A05" }), 409, "VERSION_CONFLICT", "过期并发版本受理");
      } finally {
        await logout(admin); await logout(desk);
      }
    },
  },
  {
    id: "P3-06", name: "回避规则：申请人不能受理或审批与自己相关的入场工单，也不能被改派为处理人",
    async run() {
      const admin = await loginAs("admin01");
      const desk = await loginAs("desk01");
      try {
        const d0 = await ticketDetail(admin, "TK202612290003");
        expect(d0.ticket.applicant_id === "admin01", "预置回避样例工单申请人不是 admin01");
        expect(d0.avoidance && d0.avoidance.hit === true, "申请人查看自己的工单未标记回避");
        expect(!d0.allowed_actions.includes("A05"), "申请人仍可看到受理动作");
        const r = await write(admin, "POST", "/api/v1/tickets/TK202612290003/accept", { row_version: d0.ticket.row_version, action_code: "A05" });
        expectError(r, 403, "FORBIDDEN", "申请人受理自己的入场工单");
        expect(/回避|自己相关/.test(r.json.message + JSON.stringify(r.json.errors)), "回避拒绝提示不明确：" + show(r.json.message));
        const after = await ticketDetail(admin, "TK202612290003");
        expect(after.ticket.status === "PENDING_ACCEPT", "被回避拦截后工单状态发生变化");
        const dd = await ticketDetail(desk, "TK202612290003");
        expect(dd.allowed_actions.includes("A05"), "非相关的服务台坐席应可受理");
        const t = await write(admin, "POST", "/api/v1/tickets/TK202612290003/transfer", { row_version: after.ticket.row_version, action_code: "A19", target_user_id: "admin01", reason: "改派给申请人本人" });
        expectError(t, 403, "FORBIDDEN", "改派给需回避的申请人");
      } finally {
        await logout(admin); await logout(desk);
      }
    },
  },
  {
    id: "P3-07", name: "邮件渠道：新建、测试 IMAP/POP3/SMTP 连接、启用停用与越权（1-08）",
    async run() {
      const admin = await loginAs("admin01");
      const ops = await loginAs("ops01");
      let id = null;
      try {
        expectPage(await get(admin, "/api/v1/mail-channels?page_size=20"), "邮件渠道列表");
        const sfx = stamp();
        const c = expectOk(await write(admin, "POST", "/api/v1/mail-channels", {
          channel_name: "验收入场邮箱 " + sfx, mailbox: "verify-" + sfx + "@demo.example", protocol: "IMAP", host: "imap.demo.example", port: 993, use_tls: true,
          username: "verify-" + sfx + "@demo.example", secret: "demo-secret", smtp_host: "smtp.demo.example", smtp_port: 465,
          ticket_type: "ENTRY", flow_id: "FL000001", sender_policy: "PLATFORM_USER", poll_seconds: 30, auto_reply: true,
        }), "新建邮件渠道");
        id = c.channel_id;
        expect(c.status === "DISABLED" && c.conn_status === "UNTESTED", "新建渠道期望 DISABLED/UNTESTED，实际 " + show([c.status, c.conn_status]));
        expect(c.secret_masked === "******" && !("secret" in c), "渠道返回了明文密码或缺少掩码");
        expectError(await write(admin, "POST", "/api/v1/mail-channels/" + id + "/enable", { row_version: c.row_version }), 409, "STATE_CONFLICT", "未测试连接即启用");
        for (const [protocol, host, port] of [["IMAP", "imap.demo.example", 993], ["POP3", "pop.demo.example", 995], ["SMTP", "smtp.demo.example", 465]]) {
          const t = expectOk(await write(admin, "POST", "/api/v1/mail-channels/test", { channel_id: id, protocol, host, port, username: c.username }), "测试 " + protocol + " 连接");
          expect(t.conn_status === "SUCCESS", protocol + " 测试期望 SUCCESS，实际 " + show(t));
        }
        const bad = expectOk(await write(admin, "POST", "/api/v1/mail-channels/test", { protocol: "IMAP", host: "invalid.demo.example", port: 993, username: "x" }), "测试不可达服务器");
        expect(bad.conn_status === "FAILED", "不可达服务器期望 FAILED，实际 " + show(bad.conn_status));
        expectError(await write(admin, "POST", "/api/v1/mail-channels/test", { protocol: "IMAP", host: "imap.demo.example", port: 70000, username: "x" }), 422, "VALIDATION_FAILED", "端口越界");
        const cur = expectOk(await get(admin, "/api/v1/mail-channels/" + id), "查询渠道详情");
        const en = expectOk(await write(admin, "POST", "/api/v1/mail-channels/" + id + "/enable", { row_version: cur.row_version }), "启用渠道");
        expect(en.status === "ENABLED", "启用后期望 ENABLED，实际 " + show(en.status));
        const up = expectOk(await write(admin, "PUT", "/api/v1/mail-channels/" + id, { row_version: en.row_version, poll_seconds: 60 }), "修改收取间隔");
        expect(up.poll_seconds === 60, "修改后收取间隔未更新");
        expectError(await write(ops, "POST", "/api/v1/mail-channels", { channel_name: "越权渠道" }), 403, "FORBIDDEN", "非管理员新建渠道");
        expectError(await get(ops, "/api/v1/mail-channels"), 403, "FORBIDDEN", "一线运维查看邮件渠道");
        const dis = expectOk(await write(admin, "POST", "/api/v1/mail-channels/" + id + "/disable", { row_version: up.row_version }), "停用渠道");
        expect(dis.status === "DISABLED", "停用后期望 DISABLED");
        expectPage(await get(admin, "/api/v1/mail-inbox?page_size=20"), "收信记录");
      } finally {
        if (id) await write(admin, "DELETE", "/api/v1/mail-channels/" + id);
        await logout(admin); await logout(ops);
      }
    },
  },
  {
    id: "P3-08", name: "问卷设计、触发规则与填写人方案的新建、修改、启停（7-01、7-02、7-03）",
    async run() {
      const admin = await loginAs("admin01");
      const desk = await loginAs("desk01");
      const ids = {};
      try {
        const sfx = stamp();
        const s = expectOk(await write(admin, "POST", "/api/v1/surveys", { name: "验收满意度问卷 " + sfx, priority: 30, scale: 5, valid_days: 7, status: "ENABLED",
          dimensions: [{ dim_name: "响应速度" }, { dim_name: "处理质量" }, { dim_name: "服务沟通" }] }), "新建问卷");
        ids.survey = s.survey_id;
        expect(s.dimensions.length === 3 && s.status === "ENABLED", "新建问卷维度或状态不符：" + show(s));
        const su = expectOk(await write(admin, "PUT", "/api/v1/surveys/" + s.survey_id, { row_version: s.row_version, valid_days: 5 }), "修改问卷有效期");
        expect(su.valid_days === 5, "修改后有效期未更新");
        const res = expectOk(await get(admin, "/api/v1/surveys/" + s.survey_id + "/results"), "问卷结果");
        expect(Array.isArray(res.dims), "问卷结果缺少 dims");
        const rp = expectOk(await write(admin, "POST", "/api/v1/survey-respondents", { name: "验收填写人方案 " + sfx, type: ["TICKET_ROLE"], ticket_roles: ["APPLICANT"], exclude_handlers: true }), "新建填写人方案");
        ids.respondent = rp.respondent_id;
        const tr = expectOk(await write(admin, "POST", "/api/v1/survey-triggers", { name: "验收触发规则 " + sfx, survey_id: s.survey_id, events: ["FINISHED", "CLOSED"], scope_mode: "INCLUDE", flow_ids: ["FL000001"], respondent_id: rp.respondent_id, delay_min: 0, sample_pct: 100, cooldown: 20 }), "新建触发规则");
        ids.trigger = tr.trigger_id;
        expect(tr.status === "ENABLED", "触发规则期望启用，实际 " + show(tr.status));
        const off = expectOk(await write(admin, "POST", "/api/v1/survey-triggers/" + tr.trigger_id + "/disable", { row_version: tr.row_version }), "停用触发规则");
        expect(off.status === "DISABLED", "停用后期望 DISABLED");
        expectError(await write(admin, "POST", "/api/v1/survey-triggers", { name: "范围缺失 " + sfx, survey_id: s.survey_id, events: ["FINISHED"], scope_mode: "INCLUDE", respondent_id: rp.respondent_id }), 422, "VALIDATION_FAILED", "生效范围未选流程");
        expectError(await write(desk, "POST", "/api/v1/surveys", { name: "越权问卷", priority: 1, scale: 5, dimensions: [{ dim_name: "响应速度" }] }), 403, "FORBIDDEN", "服务台坐席新建问卷");
        expectPage(await get(desk, "/api/v1/surveys?page_size=20"), "服务台坐席查看问卷列表");
      } finally {
        if (ids.trigger) await write(admin, "DELETE", "/api/v1/survey-triggers/" + ids.trigger);
        if (ids.respondent) await write(admin, "DELETE", "/api/v1/survey-respondents/" + ids.respondent);
        if (ids.survey) await write(admin, "DELETE", "/api/v1/surveys/" + ids.survey);
        await logout(admin); await logout(desk);
      }
    },
  },
  {
    id: "P3-09", name: "满意度统计与低分回访登记、重复登记拦截（7-06、7-07）",
    async run() {
      const desk = await loginAs("desk01");
      const ops = await loginAs("ops01");
      try {
        const st = expectOk(await get(desk, "/api/v1/satisfaction/stats?from=2026-01-01T00:00:00%2B08:00&to=2027-12-31T23:59:59%2B08:00"), "满意度统计");
        expect(st.by_answer && st.by_ticket && typeof st.by_ticket.rate === "number", "满意度统计缺少两种口径：" + show(st));
        const list = expectPage(await get(desk, "/api/v1/survey-followups?page_size=100"), "低分回访列表");
        const f = list.items.find((x) => x.status === "PENDING");
        expect(f, "没有待回访的低分回访任务");
        expect(typeof f.total_score === "number" && f.total_score <= 40, "低分回访任务总分应不高于 40，实际 " + show(f.total_score));
        expectError(await write(desk, "POST", "/api/v1/survey-followups/" + f.followup_id + "/finish", { row_version: f.row_version, result: "" }), 422, "VALIDATION_FAILED", "回访结果为空");
        expectError(await write(ops, "POST", "/api/v1/survey-followups/" + f.followup_id + "/finish", { row_version: f.row_version, result: "越权登记" }), 403, "FORBIDDEN", "一线运维登记回访");
        const done = expectOk(await write(desk, "POST", "/api/v1/survey-followups/" + f.followup_id + "/finish", { row_version: f.row_version, result: "已电话回访，申请人反馈背景核查等待较久，已说明处理进度" }), "登记回访");
        expect(done.status === "DONE", "登记后状态期望 DONE，实际 " + show(done.status));
        const again = expectPage(await get(desk, "/api/v1/survey-followups?page_size=100&status=DONE"), "查询已回访列表");
        const row = again.items.find((x) => x.followup_id === f.followup_id);
        expect(row && row.result && row.operator_name, "已回访记录缺少结果或登记人：" + show(row));
        const dup = await write(desk, "POST", "/api/v1/survey-followups/" + f.followup_id + "/finish", { row_version: done.row_version, result: "重复登记" });
        expect(dup.status === 409, "重复登记期望 409，实际 " + dup.status + "：" + show(dup.text));
      } finally {
        await logout(desk); await logout(ops);
      }
    },
  },
  {
    id: "P3-10", name: "非法参数 422、写请求缺少或携带过期 X-Reset-Epoch 被拒绝",
    async run() {
      const admin = await loginAs("admin01");
      try {
        expectError(await get(admin, "/api/v1/tickets?page=abc"), 422, "VALIDATION_FAILED", "工单列表 page=abc");
        expectError(await get(admin, "/api/v1/slas?page_size=7"), 422, "VALIDATION_FAILED", "SLA 列表 page_size=7");
        expectError(await get(admin, "/api/v1/surveys?page=0"), 422, "VALIDATION_FAILED", "问卷列表 page=0");
        expectError(await write(admin, "POST", "/api/v1/tickets", { ticket_type: "ENTRY", flow_id: "FL000001", biz_id: "BIZ-001" }), 422, "VALIDATION_FAILED", "入场工单缺少人员档案");
        expectError(await write(admin, "POST", "/api/v1/tickets", { ticket_type: "ENTRY", flow_id: "FL000001", biz_id: "BIZ-001", person_id: "P000102", plan_entry_date: "2027-02-01", plan_leave_date: "2027-01-01" }), 422, "VALIDATION_FAILED", "离场日早于入场日");
        expectError(await write(admin, "POST", "/api/v1/slas", { sla_name: "", priority: 1 }), 422, "VALIDATION_FAILED", "SLA 名称为空");
        const body = { ticket_type: "REQUEST", flow_id: "FL900002", biz_id: "BIZ-002", title: "轮次校验 " + stamp() };
        expectError(await call("POST", "/api/v1/tickets", { cookie: admin, body }), 400, "BAD_REQUEST", "缺少 X-Reset-Epoch");
        expectError(await call("POST", "/api/v1/tickets", { cookie: admin, body, epoch: epochs.get(admin), noRequestId: true }), 400, "BAD_REQUEST", "缺少 X-Request-Id");
        expectError(await write(admin, "POST", "/api/v1/tickets", body, epochs.get(admin) + 1), 409, "STATE_CONFLICT", "旧轮次写入");
        const found = expectPage(await get(admin, "/api/v1/tickets?keyword=" + encodeURIComponent(body.title)), "查询被拒绝的工单");
        expect(found.items.length === 0, "被拒绝的写入不应落库");
        expectError(await get(null, "/api/v1/tickets"), 401, "UNAUTHENTICATED", "未登录查询工单");
      } finally {
        await logout(admin);
      }
    },
  },
];

console.log("P3 契约验收  目标：" + TARGET);
let failed = 0;
for (const c of cases) {
  try {
    await c.run();
    console.log("[通过] " + c.id + " " + c.name);
  } catch (e) {
    failed++;
    const reason = e instanceof CheckError ? e.message : "执行异常：" + (e && e.message ? e.message : String(e));
    console.log("[失败] " + c.id + " " + c.name + " —— " + reason);
  }
}
console.log("结果：" + (cases.length - failed) + "/" + cases.length + " 通过" + (failed ? "，" + failed + " 条失败" : ""));
process.exit(failed ? 1 : 0);
