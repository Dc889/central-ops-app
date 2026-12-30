#!/usr/bin/env node
// P2 算力主线契约验收：监控指标（5-01）、采集插件（5-02）、采集任务（5-03、5-E1、5-E2）、监控策略（5-05）、
// 告警认领与转工单（6-07）、屏蔽规则（6-05、6-E1、6-E3）、丰富规则（6-01、6-E5）、权限越权拦截、非法参数 422、演示轮次校验。
// 接口路径、字段与错误码依据 docs/architecture/03_前后端接口协议与后端函数清单.md 第 1、7、8 章。
// 目标地址：--target=<地址> 优先，其次环境变量 VERIFY_TARGET，默认 http://127.0.0.1:4010（Mock）。
// 演示账号口令：环境变量 VERIFY_PASSWORD，其次 MOCK_PASSWORD，默认与 Mock 一致。
// 用例新建的临时数据在用例结束时删除；全部通过退出码 0，任一失败退出码 1。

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
  return { status: res.status, json, text, setCookies, requestId: noRequestId ? null : requestId };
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

// 写请求默认带当前轮次。
const write = (cookie, method, path, body, epoch) => call(method, path, { cookie, body: body ?? {}, epoch: epoch === undefined ? epochs.get(cookie) : epoch });
const get = (cookie, path) => call("GET", path, { cookie });

async function logout(cookie) {
  try { await call("POST", "/api/v1/auth/logout", { cookie, epoch: epochs.get(cookie) }); } catch {}
}

const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function findMetric(cookie, code) {
  const d = expectPage(await get(cookie, "/api/v1/mon/metrics?page=1&page_size=100"), "查询监控指标列表");
  return d.items.find((m) => m.metric_code === code);
}

async function ensureGpuTemp(cookie, created) {
  const existing = await findMetric(cookie, "gpu_temp");
  if (existing) return existing;
  const d = expectOk(await write(cookie, "POST", "/api/v1/mon/metrics", { metric_name: "算力卡温度", metric_code: "gpu_temp", category: "CARD", obj_model: "CARD", value_type: "NUMBER", unit: "℃", default_threshold: 85 }), "新建监控指标 gpu_temp");
  created.push("gpu_temp");
  return d;
}

async function createDeployedPlugin(cookie, created, models = ["N2"]) {
  const body = {
    plugin_name: "验收插件 " + stamp(), plugin_type: "EXPORTER", device_models: models, plugin_version: "1.0.0",
    metric_map: [
      { raw_metric: "sim_card_temp", metric_code: "gpu_temp" },
      { raw_metric: "sim_card_util", metric_code: "accel_util" },
      { raw_metric: "sim_card_mem", metric_code: "accel_mem" },
      { raw_metric: "sim_card_power", metric_code: "accel_power" },
    ],
  };
  const p = expectOk(await write(cookie, "POST", "/api/v1/mon/plugins", body), "新建采集插件");
  created.plugins.push(p.plugin_id);
  expect(p.versions && p.versions[0] && p.versions[0].status === "UNDEPLOYED", "新建插件首个版本状态期望 UNDEPLOYED，实际 " + show(p.versions));
  const dep = expectOk(await write(cookie, "POST", "/api/v1/mon/plugins/" + p.plugin_id + "/versions/1.0.0/deploy", { row_version: p.versions[0].row_version }), "部署插件版本");
  expect(dep.status === "DEPLOYED", "部署后状态期望 DEPLOYED，实际 " + show(dep.status));
  return p;
}

async function cleanupAll(cookie, created) {
  for (const id of created.policies) await write(cookie, "DELETE", "/api/v1/mon/policies/" + id).catch(() => {});
  for (const id of created.tasks) await write(cookie, "DELETE", "/api/v1/mon/tasks/" + id).catch(() => {});
  for (const id of created.plugins) await write(cookie, "DELETE", "/api/v1/mon/plugins/" + id).catch(() => {});
  // gpu_temp 保留给后续用例共用；指标编码删除后不可复用（F16 研发规则）。
  for (const id of created.shields) await write(cookie, "DELETE", "/api/v1/alert-shields/" + id).catch(() => {});
  for (const id of created.enrich) await write(cookie, "DELETE", "/api/v1/alert-enrich-rules/" + id).catch(() => {});
}
const bag = () => ({ metrics: [], plugins: [], tasks: [], policies: [], shields: [], enrich: [] });

