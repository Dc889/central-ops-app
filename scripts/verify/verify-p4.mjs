#!/usr/bin/env node
// P4 日志与大模型主线契约验收：日志清洗（2-03、2-E1）、脱敏（2-02、2-08、2-09）、失败队列与隔离区（2-E2、2-E3、2-E6）、
// 日志检索与明文查看留痕（2-05、2-06）、日志告警（3-01、3-02）、仪表盘与堡垒机 level 计数（3-03）、聚类（3-05、3-E1）、
// 模型接入与授权（4-01、4-02）、知识库（4-04、4-E3）、智能体插件草稿、调试、发布、下载与越权拦截（4-05～4-08、4-E4、4-E5）、
// 数据分级拦截、非法参数 422、演示轮次 X-Reset-Epoch 校验。
// 接口路径、字段与错误码依据 docs/architecture/03_前后端接口协议与后端函数清单.md 第 1、5、6 章。
// 目标地址：--target=<地址> 优先，其次环境变量 VERIFY_TARGET，默认 http://127.0.0.1:4010（Mock）。
// 演示账号口令：环境变量 VERIFY_PASSWORD，其次 MOCK_PASSWORD，默认与 Mock 一致。
// 全部通过退出码 0，任一失败退出码 1。
import crypto from "node:crypto";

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

function expectPage(r, label) {
  const d = expectOk(r, label);
  expect(d && Array.isArray(d.items), label + " 返回 data.items 不是数组：" + show(d));
  expect(Number.isInteger(d.total) && d.total >= 0, label + " 返回 data.total 不是非负整数");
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

const APP_SAMPLE = '{"log_time":"2026-12-29T10:00:00+08:00","account":"appuser","src_ip":"10.99.0.41","dst_ip":"10.10.1.2","mobile":"13812345678","action":"query","result":"success","content":"query ok"}';
const APP_MAP = ["log_time", "account", "src_ip", "dst_ip", "mobile", "action", "result", "content"].map((k) => ({ source: k, target: k }));
const bastion = (account, extra = {}) => ({ log_time: "2026-12-29T11:00:00+08:00", level: "ERROR", account, src_ip: "10.99.0.33", dst_ip: "10.10.1.1", action: "login", result: "failed", content: "login failed", ...extra });

const cases = [
  {
    id: "P4-01",
    name: "2-03 堡垒机预置清洗规则启用且 field_map 含 level -> level（转大写），试解析拆出 level=ERROR",
    async run() {
      const cookie = await loginAs("sec01");
      try {
        const list = expectPage(await get(cookie, "/api/v1/log/clean-rules?page=1&page_size=100"), "清洗规则列表");
        const rule = list.items.find((r) => r.log_type === "BASTION" && r.status === "ENABLED");
        expect(rule, "缺少启用中的堡垒机预置清洗规则");
        const lv = (rule.field_map || []).find((m) => m.source === "level" && m.target === "level");
        expect(lv, "堡垒机预置规则 field_map 缺少 level -> level");
        const t = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules/try-parse", { log_type: "BASTION", parser: "JSON", sample: JSON.stringify(bastion("rank01", { level: "error" })), field_map: rule.field_map, time_format: "UTC+08:00" }), "堡垒机样例试解析");
        expect(t.ok === true && t.fields && t.fields.level === "ERROR", "试解析 level 应为 ERROR：" + show(t));
        const miss = { ...bastion("rank01") }; delete miss.level;
        const t2 = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules/try-parse", { log_type: "BASTION", parser: "JSON", sample: JSON.stringify(miss), field_map: rule.field_map, time_format: "UTC+08:00" }), "缺少 level 的样例试解析");
        expect(t2.fields && t2.fields.level === "", "缺少 level 时应留空，不从 result 推断：" + show(t2.fields));
      } finally { await logout(cookie); }
    },
  },
  {
    id: "P4-02",
    name: "2-03、2-E1 应用访问日志按 JSON、分隔符、正则试解析拆出字段；错误正则不能保存并指出位置",
    async run() {
      const cookie = await loginAs("sec01");
      const created = [];
      try {
        const json = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules/try-parse", { log_type: "APP_ACCESS", parser: "JSON", sample: APP_SAMPLE, field_map: APP_MAP, time_format: "UTC+08:00" }), "JSON 试解析");
        expect(json.ok && json.fields.account === "appuser" && json.fields.mobile === "13812345678", "JSON 试解析字段不符：" + show(json));
        const delim = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules/try-parse", { log_type: "APP_ACCESS", parser: "DELIMITER", sample: "2026-12-29T10:00:00+08:00|appuser|10.99.0.41|query", delimiter: "|", columns: ["log_time", "account", "src_ip", "action"], field_map: [{ source: "log_time", target: "log_time" }, { source: "account", target: "account" }], time_format: "UTC+08:00" }), "分隔符试解析");
        expect(delim.ok && delim.fields.account === "appuser", "分隔符试解析字段不符：" + show(delim));
        const regex = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules/try-parse", { log_type: "APP_ACCESS", parser: "REGEX", sample: "time=2026-12-29T10:00:00+08:00 user=appuser action=query", pattern: "time=(?<log_time>\\S+) user=(?<account>\\S+) action=(?<action>\\S+)", field_map: [{ source: "log_time", target: "log_time" }, { source: "account", target: "account" }], time_format: "UTC+08:00" }), "正则试解析");
        expect(regex.ok && regex.fields.account === "appuser", "正则试解析字段不符：" + show(regex));
        const bad = await write(cookie, "POST", "/api/v1/log/clean-rules", { rule_name: "错误正则 " + stamp(), log_type: "APP_ACCESS", parser: "REGEX", sample: "x", pattern: "(?<log_time>\\S+", field_map: [{ source: "log_time", target: "log_time" }], time_format: "UTC+08:00" });
        expectError(bad, 422, "VALIDATION_FAILED", "错误正则保存");
        expect(bad.json.errors.some((e) => /正则表达式第 \d+ 个字符附近有误/.test(e.msg)), "错误正则应提示出错位置：" + show(bad.json.errors));
        const ok = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules", { rule_name: "应用访问 JSON 清洗 " + stamp(), log_type: "APP_ACCESS", parser: "JSON", sample: APP_SAMPLE, field_map: APP_MAP, time_format: "UTC+08:00" }), "新建清洗规则");
        created.push(ok.clean_rule_id);
        expect(ok.status === "DRAFT", "新建清洗规则应为草稿：" + show(ok.status));
        const en = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules/" + ok.clean_rule_id + "/enable", {}), "启用清洗规则");
        expect(en.status === "ENABLED", "启用后状态应为 ENABLED");
        const dis = expectOk(await write(cookie, "POST", "/api/v1/log/clean-rules/" + ok.clean_rule_id + "/disable", {}), "停用清洗规则");
        expect(dis.status === "DISABLED", "停用后状态应为 DISABLED");
        expectOk(await write(cookie, "PUT", "/api/v1/log/clean-rules/" + ok.clean_rule_id, { rule_name: ok.rule_name + "改", row_version: dis.row_version }), "编辑清洗规则");
      } finally {
        for (const id of created) await write(cookie, "DELETE", "/api/v1/log/clean-rules/" + id).catch(() => {});
        await logout(cookie);
      }
    },
  },
  {
    id: "P4-03",
    name: "2-02、2-08、2-09 新建手机号入库脱敏预览 138****5678，修改为固定值生效，停用后失效",
    async run() {
      const cookie = await loginAs("sec01");
      let id = null;
      try {
        const base = { mask_name: "验收手机号脱敏 " + stamp(), log_type: ["APP_ACCESS"], mask_mode: "FIELD", mask_field: "mobile", algorithm: "MASK", algo_params: { keep_prefix: 3, keep_suffix: 4 }, timing: "INGEST", status: "ACTIVE", priority: 5 };
        const pv = expectOk(await write(cookie, "POST", "/api/v1/log/mask-rules/preview", { rule: base, sample: { mobile: "13812345678" } }), "脱敏预览");
        expect(pv.after && pv.after.mobile === "138****5678", "预览应为 138****5678：" + show(pv));
        const r = expectOk(await write(cookie, "POST", "/api/v1/log/mask-rules", base), "新建脱敏规则");
        id = r.mask_no;
        expect(typeof id === "string" && id, "新建脱敏规则应返回规则编号");
        const up = expectOk(await write(cookie, "PUT", "/api/v1/log/mask-rules/" + id, { row_version: r.row_version, algorithm: "REPLACE", algo_params: { value: "X" } }), "修改脱敏规则");
        expect(up.algorithm === "REPLACE" && up.mask_version === r.mask_version + 1, "修改后算法应为 REPLACE 且版本递增：" + show(up));
        const pv2 = expectOk(await write(cookie, "POST", "/api/v1/log/mask-rules/preview", { rule: up, sample: { mobile: "13812345678" } }), "固定值预览");
        expect(pv2.after.mobile === "X", "固定值替换结果应为 X：" + show(pv2));
        const off = expectOk(await write(cookie, "POST", "/api/v1/log/mask-rules/" + id + "/disable", {}), "停用脱敏规则");
        expect(off.status === "INACTIVE", "停用后状态应为 INACTIVE");
      } finally {
        if (id) await write(cookie, "DELETE", "/api/v1/log/mask-rules/" + id).catch(() => {});
        await logout(cookie);
      }
    },
  },
  {
    id: "P4-04",
    name: "2-E2、2-E3、2-E6 脏日志进入失败队列且口令已遮盖，工程师访问失败队列被拒，隔离区重处理返回 409",
    async run() {
      const sec = await loginAs("sec01");
      const ops = await loginAs("ops01");
      try {
        const ing = expectOk(await write(sec, "POST", "/api/v1/ingest/logs", { log_type: "APP_ACCESS", source_addr: "10.99.0.41", records: ["not-json password=abc123 mobile 13900001111", { __undecodable: true }] }), "注入脏日志");
        expect(ing.failed >= 1 && ing.quarantined >= 1, "脏日志应进入失败队列，无法解码日志应进入隔离区：" + show(ing));
        const f = expectPage(await get(sec, "/api/v1/log/parse-failures?page=1&page_size=100"), "失败队列");
        const dirty = f.items.find((x) => /not-json/.test(x.masked_content));
        expect(dirty, "失败队列中应有刚注入的脏日志");
        expect(!/abc123/.test(dirty.masked_content) && !/13900001111/.test(dirty.masked_content), "失败队列内容中的口令与手机号应已遮盖：" + show(dirty.masked_content));
        expectError(await get(ops, "/api/v1/log/parse-failures"), 403, "FORBIDDEN", "工程师访问失败队列");
        expectError(await write(ops, "POST", "/api/v1/log/mask-rules", { mask_name: "越权", log_type: ["APP_ACCESS"], mask_mode: "FIELD", mask_field: "mobile", algorithm: "MASK", timing: "INGEST", status: "ACTIVE", priority: 9 }), 403, "FORBIDDEN", "工程师新建脱敏规则");
        if (dirty.status === "PENDING") expectOk(await write(sec, "POST", "/api/v1/log/parse-failures/" + dirty.failure_id + "/ignore", {}), "忽略失败记录");
        const qt = expectPage(await get(sec, "/api/v1/log/quarantine?page=1&page_size=100"), "隔离区");
        expect(qt.items.length >= 1 && qt.items.every((x) => !("content" in x) && !("raw" in x)), "隔离区只应显示元数据");
        expectError(await write(sec, "POST", "/api/v1/log/quarantine/" + qt.items[0].quarantine_id + "/reprocess", {}), 409, "QUARANTINE_LOCKED", "隔离区重处理");
      } finally { await logout(sec); await logout(ops); }
    },
  },
  {
    id: "P4-05",
    name: "2-05、2-06 检索结果手机号为掩码；明文查看须填理由并留痕，工程师申请明文被拒",
    async run() {
      const sec = await loginAs("sec01");
      const ops = await loginAs("ops01");
      try {
        const s = expectOk(await write(ops, "POST", "/api/v1/logs/search", { filter: { log_type: "APP_ACCESS" }, range: {}, page: 1, page_size: 20 }), "工程师检索日志");
        const row = s.rows.find((r) => r.log_type === "APP_ACCESS");
        expect(row, "应能检索到应用访问日志");
        expect(row.mobile === "138****5678" && !/13812345678/.test(row.content), "检索结果手机号应为掩码：" + show(row));
        const d0 = expectOk(await get(sec, "/api/v1/logs/" + row.log_id), "日志详情");
        expect(d0.plain === false && d0.row.account !== "appuser" && /\*/.test(d0.row.account), "未授权时账号应为查询脱敏值：" + show(d0));
        expectError(await write(sec, "POST", "/api/v1/logs/" + row.log_id + "/plain-access", { reason: "短" }), 422, "VALIDATION_FAILED", "理由过短");
        const g = expectOk(await write(sec, "POST", "/api/v1/logs/" + row.log_id + "/plain-access", { reason: "核查异常访问账号" }), "申请查看明文");
        expect(g.access_id && /\+08:00$/.test(g.expire_at), "明文授权应返回编号与到期时间");
        const d1 = expectOk(await get(sec, "/api/v1/logs/" + row.log_id), "授权后日志详情");
        expect(d1.plain === true && d1.row.account === "appuser", "授权后应可见账号明文：" + show(d1));
        expect(d1.row.mobile === "138****5678", "明文授权后手机号仍应为掩码：" + show(d1.row.mobile));
        const rec = expectPage(await get(sec, "/api/v1/log/plain-access?page=1&page_size=20"), "明文查看记录");
        expect(rec.items.some((x) => x.access_id === g.access_id && x.reason === "核查异常访问账号"), "明文查看应留痕");
        expectError(await write(ops, "POST", "/api/v1/logs/" + row.log_id + "/plain-access", { reason: "工程师尝试查看明文" }), 403, "FORBIDDEN", "工程师申请明文");
      } finally { await logout(sec); await logout(ops); }
    },
  },
  {
    id: "P4-07",
    name: "3-03 仪表盘趋势合计与 ERROR 数由 5 变 6，失败登录排行由 rank01=5 变为 rank01=5、rank02=1",
    async run() {
      const ops = await loginAs("ops01");
      const admin = await loginAs("admin01");
      try {
        const before = expectOk(await write(ops, "POST", "/api/v1/log/dashboards/LD000001/query", {}), "查询仪表盘");
        const p1 = before.panels.find((p) => p.panel_id === "P1"), p2 = before.panels.find((p) => p.panel_id === "P2"), p3 = before.panels.find((p) => p.panel_id === "P3");
        expect(p1 && p1.value === 5, "注入前趋势合计应为 5：" + show(p1 && p1.value));
        expect(p2 && p2.error_count === 5, "注入前 ERROR 数应为 5：" + show(p2 && p2.error_count));
        const rank = Object.fromEntries((p3.series || []).map((x) => [x.account, x.count]));
        expect(rank.rank01 === 5 && !rank.rank02, "注入前排行应为 rank01=5：" + show(rank));
        const inj = expectOk(await write(admin, "POST", "/api/v1/ingest/logs", { log_type: "BASTION", source_addr: "10.99.0.33", records: [bastion("rank02", { sample_set: "" })] }), "注入 rank02 失败登录");
        expect(inj.accepted === 1, "rank02 日志应清洗入库：" + show(inj));
        const after = expectOk(await write(ops, "POST", "/api/v1/log/dashboards/LD000001/query", {}), "再次查询仪表盘");
        const a1 = after.panels.find((p) => p.panel_id === "P1"), a2 = after.panels.find((p) => p.panel_id === "P2"), a3 = after.panels.find((p) => p.panel_id === "P3");
        const rank2 = Object.fromEntries((a3.series || []).map((x) => [x.account, x.count]));
        expect(a1.value === 6 && a2.error_count === 6, "注入后趋势合计与 ERROR 数应为 6：" + show([a1.value, a2.error_count]));
        expect(rank2.rank01 === 5 && rank2.rank02 === 1, "注入后排行应为 rank01=5、rank02=1：" + show(rank2));
        const detail = expectOk(await write(ops, "POST", "/api/v1/logs/search", { filter: { log_type: "BASTION", account: "rank02" }, range: {}, page: 1, page_size: 20 }), "检索 rank02");
        expect(detail.rows.length === 1 && detail.rows[0].level === "ERROR" && detail.rows[0].ci_id === "HOST000001", "rank02 日志 level 应为 ERROR 并关联 HOST000001：" + show(detail.rows));
      } finally { await logout(ops); await logout(admin); }
    },
  },
  {
    id: "P4-06",
    name: "3-01、3-02 新建关键字与指标日志告警规则并启用；删除命令触发关键字告警，指标规则对登录失败计数告警",
    async run() {
      const sec = await loginAs("sec01");
      const ids = [];
      try {
        const kwName = "删除命令告警 " + stamp();
        const kw = expectOk(await write(sec, "POST", "/api/v1/log/monitor-rules", { mon_name: kwName, log_type: "BASTION", condition: { keyword: "删除" }, trigger_mode: "KEYWORD", level: "CRITICAL", status: "ENABLED" }), "新建关键字规则");
        ids.push(kw.mon_no);
        expect(kw.status === "ENABLED", "关键字规则应为启用");
        const mt = expectOk(await write(sec, "POST", "/api/v1/log/monitor-rules", { mon_name: "登录失败计数 " + stamp(), log_type: "BASTION", condition: { field: "result", value: "failed" }, trigger_mode: "METRIC", aggregate: "COUNT", operator: ">=", threshold: 5, window_sec: 300, group_by: ["account"], level: "MAJOR", status: "DISABLED" }), "新建指标规则");
        ids.push(mt.mon_no);
        expectOk(await write(sec, "POST", "/api/v1/log/monitor-rules/" + mt.mon_no + "/enable", {}), "启用指标规则");
        const empty = await write(sec, "POST", "/api/v1/log/monitor-rules", { mon_name: "空条件 " + stamp(), log_type: "BASTION", condition: {}, trigger_mode: "KEYWORD", level: "MAJOR", status: "DISABLED" });
        expect(empty.status === 422, "空条件应返回 422：" + show(empty.text));
        expectOk(await write(sec, "POST", "/api/v1/ingest/logs", { log_type: "BASTION", source_addr: "10.99.0.33", records: [bastion("rank03", { action: "exec", result: "success", content: "执行删除命令", level: "WARN" })] }), "注入删除命令日志");
        const alerts = expectPage(await get(sec, "/api/v1/log/alerts?page=1&page_size=100"), "日志告警列表");
        const hit = alerts.items.find((a) => a.rule_id === kw.mon_no);
        expect(hit, "关键字规则应产生日志告警");
        expect(hit.ci_id === "HOST000001" && hit.owner_name, "告警应关联主机与责任人：" + show(hit));
        const rel = expectOk(await get(sec, "/api/v1/alerts/" + hit.alert_id + "/logs"), "告警相关日志");
        expect(Array.isArray(rel.rows) && rel.rows.length >= 1, "告警应能查看相关日志");
        expect(alerts.items.some((a) => a.rule_id === "LM000001" && a.group_key === "rank01"), "预置登录失败指标规则应对 rank01 产生告警：" + show(alerts.items.map((a) => a.rule_id + ":" + a.group_key)));
        const off = expectOk(await write(sec, "POST", "/api/v1/log/monitor-rules/" + kw.mon_no + "/disable", {}), "停用关键字规则");
        expect(off.status === "DISABLED", "停用后状态应为 DISABLED");
      } finally {
        for (const id of ids) { await write(sec, "POST", "/api/v1/log/monitor-rules/" + id + "/disable").catch(() => {}); await write(sec, "DELETE", "/api/v1/log/monitor-rules/" + id).catch(() => {}); }
        await logout(sec);
      }
    },
  },
  {
    id: "P4-08",
    name: "3-05、3-E1 模板聚类得到 5 类（110、40、20、18、12），仅 18 条类标为疑似异常；相似度 1.5 被拒",
    async run() {
      const sec = await loginAs("sec01");
      try {
        const r = expectOk(await write(sec, "POST", "/api/v1/log/cluster-rules/CL000001/runs", {}), "执行聚类");
        const res = expectOk(await get(sec, "/api/v1/log/cluster-runs/" + r.cluster_run_id), "聚类结果");
        expect(JSON.stringify(res.groups.map((g) => g.count)) === JSON.stringify([110, 40, 20, 18, 12]), "聚类各类条数不符：" + show(res.groups.map((g) => g.count)));
        const flagged = res.groups.filter((g) => g.label === "疑似异常");
        expect(flagged.length === 1 && flagged[0].count === 18, "仅 18 条类应标为疑似异常");
        expectOk(await write(sec, "POST", "/api/v1/log/cluster-runs/" + r.cluster_run_id + "/save", {}), "保存聚类结果");
        const draft = expectOk(await write(sec, "POST", "/api/v1/log/cluster-groups/" + flagged[0].group_id + "/to-monitor", {}), "生成监控规则草稿");
        expect(draft.draft && draft.draft.window_sec === 300, "监控规则草稿应预填 300 秒窗口");
        expectError(await write(sec, "POST", "/api/v1/log/cluster-rules", { rule_name: "非法相似度 " + stamp(), log_type: "BASTION", algorithm: "DRAIN", similarity: 1.5 }), 422, "K_INVALID", "相似度 1.5");
        expectError(await write(sec, "POST", "/api/v1/log/cluster-rules", { rule_name: "样本数倒置 " + stamp(), log_type: "BASTION", algorithm: "DRAIN", similarity: 0.8, min_samples: 5, max_samples: 2 }), 422, "K_INVALID", "最小样本数大于最大样本数");
      } finally { await logout(sec); }
    },
  },
  {
    id: "P4-09",
    name: "4-01、4-02 接入私有化与托管模型并探测为可用；登记应用、签发凭证仅显示一次；授权创建即生效，撤销后失效",
    async run() {
      const sec = await loginAs("sec01");
      const ops = await loginAs("ops01");
      try {
        const suffix = stamp().replace(/[^a-z0-9]/g, "");
        const priv = expectOk(await write(sec, "POST", "/api/v1/llm/models", { model_id: "priv-" + suffix, model_name: "验收私有化对话模型 " + suffix, deploy_mode: "PRIVATE", model_type: "CHAT", adapter: "OPENAI_COMPAT", max_data_level: "INTERNAL", meter_mode: "EXACT", meter_ref: { kind: "TOKENIZER" } }), "接入私有化模型");
        expect(priv.status === "UNAVAILABLE", "新建模型初始应为不可用");
        const pr = expectOk(await write(sec, "POST", "/api/v1/llm/models/" + priv.model_id + "/probe", {}), "私有化模型探测");
        expect(pr.status === "AVAILABLE", "探测后状态应为可用");
        const hosted = expectOk(await write(sec, "POST", "/api/v1/llm/models", { model_id: "hosted-" + suffix, model_name: "验收托管对话模型 " + suffix, deploy_mode: "HOSTED", model_type: "CHAT", adapter: "QIANFAN", max_data_level: "INTERNAL" }), "接入托管模型");
        expect(hosted.max_data_level === "MASKED", "托管模型可处理数据级别应固定为已脱敏");
        expectOk(await write(sec, "POST", "/api/v1/llm/models/" + hosted.model_id + "/probe", {}), "托管模型探测");
        const found = expectPage(await get(sec, "/api/v1/llm/models?keyword=" + encodeURIComponent(suffix)), "按关键字搜索模型");
        expect(found.items.length === 2, "应能按关键字搜到两个新模型：" + found.items.length);
        expectError(await write(ops, "POST", "/api/v1/llm/models", { model_id: "x-" + suffix, model_name: "越权", deploy_mode: "PRIVATE", model_type: "CHAT", adapter: "OPENAI_COMPAT" }), 403, "FORBIDDEN", "工程师接入模型");
        const app = expectOk(await write(sec, "POST", "/api/v1/apps", { app_name: "日志分析助手 " + suffix, space_id: "SPACE-001", owner_user_id: "sec01", member_ids: ["ops01"] }), "登记应用");
        expect(app.app_id, "登记应用应生成应用编码");
        const cred = expectOk(await write(sec, "POST", "/api/v1/apps/" + app.app_id + "/credentials", {}), "签发凭证");
        expect(typeof cred.secret === "string" && cred.secret.length > 8, "首次签发应返回完整密钥");
        const creds = expectOk(await get(sec, "/api/v1/apps/" + app.app_id + "/credentials"), "凭证列表");
        expect(creds.items.length === 1 && !("secret" in creds.items[0]) && /\*/.test(creds.items[0].secret_masked), "凭证列表只应显示掩码");
        const grant = expectOk(await write(sec, "POST", "/api/v1/llm/grants", { subject_type: "APP_USER", app_id: app.app_id, user_ids: ["sec01", "ops01"], match_mode: "REGEX", model_pattern: priv.model_name, expire_at: "2027-03-29T00:00:00.000+08:00" }), "新建授权");
        expect(grant.status === "ACTIVE", "授权保存即应生效：" + show(grant.status));
        expectOk(await write(sec, "POST", "/api/v1/llm/models/" + priv.model_id + "/trial", { app_id: app.app_id, input: "试调用", declared_safe: true }), "授权后试调用");
        const rv = expectOk(await write(sec, "POST", "/api/v1/llm/grants/" + grant.grant_id + "/revoke", {}), "撤销授权");
        expect(rv.status === "REVOKED", "撤销后状态应为 REVOKED");
        expectError(await write(sec, "POST", "/api/v1/llm/models/" + priv.model_id + "/trial", { app_id: app.app_id, input: "试调用", declared_safe: true }), 403, "FORBIDDEN", "撤销后试调用");
        expectError(await write(sec, "POST", "/api/v1/llm/models/" + hosted.model_id + "/trial", { app_id: "APP000001", input: "内部内容", declared_safe: false }), 403, "FORBIDDEN", "未授权应用调用托管模型");
      } finally { await logout(sec); await logout(ops); }
    },
  },
  {
    id: "P4-10",
    name: "4-E4 数据分级拦截：未声明的内容发给托管模型返回 DATA_EGRESS_DENIED，非法数据级别返回 DATA_LEVEL_UNKNOWN",
    async run() {
      const sec = await loginAs("sec01");
      try {
        const g = expectOk(await write(sec, "POST", "/api/v1/llm/grants", { subject_type: "APP", app_id: "APP000001", match_mode: "LIST", model_ids: ["llm-hosted-chat"], expire_at: "2027-03-29T00:00:00.000+08:00" }), "授权托管模型");
        try {
          expectError(await write(sec, "POST", "/api/v1/llm/models/llm-hosted-chat/trial", { app_id: "APP000001", input: "内部处置记录", declared_safe: false }), 403, "DATA_EGRESS_DENIED", "未声明内容发送托管模型");
          expectError(await write(sec, "POST", "/api/v1/llm/models/llm-hosted-chat/trial", { app_id: "APP000001", input: "内容", declared_safe: true, data_level: "SECRET_X" }), 422, "DATA_LEVEL_UNKNOWN", "非法数据级别");
          expectOk(await write(sec, "POST", "/api/v1/llm/models/llm-hosted-chat/trial", { app_id: "APP000001", input: "已脱敏内容", declared_safe: true }), "声明后调用托管模型");
          expectOk(await write(sec, "POST", "/api/v1/llm/models/llm-private-chat/trial", { app_id: "APP000001", input: "内部内容", declared_safe: false }), "内部内容调用私有化模型");
        } finally {
          await write(sec, "POST", "/api/v1/llm/grants/" + g.grant_id + "/revoke").catch(() => {});
        }
      } finally { await logout(sec); }
    },
  },
  {
    id: "P4-11",
    name: "4-04、4-E3 知识库上传文档后切片完成，检索测试命中对应段落；私有知识库对非管理员检索为空",
    async run() {
      const sec = await loginAs("sec01");
      const ops = await loginAs("ops01");
      let kb = null, priv = null;
      try {
        kb = expectOk(await write(sec, "POST", "/api/v1/kb", { kb_name: "高危操作处置知识库 " + stamp(), process_mode: "HEADING", visibility: { mode: "SPECIFIED", group_ids: ["研判组"], space_ids: [] }, data_level: "INTERNAL" }), "新建知识库");
        const doc = expectOk(await write(sec, "POST", "/api/v1/kb/" + kb.kb_id + "/docs", { title: "高危命令处置规范", text: "处置规范\n执行高危命令前须核对变更单。\n发现未经审批的操作应转事件工单。" }), "上传文档");
        expect(doc.chunk_count >= 2, "文档应完成切片：" + show(doc));
        const chunks = expectOk(await get(sec, "/api/v1/kb/docs/" + doc.doc_id + "/chunks"), "查看切片");
        expect(chunks.items.length === doc.chunk_count, "切片数应一致");
        const hit = expectOk(await write(ops, "POST", "/api/v1/kb/search", { kb_ids: [kb.kb_id], query: "高危命令" }), "检索测试");
        expect(hit.hits.length >= 1 && hit.hits[0].content.includes("高危命令"), "检索应命中对应段落：" + show(hit));
        priv = expectOk(await write(sec, "POST", "/api/v1/kb", { kb_name: "私有知识库 " + stamp(), process_mode: "WHOLE", visibility: { mode: "PRIVATE", group_ids: [], space_ids: [] } }), "新建私有知识库");
        expectOk(await write(sec, "POST", "/api/v1/kb/" + priv.kb_id + "/docs", { title: "内部资料", text: "高危命令内部说明" }), "上传私有文档");
        const denied = expectOk(await write(ops, "POST", "/api/v1/kb/search", { kb_ids: [priv.kb_id], query: "高危命令" }), "工程师检索私有知识库");
        expect(denied.hits.length === 0, "私有知识库对非管理员应返回空结果");
        expectError(await write(ops, "POST", "/api/v1/kb", { kb_name: "越权知识库" }), 403, "FORBIDDEN", "工程师新建知识库");
      } finally {
        if (kb) await write(sec, "DELETE", "/api/v1/kb/" + kb.kb_id).catch(() => {});
        if (priv) await write(sec, "DELETE", "/api/v1/kb/" + priv.kb_id).catch(() => {});
        await logout(sec); await logout(ops);
      }
    },
  },
  {
    id: "P4-12",
    name: "4-05～4-08、4-E5、4-E7 插件保存为草稿，调试依次显示六个步骤，发布后工程师可运行并反馈；工程师调试草稿被拒，危险代码被拒，源码包为不含密钥的 zip",
    async run() {
      const sec = await loginAs("sec01");
      const ops = await loginAs("ops01");
      try {
        const key = "review-" + stamp().replace(/[^a-z0-9]/g, "");
        const tpl = expectOk(await get(sec, "/api/v1/agent-templates"), "开发模板与工具");
        expect(Array.isArray(tpl.tools) && tpl.tools.length === 4, "应提供四个只读工具");
        const alerts = expectPage(await get(sec, "/api/v1/log/alerts?page=1&page_size=20"), "日志告警");
        const alertId = alerts.items[0] && alerts.items[0].alert_id;
        const base = { plugin_name: "高危命令研判", plugin_key: key, dev_mode: "TEMPLATE", plugin_version: "1.0.0", app_id: "APP000001", model_id: "llm-private-chat", kb_ids: ["KB000001"], tool_ids: ["log_query", "alert_query"] };
        expectError(await write(sec, "POST", "/api/v1/agents", { ...base, source_files: "import subprocess\nsubprocess.run(['ls'])" }), 422, "VALIDATION_FAILED", "插件起子进程");
        expectError(await write(sec, "POST", "/api/v1/agents", { ...base, tool_ids: ["host_shutdown"], source_files: "def run(ctx):\n    return 1" }), 422, "VALIDATION_FAILED", "插件调用非只读工具");
        const created = expectOk(await write(sec, "POST", "/api/v1/agents", { ...base, source_files: tpl.templates[0].source_files }), "新建插件");
        expect(created.status === "DRAFT", "插件应保存为草稿");
        const detail = expectOk(await get(sec, "/api/v1/agents/" + key + "/versions/1.0.0"), "版本详情");
        const saved = expectOk(await write(sec, "PUT", "/api/v1/agents/" + key + "/versions/1.0.0", { row_version: detail.row_version, source_files: tpl.templates[0].source_files + "\n# 调整提示词", app_id: "APP000001", model_id: "llm-private-chat", kb_ids: ["KB000001"], tool_ids: ["log_query"] }), "保存草稿");
        expect(saved.status === "DRAFT", "保存后仍为草稿");
        expectError(await write(ops, "POST", "/api/v1/agents/" + key + "/versions/1.0.0/runs", { alert_id: alertId, logs: "login failed" }), 403, "FORBIDDEN", "工程师调试草稿插件");
        const early = await write(sec, "POST", "/api/v1/agents/" + key + "/versions/1.0.0/publish", { row_version: saved.row_version });
        expect(early.status === 409, "未调试成功不能发布：" + show(early.text));
        const dbg = expectOk(await write(sec, "POST", "/api/v1/agents/" + key + "/versions/1.0.0/runs", { alert_id: alertId || undefined, logs: alertId ? undefined : "login failed" }), "调试运行");
        const rd = expectOk(await get(sec, "/api/v1/agent-runs/" + dbg.run_id), "运行详情");
        const steps = (rd.trace || []).map((t) => t.step);
        expect(JSON.stringify(steps) === JSON.stringify(["鉴权预检", "限流预检", "知识检索", "只读工具", "外发校验与模型输出", "研判结论"]), "调试轨迹步骤不符：" + show(steps));
        expect(rd.app_id === "APP000001" && rd.user_id === "sec01", "运行记录应带应用和当前用户");
        const pub = expectOk(await write(sec, "POST", "/api/v1/agents/" + key + "/versions/1.0.0/publish", { row_version: saved.row_version }), "发布版本");
        expect(pub.status === "PUBLISHED", "发布后状态应为 PUBLISHED");
        const dl = expectOk(await get(sec, "/api/v1/agents/" + key + "/versions/1.0.0/download"), "下载源码包");
        const zip = Buffer.from(dl.content_base64 || "", "base64");
        expect(zip.length > 4 && zip.readUInt32LE(0) === 0x04034b50, "源码包应为 zip");
        const txt = zip.toString("utf8");
        expect(txt.includes("manifest.json") && txt.includes("prompt.txt") && txt.includes("main.py"), "源码包应含配置、提示词和插件代码");
        expect(!/sk-[0-9a-f]{8}/.test(txt), "源码包不应含密钥");
        expectError(await get(ops, "/api/v1/agents/" + key + "/versions/1.0.0/download"), 403, "FORBIDDEN", "工程师下载源码包");
        const run = expectOk(await write(ops, "POST", "/api/v1/agents/" + key + "/versions/1.0.0/runs", { alert_id: alertId || undefined, logs: alertId ? undefined : "login failed" }), "工程师运行发布版");
        const fb = expectOk(await write(ops, "POST", "/api/v1/agent-runs/" + run.run_id + "/feedback", { adopted: true, note: "已核对变更单并通知责任人" }), "提交反馈");
        expect(fb.feedback && fb.feedback.adopted === true, "反馈应保存");
        const back = expectOk(await get(ops, "/api/v1/agent-runs/" + run.run_id), "回溯运行");
        expect(back.user_id === "ops01" && back.feedback, "运行记录应可回溯用户与反馈");
      } finally { await logout(sec); await logout(ops); }
    },
  },
  {
    id: "P4-13",
    name: "非法分页参数返回 422；存储策略与存储失败记录可查看并重试",
    async run() {
      const sec = await loginAs("sec01");
      try {
        for (const path of ["/api/v1/log/clean-rules", "/api/v1/log/mask-rules", "/api/v1/llm/models", "/api/v1/kb", "/api/v1/agents"]) {
          expectError(await get(sec, path + "?page=abc"), 422, "VALIDATION_FAILED", path + " page=abc");
        }
        expectError(await write(sec, "POST", "/api/v1/logs/search", { filter: {}, range: {}, page: "abc" }), 422, "VALIDATION_FAILED", "检索 page=abc");
        expectOk(await get(sec, "/api/v1/log/storage/overview"), "容量概览");
        expectPage(await get(sec, "/api/v1/log/tier-rules"), "分层规则");
        expectPage(await get(sec, "/api/v1/log/archive-rules"), "归档规则");
        const sf = expectPage(await get(sec, "/api/v1/log/store-failures"), "存储失败记录");
        const pending = sf.items.find((x) => x.status === "PENDING");
        if (pending) {
          const r = expectOk(await write(sec, "POST", "/api/v1/log/store-failures/" + pending.store_fail_id + "/retry", {}), "重试写入");
          expect(r.status === "RETRIED", "重试后状态应为 RETRIED");
          expectError(await write(sec, "POST", "/api/v1/log/store-failures/" + pending.store_fail_id + "/retry", {}), 409, "STATE_CONFLICT", "重复重试");
        }
      } finally { await logout(sec); }
    },
  },
  {
    id: "P4-14",
    name: "演示环境写请求须带 X-Request-Id 与当前轮次 X-Reset-Epoch，缺失返回 400，旧轮次返回 409 且不写入",
    async run() {
      const sec = await loginAs("sec01");
      const name = "轮次校验 " + stamp();
      try {
        const body = { rule_name: name, log_type: "APP_ACCESS", parser: "JSON", sample: APP_SAMPLE, field_map: APP_MAP, time_format: "UTC+08:00" };
        expectError(await call("POST", "/api/v1/log/clean-rules", { cookie: sec, body }), 400, "BAD_REQUEST", "缺少 X-Reset-Epoch");
        expectError(await call("POST", "/api/v1/log/clean-rules", { cookie: sec, body, epoch: epochs.get(sec), noRequestId: true }), 400, "BAD_REQUEST", "缺少 X-Request-Id");
        expectError(await write(sec, "POST", "/api/v1/log/clean-rules", body, epochs.get(sec) + 1), 409, "STATE_CONFLICT", "旧轮次写入");
        const list = expectPage(await get(sec, "/api/v1/log/clean-rules?page=1&page_size=100"), "清洗规则列表");
        expect(!list.items.some((r) => r.rule_name === name), "被拒绝的写入不应落库");
      } finally { await logout(sec); }
    },
  },
];

console.log("P4 契约验收  目标：" + TARGET);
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