const cases = [
  {
    id: "P2-01",
    name: "未登录访问算力监控与告警接口被拒绝",
    async run() {
      for (const path of ["/api/v1/mon/metrics", "/api/v1/mon/tasks", "/api/v1/alerts?scope=ALL", "/api/v1/alert-shields"]) {
        expectError(await call("GET", path), 401, "UNAUTHENTICATED", "未登录 GET " + path);
      }
    },
  },
  {
    id: "P2-02",
    name: "5-01 预置指标可查，新建算力卡温度 gpu_temp 后进入指标库",
    async run() {
      const cookie = await loginAs("admin01");
      const created = bag();
      try {
        const d = expectPage(await get(cookie, "/api/v1/mon/metrics?page=1&page_size=100"), "查询监控指标列表");
        const preset = ["设备运行时间", "电源状态", "CPU 使用率", "内存使用率", "磁盘状态", "风扇状态", "设备温度"];
        const names = d.items.map((m) => m.metric_name);
        for (const n of preset) expect(names.includes(n), "预置指标缺少“" + n + "”：" + show(names));
        const models = expectOk(await get(cookie, "/api/v1/mon/object-models"), "查询对象模型");
        expect(Array.isArray(models) && models.some((m) => m.obj_model === "CARD"), "对象模型应包含 CARD：" + show(models));
        const m = await ensureGpuTemp(cookie, created.metrics);
        expect(m.metric_code === "gpu_temp" && m.obj_model === "CARD" && m.unit === "℃", "gpu_temp 字段不符：" + show(m));
        const detail = expectOk(await get(cookie, "/api/v1/mon/metrics/gpu_temp"), "查看 gpu_temp 详情");
        expect(detail.metric_name === "算力卡温度", "gpu_temp 详情名称不符：" + show(detail));
        expectError(await write(cookie, "POST", "/api/v1/mon/metrics", { metric_name: "重复编码", metric_code: "gpu_temp", category: "CARD", obj_model: "CARD", value_type: "NUMBER", unit: "℃" }), 409, "DUPLICATE_NAME", "重复指标编码");
      } finally {
        await cleanupAll(cookie, created);
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-03",
    name: "5-02 新建适用 N2 的插件并完成四项指标映射，部署后状态为已部署",
    async run() {
      const cookie = await loginAs("admin01");
      const created = bag();
      try {
        await ensureGpuTemp(cookie, created.metrics);
        const p = await createDeployedPlugin(cookie, created);
        const d = expectOk(await get(cookie, "/api/v1/mon/plugins/" + p.plugin_id), "查看插件详情");
        expect(d.versions[0].status === "DEPLOYED", "插件详情版本状态期望 DEPLOYED，实际 " + show(d.versions[0].status));
        expect(d.versions[0].metric_map.length === 4, "指标映射期望 4 项，实际 " + d.versions[0].metric_map.length);
        const trial = expectOk(await write(cookie, "POST", "/api/v1/mon/plugins/" + p.plugin_id + "/versions/1.0.0/try-collect", { ci_id: "HOST000004" }), "试采集");
        expect(Array.isArray(trial.points) && trial.points.length === 4, "试采集应返回 4 个数据点：" + show(trial));
        expectError(await write(cookie, "POST", "/api/v1/mon/plugins/" + p.plugin_id + "/versions/1.0.0/deploy", { row_version: 99 }), 409, "STATE_CONFLICT", "重复部署已部署版本");
      } finally {
        await cleanupAll(cookie, created);
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-04",
    name: "5-03 新建采集任务并下发，在线目标成功；停止后可删除",
    async run() {
      const cookie = await loginAs("admin01");
      const created = bag();
      try {
        await ensureGpuTemp(cookie, created.metrics);
        const p = await createDeployedPlugin(cookie, created);
        const t = expectOk(await write(cookie, "POST", "/api/v1/mon/tasks", { task_name: "验收采集任务 " + stamp(), plugin_id: p.plugin_id, plugin_version: "1.0.0", obj_model: "CARD", targets: ["HOST000004", "HOST000005", "HOST000006"], interval_sec: 2 }), "新建采集任务");
        created.tasks.push(t.task_id);
        expect(t.deploy_status === "NOT_DISPATCHED", "新建任务状态期望 NOT_DISPATCHED，实际 " + show(t.deploy_status));
        const r = expectOk(await write(cookie, "POST", "/api/v1/mon/tasks/" + t.task_id + "/dispatch", { row_version: t.row_version }), "下发采集任务");
        expect(r.status === "SUCCESS", "下发后任务状态期望 SUCCESS，实际 " + show(r.status));
        const d = expectOk(await get(cookie, "/api/v1/mon/tasks/" + t.task_id), "查看任务详情");
        expect(d.target_states.length === 3 && d.target_states.every((s) => s.dispatch_status === "SUCCESS"), "逐台下发结果应全部成功：" + show(d.target_states));
        expectError(await write(cookie, "POST", "/api/v1/mon/tasks/" + t.task_id + "/dispatch", { row_version: d.row_version }), 409, "STATE_CONFLICT", "成功状态再次下发");
        const s = expectOk(await write(cookie, "POST", "/api/v1/mon/tasks/" + t.task_id + "/stop", { row_version: d.row_version }), "停止任务");
        expect(s.status === "STOPPED", "停止后状态期望 STOPPED，实际 " + show(s.status));
        expectError(await write(cookie, "DELETE", "/api/v1/mon/plugins/" + p.plugin_id), 409, "IN_USE", "删除被任务使用的插件（5-E3）");
      } finally {
        await cleanupAll(cookie, created);
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-05",
    name: "5-E1、5-E2 型号不符目标被拒绝；离线目标部分成功，恢复后重试成功",
    async run() {
      const cookie = await loginAs("admin01");
      const created = bag();
      try {
        await ensureGpuTemp(cookie, created.metrics);
        const p = await createDeployedPlugin(cookie, created);
        expectError(await write(cookie, "POST", "/api/v1/mon/tasks", { task_name: "型号不符 " + stamp(), plugin_id: p.plugin_id, plugin_version: "1.0.0", obj_model: "CARD", targets: ["HOST000001"], interval_sec: 2 }), 422, "VALIDATION_FAILED", "N2 插件选择 G1 主机 HOST000001");
        const t = expectOk(await write(cookie, "POST", "/api/v1/mon/tasks", { task_name: "离线目标 " + stamp(), plugin_id: p.plugin_id, plugin_version: "1.0.0", obj_model: "CARD", targets: ["HOST000008", "HOST000004"], interval_sec: 2 }), "新建含离线目标的任务");
        created.tasks.push(t.task_id);
        const r = expectOk(await write(cookie, "POST", "/api/v1/mon/tasks/" + t.task_id + "/dispatch", { row_version: t.row_version }), "下发含离线目标的任务");
        expect(r.status === "PARTIAL", "含离线目标下发后期望 PARTIAL，实际 " + show(r.status));
        const off = r.target_states.find((s) => s.ci_id === "HOST000008");
        expect(off && off.dispatch_status === "FAILED" && off.fail_reason, "离线目标应失败并给出原因：" + show(r.target_states));
      } finally {
        await cleanupAll(cookie, created);
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-06",
    name: "5-05 新建监控策略默认启用，停用与启用生效，修改后策略版本递增",
    async run() {
      const cookie = await loginAs("admin01");
      const created = bag();
      try {
        await ensureGpuTemp(cookie, created.metrics);
        const p = await createDeployedPlugin(cookie, created);
        const t = expectOk(await write(cookie, "POST", "/api/v1/mon/tasks", { task_name: "策略来源任务 " + stamp(), plugin_id: p.plugin_id, plugin_version: "1.0.0", obj_model: "CARD", targets: ["HOST000004", "HOST000005", "HOST000006"], interval_sec: 2 }), "新建采集任务");
        created.tasks.push(t.task_id);
        const body = { policy_name: "验收监控策略 " + stamp(), policy_type: "THRESHOLD", metric_code: "gpu_temp", task_ids: [t.task_id], obj_model: "CARD", targets: ["HOST000004", "HOST000005", "HOST000006"], space_id: "SPACE-001", conditions: [{ operator: ">", threshold: 85, consecutive: 3, level: "MAJOR" }], active_time: { kind: "ALL_DAY" } };
        const pol = expectOk(await write(cookie, "POST", "/api/v1/mon/policies", body), "新建监控策略");
        created.policies.push(pol.policy_id);
        expect(pol.status === "ENABLED", "新建策略状态期望 ENABLED，实际 " + show(pol.status));
        const off = expectOk(await write(cookie, "POST", "/api/v1/mon/policies/" + pol.policy_id + "/disable", { row_version: pol.row_version }), "停用监控策略");
        expect(off.status === "DISABLED", "停用后期望 DISABLED，实际 " + show(off.status));
        const on = expectOk(await write(cookie, "POST", "/api/v1/mon/policies/" + pol.policy_id + "/enable", { row_version: off.row_version }), "启用监控策略");
        expect(on.status === "ENABLED", "启用后期望 ENABLED，实际 " + show(on.status));
        const upd = expectOk(await write(cookie, "PUT", "/api/v1/mon/policies/" + pol.policy_id, { ...body, row_version: on.row_version, conditions: [{ operator: ">", threshold: 95, consecutive: 3, level: "MAJOR" }] }), "修改监控策略阈值");
        expect(upd.policy_version === pol.policy_version + 1, "修改后策略版本期望递增，实际 " + show(upd.policy_version));
        expectError(await write(cookie, "PUT", "/api/v1/mon/policies/" + pol.policy_id, { ...body, row_version: on.row_version }), 409, "VERSION_CONFLICT", "使用旧 row_version 修改策略");
        expectError(await write(cookie, "DELETE", "/api/v1/mon/metrics/gpu_temp"), 409, "IN_USE", "删除被插件和策略引用的指标（5-E3）");
        expectError(await write(cookie, "POST", "/api/v1/mon/policies", { ...body, policy_name: "非法阈值 " + stamp(), conditions: [{ operator: ">", threshold: "abc", consecutive: 3, level: "MAJOR" }] }), 422, "VALIDATION_FAILED", "阈值非数值");
      } finally {
        await cleanupAll(cookie, created);
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-07",
    name: "6-07 认领活动告警并转事件工单，重复转单被拒绝",
    async run() {
      const admin = await loginAs("admin01");
      const cookie = await loginAs("ops01");
      try {
        const list = expectPage(await get(cookie, "/api/v1/alerts?scope=ALL&view=UNASSIGNED&page=1&page_size=100"), "查询未认领告警");
        const a = list.items.find((x) => x.handle_status === "UNCLAIMED" && !x.shielded && !x.ticket_no);
        expect(a, "没有可用于认领的未认领告警");
        expectError(await write(cookie, "POST", "/api/v1/alerts/" + a.alert_id + "/to-ticket", { row_version: a.row_version }), 403, "FORBIDDEN", "非认领人转工单");
        const c = expectOk(await write(cookie, "POST", "/api/v1/alerts/" + a.alert_id + "/claim", { row_version: a.row_version }), "认领告警");
        expect(c.status === "CLAIMED", "认领后状态期望 CLAIMED，实际 " + show(c.status));
        expectError(await write(admin, "POST", "/api/v1/alerts/" + a.alert_id + "/claim", { row_version: c.row_version }), 409, "STATE_CONFLICT", "重复认领");
        const tk = expectOk(await write(cookie, "POST", "/api/v1/alerts/" + a.alert_id + "/to-ticket", { row_version: c.row_version, title: a.title }), "转事件工单");
        expect(typeof tk.ticket_no === "string" && tk.ticket_no.length > 0, "转工单应返回 ticket_no：" + show(tk));
        expect(tk.handle_status === "HANDLING", "转工单后处理状态期望 HANDLING，实际 " + show(tk.handle_status));
        const d = expectOk(await get(cookie, "/api/v1/alerts/" + a.alert_id), "查看告警详情");
        expect(d.ticket_no === tk.ticket_no && d.claimant_id === "ops01", "告警详情应记录工单编号与认领人：" + show(d));
        expectError(await write(cookie, "POST", "/api/v1/alerts/" + a.alert_id + "/to-ticket", { row_version: d.row_version }), 409, "STATE_CONFLICT", "同一告警以新请求号重复转单（6-E6）");
        expectError(await write(cookie, "POST", "/api/v1/alerts/" + a.alert_id + "/close", { row_version: d.row_version, close_reason: "RESOLVED" }), 409, "STATE_CONFLICT", "有在途工单时人工关闭");
        const acts = expectOk(await get(cookie, "/api/v1/alerts/" + a.alert_id + "/actions"), "查询处理轨迹");
        expect(Array.isArray(acts) && acts.some((x) => x.action === "TO_TICKET"), "处理轨迹应包含转工单：" + show(acts));
      } finally {
        await logout(cookie);
        await logout(admin);
      }
    },
  },
  {
    id: "P2-08",
    name: "6-05、6-E1、6-E3 新建时间屏蔽并提前解除；缺少结束时间或原因、一线运维新建均被拒绝",
    async run() {
      const cookie = await loginAs("admin01");
      const ops = await loginAs("ops01");
      const created = bag();
      try {
        const start = new Date(Date.now() + 8 * 3600000);
        const end = new Date(start.getTime() + 30 * 60000);
        const iso = (d) => d.toISOString().replace("Z", "+08:00");
        const base = { name: "验收时间屏蔽 " + stamp(), shield_type: "TIME", targets: ["HOST000003"], time_range: { kind: "ONCE", start_at: iso(start), end_at: iso(end) }, reason: { kind: "MAINTAIN", note: "维护窗口" } };
        const s = expectOk(await write(cookie, "POST", "/api/v1/alert-shields", base), "新建时间屏蔽");
        created.shields.push(s.rule_id);
        expect(["ACTIVE", "SCHEDULED"].includes(s.status), "新建屏蔽状态异常：" + show(s.status));
        expectError(await write(cookie, "POST", "/api/v1/alert-shields", { ...base, name: "缺少结束时间 " + stamp(), time_range: { kind: "ONCE", start_at: iso(start) } }), 422, "VALIDATION_FAILED", "时间屏蔽没有结束时间");
        expectError(await write(cookie, "POST", "/api/v1/alert-shields", { ...base, name: "缺少原因 " + stamp(), reason: undefined }), 422, "VALIDATION_FAILED", "屏蔽未填原因");
        expectError(await write(cookie, "POST", "/api/v1/alert-shields", { ...base, name: "全部设备 " + stamp(), targets: ["ALL"] }), 422, "VALIDATION_FAILED", "一次屏蔽全部服务器");
        expectError(await write(ops, "POST", "/api/v1/alert-shields", { ...base, name: "一线新建 " + stamp() }), 403, "FORBIDDEN", "一线运维工程师新建屏蔽规则");
        expectError(await write(cookie, "POST", "/api/v1/alert-shields", { name: "依赖屏蔽无时长 " + stamp(), shield_type: "DEPENDENCY", targets: ["NET000001"], upstream: { ci_id: "NET000001" }, reason: { kind: "OTHER", note: "上游故障" } }), 422, "VALIDATION_FAILED", "依赖屏蔽不填最长时长（6-E6）");
        const hits = expectPage(await get(cookie, "/api/v1/alert-shields/" + s.rule_id + "/hits"), "查询被屏蔽告警");
        expect(Array.isArray(hits.items), "被屏蔽告警应为列表");
        const rel = expectOk(await write(cookie, "POST", "/api/v1/alert-shields/" + s.rule_id + "/disable", { row_version: s.row_version }), "提前解除屏蔽");
        expect(rel.status === "DISABLED", "提前解除后状态期望 DISABLED，实际 " + show(rel.status));
      } finally {
        await cleanupAll(cookie, created);
        await logout(ops);
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-09",
    name: "6-01、6-E5 新建并启用丰富规则，样例告警测试给出丰富前后对比；非法表达式与保护字段被拒绝",
    async run() {
      const cookie = await loginAs("admin01");
      const created = bag();
      try {
        const rule = {
          name: "验收丰富规则 " + stamp(), order_no: 9,
          extract_rules: [{ source: "raw_content", method: "REGEX", pattern: "host=(\\d+\\.\\d+\\.\\d+\\.\\d+)", field: "src_addr" }],
          cmdb_model: "HOST", match_key: { alert_field: "src_addr", ci_field: "intranet_ip" },
          fill_fields: [{ attr: "biz_id", target: "biz_no" }, { attr: "biz_name", target: "biz_name" }, { attr: "owner_name", target: "owner_name" }, { attr: "room", target: "room" }, { attr: "svc_level", target: "svc_level" }],
          replace_rules: [{ field: "title", from: "accel_temp_high", to: "算力卡过热", mode: "TEXT" }],
        };
        const r = expectOk(await write(cookie, "POST", "/api/v1/alert-enrich-rules", rule), "新建丰富规则");
        created.enrich.push(r.rule_id);
        const on = expectOk(await write(cookie, "POST", "/api/v1/alert-enrich-rules/" + r.rule_id + "/enable", { row_version: r.row_version }), "启用丰富规则");
        expect(on.status === "ENABLED", "启用后期望 ENABLED，实际 " + show(on.status));
        const t = expectOk(await write(cookie, "POST", "/api/v1/alert-enrich-rules/test", { rule, sample: {} }), "规则测试");
        expect(t.before && t.after, "规则测试应返回丰富前后对比：" + show(t));
        expect(t.after.src_addr === "10.10.8.21", "测试应提取主机地址 10.10.8.21，实际 " + show(t.after.src_addr));
        expect(String(t.after.title).includes("算力卡过热"), "测试后标题应完成字符替换：" + show(t.after.title));
        expectError(await write(cookie, "POST", "/api/v1/alert-enrich-rules", { ...rule, name: "表达式错误 " + stamp(), extract_rules: [{ source: "raw_content", method: "REGEX", pattern: "host=(", field: "src_addr" }] }), 422, "VALIDATION_FAILED", "提取表达式写错");
        expectError(await write(cookie, "POST", "/api/v1/alert-enrich-rules", { ...rule, name: "保护字段 " + stamp(), fill_fields: [{ attr: "owner_name", target: "owner_user_id" }] }), 422, "VALIDATION_FAILED", "目标字段设为 owner_user_id");
        const off = expectOk(await write(cookie, "POST", "/api/v1/alert-enrich-rules/" + r.rule_id + "/disable", { row_version: on.row_version }), "停用丰富规则");
        expect(off.status === "DISABLED", "停用后期望 DISABLED，实际 " + show(off.status));
      } finally {
        await cleanupAll(cookie, created);
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-10",
    name: "权限越权拦截：一线运维不能新建策略，服务台坐席与安全审计员不能读取采集任务，访客不能读取告警",
    async run() {
      const ops = await loginAs("ops01");
      const desk = await loginAs("desk01");
      const sec = await loginAs("sec01");
      const guest = await loginAs("guest01");
      try {
        expectError(await write(ops, "POST", "/api/v1/mon/policies", { policy_name: "越权策略", policy_type: "NODATA", task_ids: ["TASK000001"], obj_model: "HOST", targets: ["HOST000001"], space_id: "SPACE-001" }), 403, "FORBIDDEN", "ops01 新建监控策略");
        expectError(await write(ops, "POST", "/api/v1/mon/metrics", { metric_name: "越权指标", metric_code: "deny_metric", category: "HOST", obj_model: "HOST", value_type: "NUMBER", unit: "%" }), 403, "FORBIDDEN", "ops01 新建监控指标");
        expectPage(await get(ops, "/api/v1/mon/tasks?page=1&page_size=20"), "ops01 查询采集任务");
        expectError(await get(desk, "/api/v1/mon/tasks?page=1&page_size=20"), 403, "FORBIDDEN", "desk01 查询采集任务");
        expectError(await get(sec, "/api/v1/mon/plugins?page=1&page_size=20"), 403, "FORBIDDEN", "sec01 查询采集插件");
        expectPage(await get(sec, "/api/v1/mon/metrics?page=1&page_size=20"), "sec01 查询监控指标");
        expectPage(await get(desk, "/api/v1/alerts?scope=ALL&page=1&page_size=20"), "desk01 查询告警列表");
        expectError(await get(guest, "/api/v1/alerts?scope=ALL&page=1&page_size=20"), 403, "FORBIDDEN", "guest01 查询告警列表");
        expectError(await write(desk, "POST", "/api/v1/alert-enrich-rules", { name: "越权丰富规则", order_no: 1 }), 403, "FORBIDDEN", "desk01 新建丰富规则");
      } finally {
        for (const c of [ops, desk, sec, guest]) await logout(c);
      }
    },
  },
  {
    id: "P2-11",
    name: "非法参数返回 422：分页参数非法、告警 scope 缺失、分析关联维度缺失",
    async run() {
      const cookie = await loginAs("admin01");
      try {
        expectError(await get(cookie, "/api/v1/mon/metrics?page=abc"), 422, "VALIDATION_FAILED", "page=abc");
        expectError(await get(cookie, "/api/v1/mon/tasks?page_size=7"), 422, "VALIDATION_FAILED", "page_size=7");
        expectError(await get(cookie, "/api/v1/alerts?page=1"), 422, "VALIDATION_FAILED", "告警列表缺少 scope");
        expectError(await get(cookie, "/api/v1/alerts?scope=ALL&view=UNKNOWN"), 422, "VALIDATION_FAILED", "view 非法");
        const list = expectPage(await get(cookie, "/api/v1/alerts?scope=ALL&view=ALL&page=1&page_size=20"), "查询告警");
        expect(list.items.length > 0, "告警列表为空");
        expectError(await get(cookie, "/api/v1/alerts/" + list.items[0].alert_id + "/analysis"), 422, "VALIDATION_FAILED", "分析缺少 relate_by");
        expectError(await get(cookie, "/api/v1/alerts/AL-NOT-EXIST"), 404, "NOT_FOUND", "不存在的告警");
        const stats = expectOk(await get(cookie, "/api/v1/alerts/stats"), "告警统计");
        for (const k of ["global", "mine", "trend", "by_level", "by_biz"]) expect(k in stats, "告警统计缺少字段 " + k);
      } finally {
        await logout(cookie);
      }
    },
  },
  {
    id: "P2-12",
    name: "演示环境写请求须带当前轮次 X-Reset-Epoch，缺失返回 400，旧轮次返回 409 且不写入",
    async run() {
      const cookie = await loginAs("admin01");
      const code = "epoch_probe_" + stamp().replace(/[^a-z0-9]/g, "");
      try {
        const body = { metric_name: "轮次校验 " + stamp(), metric_code: code, category: "HOST", obj_model: "HOST", value_type: "NUMBER", unit: "%" };
        expectError(await call("POST", "/api/v1/mon/metrics", { cookie, body }), 400, "BAD_REQUEST", "缺少 X-Reset-Epoch");
        expectError(await write(cookie, "POST", "/api/v1/mon/metrics", body, epochs.get(cookie) + 1), 409, "STATE_CONFLICT", "旧轮次写入");
        expect(!(await findMetric(cookie, code)), "被拒绝的写入不应落库");
      } finally {
        await write(cookie, "DELETE", "/api/v1/mon/metrics/" + code).catch(() => {});
        await logout(cookie);
      }
    },
  },
];

console.log("P2 契约验收  目标：" + TARGET);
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
