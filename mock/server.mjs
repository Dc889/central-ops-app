// 研发期模拟服务（Mock）。端口 4010，路径、入参、出参、错误码按 docs/architecture/03_前后端接口协议与后端函数清单.md。
// 仅研发期使用，交付构建不包含。数据全部为设计文档 3.4、5.5.1、5.5.2 中的虚构演示数据。
import http from "node:http";
import crypto from "node:crypto";
import { systemTable } from "./data/system.mjs";
import { getOverview } from "./data/overview.mjs";
import { getTable } from "./data/tables.mjs";
import { createP1Mock } from "./p1.mjs";
import { createP2Store, createP2Handler } from "./data/p2.mjs";
import { createP3Store, createP3Handler } from "./data/p3.mjs";
import { createP4Store, createP4Handler } from "./data/p4.mjs";
import { createP5Store, createP5Handler } from "./data/p5.mjs";

const PORT = Number(process.env.MOCK_PORT || 4010);
// 模拟账号口令仅用于研发期 Mock，可用环境变量覆盖。
const MOCK_PASSWORD = process.env.MOCK_PASSWORD || "Mock@2026demo";

const USERS = {
  admin01: { user_id: "admin01", person_id: "P000001", name: "陈启明", roles: ["R1"], status: "ACTIVE" },
  ops01: { user_id: "ops01", person_id: "P000006", name: "李明", roles: ["R4"], status: "ACTIVE" },
  ops03: { user_id: "ops03", person_id: "P000008", name: "孙悦", roles: ["R4"], status: "ACTIVE" },
  desk01: { user_id: "desk01", person_id: "P000009", name: "何静", roles: ["R5"], status: "ACTIVE" },
  sec01: { user_id: "sec01", person_id: "P000010", name: "高远", roles: ["R6"], status: "ACTIVE" },
  guest01: { user_id: "guest01", person_id: "P000014", name: "访客甲", roles: ["R8"], status: "ACTIVE" },
  off01: { user_id: "off01", person_id: "P000015", name: "停用甲", roles: ["R7"], status: "DISABLED" },
};

const BIZ = [
  { biz_id: "BIZ-001", biz_name: "智能客服推理", biz_level: "L1" },
  { biz_id: "BIZ-002", biz_name: "智能文档处理", biz_level: "L2" },
  { biz_id: "BIZ-003", biz_name: "模型训练平台", biz_level: "L2" },
  { biz_id: "BIZ-004", biz_name: "内部测试环境", biz_level: "L3" },
].map((b, i) => ({
  ...b,
  org_id: "ORG-001",
  project_id: "PRJ-00" + (i + 1),
  supplier_id: null,
  owner_user_id: "admin01",
  ops_owner_user_id: "admin01",
  lifecycle: "RUNNING",
  svc_level: null,
  row_version: 1,
  updated_at: "2026-12-2" + (i + 1) + "T09:00:00.000+08:00",
}));
const bizName = (id) => (BIZ.find((b) => b.biz_id === id) || {}).biz_name || null;

// 主机：型号、业务、离线、主维护人按设计文档 5.5.2。
const HOSTS = [
  ["HOST000001", "gpu-a01", "G1", "BIZ-001", "ONLINE", "李明"],
  ["HOST000002", "gpu-a02", "G1", "BIZ-001", "ONLINE", "赵强"],
  ["HOST000003", "gpu-a03", "G1", "BIZ-001", "ONLINE", null],
  ["HOST000004", "gpu-b01", "N2", "BIZ-002", "ONLINE", "孙悦"],
  ["HOST000005", "gpu-b02", "N2", "BIZ-002", "ONLINE", "孙悦"],
  ["HOST000006", "gpu-b03", "N2", "BIZ-002", "ONLINE", "孙悦"],
  ["HOST000007", "gpu-b04", "N2", "BIZ-002", "ONLINE", "孙悦"],
  ["HOST000008", "gpu-b05", "N2", "BIZ-002", "OFFLINE", "孙悦"],
  ["HOST000009", "gpu-c01", "N2", "BIZ-003", "ONLINE", "许诺"],
  ["HOST000010", "gpu-d01", "G2", "BIZ-004", "ONLINE", "陈启明"],
  ["HOST000011", "gpu-d02", "N1", "BIZ-004", "ONLINE", "陈启明"],
  ["HOST000012", "gpu-d03", "N1", "BIZ-004", "ONLINE", null],
];
const demoClusters = ["推理集群", "训练集群", "验证集群"];
for (let n = 0; n < 12; n++) {
  HOSTS.push(["HOST000" + (101 + n), "compute-" + (101 + n), "G2", "BIZ-001", "ONLINE", null]);
}
const cardsByHost = Object.fromEntries(HOSTS.map(([id], index) => [id,
  Array.from({length:index < 12 ? 4 : 8}, (_, i) => ({card_id:id + "-" + (i+1),slot_no:i+1,health_status:"HEALTHY"}))
]));
const NETDEVS = [
  ["NET000001", "sw-core-01", "10.10.0.1", "BIZ-002", "陈启明"],
  ["NET000002", "sw-core-02", "10.10.0.2", "BIZ-001", null],
];
// 进程与服务：名称与部署主机为演示补充的虚构数据。
const SERVICES = [
  ["SVC000001", "infer-gateway", "HOST000001", "BIZ-001"],
  ["SVC000002", "infer-worker", "HOST000002", "BIZ-001"],
  ["SVC000003", "doc-parser", "HOST000004", "BIZ-002"],
  ["SVC000004", "doc-indexer", "HOST000005", "BIZ-002"],
  ["SVC000005", "train-scheduler", "HOST000009", "BIZ-003"],
  ["SVC000006", "test-runner", "HOST000010", "BIZ-004"],
  ["SVC000007", "train-worker", "HOST000009", "BIZ-003"],
  ["SVC000008", "report-exporter", "HOST000011", "BIZ-004"],
];

const CIS = [
  ...HOSTS.map(([ci_id, ci_name, device_model, biz_id, run_status, primary_maintainer], i) => ({
    ...(i >= 12 ? {cluster_id:"DEMO-C" + (1 + Math.floor((i-12)/4)),cluster_name:demoClusters[Math.floor((i-12)/4)]} : {}),
    ci_id, ci_type: "HOST", ci_name, ip: "10.10.8." + (19 + i), biz_id, biz_name: bizName(biz_id),
    device_model, run_status, primary_maintainer,
    updated_at: "2026-12-2" + (i % 8 + 1) + "T10:" + String(10 + i).padStart(2, "0") + ":00.000+08:00",
  })),
  ...NETDEVS.map(([ci_id, ci_name, ip, biz_id, primary_maintainer], i) => ({
    ci_id, ci_type: "NETDEV", ci_name, ip, biz_id, biz_name: bizName(biz_id),
    device_model: null, run_status: null, primary_maintainer,
    updated_at: "2026-12-19T0" + (i + 1) + ":00:00.000+08:00",
  })),
  ...SERVICES.map(([ci_id, ci_name, host, biz_id], i) => ({
    ci_id, ci_type: "SERVICE", ci_name, ip: (HOSTS.find((h) => h[0] === host) ? "10.10.8." + (19 + HOSTS.findIndex((h) => h[0] === host)) : null),
    biz_id, biz_name: bizName(biz_id), device_model: null, run_status: null, primary_maintainer: null,
    updated_at: "2026-12-18T0" + (i + 1) + ":00:00.000+08:00",
  })),
];

const sessions = new Map(); // sid -> user_id
const p4 = createP4Handler({ store: createP4Store(), nowIso });
const p2 = createP2Handler({
  store: createP2Store(), hosts: HOSTS, cardsByHost, biz: BIZ, users: USERS, nowIso,
  paginate: (list, q, fields, pk) => paginate(list, q, fields, pk),
});

function nowIso() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().replace("Z", "+08:00");
}
function envelope(code, message, data, errors, requestId) {
  return { code, message, data: data ?? null, errors: errors ?? [], request_id: requestId, server_time: nowIso() };
}
const STATUS = {
  OK: 200, BAD_REQUEST: 400, UNAUTHENTICATED: 401, LOGIN_FAILED: 401, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION_FAILED: 422,
  VERSION_CONFLICT: 409, STATE_CONFLICT: 409, DUPLICATE_NAME: 409, IN_USE: 409, CRED_AMBIGUOUS: 400, IDENTITY_INVALID: 401,
  COCKPIT_DENIED: 403, METHOD_DENIED: 405,
  QUARANTINE_LOCKED: 409, COND_EMPTY: 422, K_INVALID: 422, DATA_EGRESS_DENIED: 403, DATA_LEVEL_UNKNOWN: 422,
  TOOL_ARGS_INVALID: 422, APP_DISABLED: 403, READONLY_VIOLATION: 422,
};
const MESSAGE = {
  OK: "成功", UNAUTHENTICATED: "登录已过期，请重新登录", LOGIN_FAILED: "用户名或口令错误",
  FORBIDDEN: "您没有权限执行此操作", NOT_FOUND: "对象不存在", VALIDATION_FAILED: "参数校验失败",
  BAD_REQUEST: "请求无法处理", VERSION_CONFLICT: "数据已被他人修改，请刷新后重试", STATE_CONFLICT: "当前状态不允许此操作",
  DUPLICATE_NAME: "名称或编码已存在", IN_USE: "对象已被引用，不能执行此操作",
};

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function currentUser(req) {
  const sid = cookies(req).OPS_SID;
  const uid = sid && sessions.get(sid);
  return uid ? USERS[uid] : null;
}
function readBody(req) {
  return new Promise((resolve) => {
    let buf = "";
    req.on("data", (c) => (buf += c));
    req.on("end", () => {
      if (!buf) return resolve({});
      try { resolve(JSON.parse(buf)); } catch { resolve(null); }
    });
  });
}

// 左侧导航：按真实企业级集中运维平台的业务领域组织为 7 大业务域、16 个侧边栏叶子入口（含运维总览与平台管理）。
// 招标条款只是验收清单，不作为菜单命名依据；细粒度规则配置收进各工作台的页内 Tabs。
// 对应关系见 docs/architecture/05_招标必演示项与真实菜单对照表.md。
const MENUS_ALL = [
  { key: "overview", label: "运维总览", path: "/overview" },
  { key: "asset", label: "资产中心", children: [
    { key: "cmdb", label: "CMDB 台账", path: "/cmdb" },
  ] },
  { key: "service", label: "服务台", children: [
    { key: "svc-entry", label: "入场工单", path: "/service/entry" },
    { key: "svc-settings", label: "服务台配置", path: "/service/settings" },
    { key: "svc-survey", label: "满意度回访", path: "/service/survey" },
  ] },
  { key: "monitor", label: "监控告警", children: [
    { key: "mon-alerts", label: "告警中心", path: "/monitor/alerts" },
    { key: "mon-compute", label: "算力监控", path: "/monitor/compute" },
  ] },
  { key: "logs", label: "日志中心", children: [
    { key: "log-explore", label: "日志检索与看板", path: "/logs/explore" },
    { key: "log-governance", label: "日志治理", path: "/logs/governance" },
  ] },
  { key: "ai", label: "AI 中心", children: [
    { key: "ai-models", label: "模型服务", path: "/ai/models" },
    { key: "ai-kb", label: "知识库", path: "/ai/kb" },
    { key: "ai-agents", label: "智能体", path: "/ai/agents" },
  ] },
  { key: "insight", label: "数据洞察", children: [
    { key: "bi-screens", label: "数据大屏", path: "/bi/screens" },
    { key: "bi-reports", label: "自助报表", path: "/bi/reports" },
  ] },
  { key: "platform", label: "平台管理", children: [
    { key: "gw-manage", label: "API 网关", path: "/gateway" },
    { key: "sys-access", label: "系统与权限", path: "/system" },
  ] },
];
// 1.7.2：CMDB 轻量台账 R1 ●，R4/R5/R6 ○，R2/R3/R7/R8 —。
const CMDB_READ = new Set(["R1", "R4", "R5", "R6"]);
function menusFor(user) {
  const canCmdb = user.roles.some((r) => CMDB_READ.has(r));
  if (canCmdb) return MENUS_ALL;
  return MENUS_ALL
    .map((m) => (m.children ? { ...m, children: m.children.filter((c) => c.key !== "cmdb") } : m))
    .filter((m) => m.key !== "cmdb" && (!m.children || m.children.length > 0));
}

let p1;
const CI_SORT = new Set(["ci_id", "ci_name", "updated_at"]);
const BIZ_SORT = new Set(["biz_id", "biz_name", "updated_at"]);

function paginate(list, q, sortFields, pk) {
  const errors = [];
  const page = q.has("page") ? Number(q.get("page")) : 1;
  const size = q.has("page_size") ? Number(q.get("page_size")) : 20;
  if (!Number.isInteger(page) || page < 1) errors.push({ code: "VALIDATION_FAILED", field: "page", msg: "页码须为不小于 1 的整数" });
  if (![20, 50, 100].includes(size)) errors.push({ code: "VALIDATION_FAILED", field: "page_size", msg: "每页条数只能是 20、50 或 100" });
  let field = "updated_at", dir = "desc";
  if (q.get("sort")) {
    const [f, d] = String(q.get("sort")).split(":");
    if (!sortFields.has(f) || !["asc", "desc"].includes(d)) errors.push({ code: "VALIDATION_FAILED", field: "sort", msg: "排序字段不在允许范围内" });
    else { field = f; dir = d; }
  }
  if (errors.length) return { errors };
  const sorted = [...list].sort((a, b) => {
    const av = a[field] ?? "", bv = b[field] ?? "";
    let c = av < bv ? -1 : av > bv ? 1 : 0;
    if (dir === "desc") c = -c;
    if (c === 0) c = a[pk] < b[pk] ? -1 : a[pk] > b[pk] ? 1 : 0;
    return c;
  });
  return { items: sorted.slice((page - 1) * size, page * size), total: sorted.length, page, page_size: size };
}
const p3 = createP3Handler({ store: createP3Store(), users: USERS, biz: BIZ, nowIso, paginate });
const P3_PREFIX = /^\/api\/v1\/(tickets(\/|$)|flows(\/|$)|slas(\/|$)|sla-holidays$|mail-channels(\/|$)|mail-inbox(\/|$)|catalogs(\/|$)|catalog\/templates$|portal\/catalogs(\/|$)|catalog-stats$|surveys(\/|$)|survey-triggers(\/|$)|survey-respondents(\/|$)|survey-followups(\/|$)|satisfaction\/stats$|service\/persons$)/;
const strip = ({ updated_at, ...rest }) => rest;
const kw = (q) => (q.get("keyword") || "").trim().toLowerCase();

p1 = createP1Mock({ USERS, BIZ, CIS, sessions, password: MOCK_PASSWORD, nowIso, paginate, cookies, readBody });

const p5 = createP5Handler({ store: createP5Store(), users: USERS, biz: BIZ, cis: CIS, epoch: () => p1.epoch() });

const server = http.createServer(async (req, res) => {
  const requestId = req.headers["x-request-id"] || crypto.randomUUID();
  const url = new URL(req.url, "http://localhost");
  const send = (code, data, errors, headers = {}, message) => {
    if (code === "__BINARY__") {
      const h = { "Content-Type": data.type, "Content-Length": data.buf.length, "X-Request-Id": requestId, "X-Reset-Epoch": String(p1.epoch()), "X-Content-Type-Options": "nosniff" };
      if (data.filename) h['Content-Disposition'] = 'attachment; filename*=UTF-8' + String.fromCharCode(39,39) + encodeURIComponent(data.filename);
      if (data.truncated) h["X-Truncated"] = "true";
      if (data.type === 'image/svg+xml') h['Content-Security-Policy'] = 'sandbox';
      res.writeHead(200, h); res.end(data.buf); return;
    }
    if (code === "__GATEWAY_ERROR__") {
      res.writeHead(data.status, { "Content-Type": "application/json; charset=utf-8", "X-Request-Id": data.request_id });
      res.end(JSON.stringify(envelope(data.body.code || "ERROR", data.body.message || data.body.code || "请求失败", null, [], data.request_id))); return;
    }
    res.writeHead(STATUS[code] || 500, { "Content-Type": "application/json; charset=utf-8", "X-Request-Id": requestId, "X-Reset-Epoch": String(p1.epoch()), ...headers });
    res.end(JSON.stringify(envelope(p === "/api/v1/mon/cards/latest" && code === "OK" ? 0 : code, message || MESSAGE[code] || code, data, errors, requestId)));
  };
  const p = url.pathname;
  const q = url.searchParams;

  if (p.startsWith("/gw/") && p5.gateway(req, url, send)) return;

  if (await p1.handle(req, res, url, send, requestId)) return;

  // 进程探活，匿名可访问，与 backend 的 HealthController 一致。
  if (req.method === "GET" && p === "/api/v1/health") {
    return send("OK", { status: "UP" });
  }

  if (req.method === "POST" && p === "/api/v1/auth/login") {
    const body = await readBody(req);
    if (!body || typeof body.username !== "string" || typeof body.password !== "string" || !body.username || !body.password) {
      return send("VALIDATION_FAILED", null, [{ code: "VALIDATION_FAILED", field: !body?.username ? "username" : "password", msg: "必填" }]);
    }
    const u = USERS[body.username.trim().toLowerCase()];
    if (!u || u.status !== "ACTIVE" || body.password !== MOCK_PASSWORD) return send("LOGIN_FAILED");
    const sid = crypto.randomUUID();
    sessions.set(sid, u.user_id);
    p1.audit(u, "LOGIN", "SYS_USER", u.user_id, "SUCCESS", requestId, req);
    const expire = new Date(Date.now() + 8 * 3600 * 1000 + 8 * 3600 * 1000).toISOString().replace("Z", "+08:00");
    return send("OK", { user_id: u.user_id, roles: u.roles, expire_at: expire }, [], { "Set-Cookie": "OPS_SID=" + sid + "; Path=/; HttpOnly; SameSite=Lax" });
  }

  const user = currentUser(req);

  if (req.method === "POST" && p === "/api/v1/auth/logout") {
    const supplied = req.headers["x-reset-epoch"];
    const rid = req.headers["x-request-id"];
    if (!rid || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(rid)))
      return send("BAD_REQUEST", null, [{ code: "BAD_REQUEST", field: "X-Request-Id", msg: "请求头校验失败" }]);
    if (supplied === undefined || !/^\d+$/.test(String(supplied)))
      return send("BAD_REQUEST", null, [{ code: "BAD_REQUEST", field: "X-Reset-Epoch", msg: "请求头校验失败" }]);
    if (Number(supplied) !== p1.epoch())
      return send("STATE_CONFLICT", null, [{ code: "STATE_CONFLICT", field: "X-Reset-Epoch", msg: "演示轮次不一致" }]);
    const sid = cookies(req).OPS_SID;
    if (sid) sessions.delete(sid);
    return send("OK", { ok: true }, [], { "Set-Cookie": "OPS_SID=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" });
  }

  if (!p.startsWith("/api/v1/")) return send("NOT_FOUND");
  if (!user) return send("UNAUTHENTICATED");

  if (req.method === "GET" && p === "/api/v1/auth/me") {
    return send("OK", {
      user_id: user.user_id, person_id: user.person_id, name: user.name, roles: user.roles,
      can_handle_entry: false, menus: menusFor(user), perms: user.roles.some((r) => CMDB_READ.has(r)) ? ["cmdb:read"] : [],
      env: "demo", reset_epoch: p1.epoch(),
    });
  }

  if (req.method === "GET" && p === "/api/v1/workbench/overview") {
    return send("OK", getOverview(CIS));
  }
  if (req.method === "GET" && p === "/api/v1/workbench/tables") {
    const data = getTable(q.get("page"), q.get("tab"));
    return data ? send("OK", data) : send("NOT_FOUND");
  }
  if (req.method === "GET" && p.startsWith("/api/v1/system/")) {
    const rows = systemTable(p.slice("/api/v1/system/".length), USERS);
    return rows ? send("OK", rows) : send("NOT_FOUND");
  }

  // 演示环境写请求须带 X-Request-Id 与当前轮次 X-Reset-Epoch（接口契约 1.3）。
  if (/^\/api\/v1\/alerts\/[^/]+\/logs$/.test(p) && (await p4(req, p, q, user, readBody, send))) return;
  if (/^\/api\/v1\/(mon\/|alerts(\/|$)|alert-shields(\/|$)|alert-enrich-rules(\/|$))/.test(p)) {
    if (req.method !== "GET") {
      const epoch = req.headers["x-reset-epoch"];
      if (!req.headers["x-request-id"] || epoch === undefined) return send("BAD_REQUEST");
      if (!/^\d+$/.test(String(epoch))) return send("BAD_REQUEST");
      if (Number(epoch) !== p1.epoch()) return send("STATE_CONFLICT", null, null, {}, "演示数据轮次已更新，请刷新后重试");
    }
    if (await p2(req, p, q, user, readBody, send)) return;
  }
  if (P3_PREFIX.test(p)) {
    if (req.method !== "GET") {
      const epoch = req.headers["x-reset-epoch"];
      if (!req.headers["x-request-id"] || epoch === undefined) return send("BAD_REQUEST");
      if (!/^\d+$/.test(String(epoch))) return send("BAD_REQUEST");
      if (Number(epoch) !== p1.epoch()) return send("STATE_CONFLICT", null, null, {}, "演示数据轮次已更新，请刷新后重试");
    }
    if (await p3(req, p, q, user, readBody, send)) return;
  }

  // P4 日志与大模型接口。演示环境写请求须带 X-Request-Id 与当前轮次 X-Reset-Epoch（接口契约 1.3）。
  if (/^\/api\/v1\/(log\/|logs(\/|$)|ingest\/logs$|demo\/inject\/logs$|llm\/|apps(\/|$)|credentials\/|kb(\/|$)|agents(\/|$)|agent-)/.test(p)) {
    if (req.method !== "GET") {
      const epoch = req.headers["x-reset-epoch"];
      if (!req.headers["x-request-id"] || epoch === undefined) return send("BAD_REQUEST");
      if (!/^\d+$/.test(String(epoch))) return send("BAD_REQUEST");
      if (Number(epoch) !== p1.epoch()) return send("STATE_CONFLICT", null, null, {}, "演示数据轮次已更新，请刷新后重试");
    }
    if (await p4(req, p, q, user, readBody, send)) return;
  }
  // P5 数据大屏、自助报表与 API 网关。
  if (p.startsWith("/api/v1/") && ["vis", "rpt", "play", "gw"].includes(p.split("/")[3])) {
    if (req.method !== "GET") {
      const rid = req.headers["x-request-id"];
      const epoch = req.headers["x-reset-epoch"];
      if (typeof rid !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rid))
        return send("BAD_REQUEST", null, [{ code: "BAD_REQUEST", field: "X-Request-Id", msg: "请求头校验失败" }]);
      if (epoch === undefined || !/^[0-9]+$/.test(String(epoch)))
        return send("BAD_REQUEST", null, [{ code: "BAD_REQUEST", field: "X-Reset-Epoch", msg: "请求头校验失败" }]);
      if (Number(epoch) !== p1.epoch())
        return send("STATE_CONFLICT", null, [{ code: "STATE_CONFLICT", field: "X-Reset-Epoch", msg: "演示轮次不一致" }], {}, "演示数据轮次已更新，请刷新后重试");
    }
    if (await p5(req, p, q, user, readBody, send)) return;
    return send("NOT_FOUND");
  }
  const cmdbRoute = p === "/api/v1/cmdb/biz" || p === "/api/v1/cmdb/cis" || p.startsWith("/api/v1/cmdb/cis/");
  if (cmdbRoute && !user.roles.some((r) => CMDB_READ.has(r))) return send("FORBIDDEN");

  if (req.method === "GET" && p === "/api/v1/cmdb/biz") {
    let list = BIZ;
    const k = kw(q);
    if (k) list = list.filter((b) => b.biz_name.toLowerCase().includes(k));
    if (q.get("biz_level")) list = list.filter((b) => b.biz_level === q.get("biz_level"));
    const r = paginate(list, q, BIZ_SORT, "biz_id");
    if (r.errors) return send("VALIDATION_FAILED", null, r.errors);
    return send("OK", r);
  }

  if (req.method === "GET" && p === "/api/v1/cmdb/cis") {
    let list = CIS;
    const k = kw(q);
    if (k) list = list.filter((c) => c.ci_name.toLowerCase().includes(k));
    for (const f of ["ci_type", "biz_id", "device_model", "run_status"]) {
      if (q.get(f)) list = list.filter((c) => c[f] === q.get(f));
    }
    const r = paginate(list, q, CI_SORT, "ci_id");
    if (r.errors) return send("VALIDATION_FAILED", null, r.errors);
    return send("OK", { ...r, items: r.items.map(strip) });
  }

  const m = /^\/api\/v1\/cmdb\/cis\/([^/]+)$/.exec(p);
  if (req.method === "GET" && m) {
    const ci = CIS.find((c) => c.ci_id === decodeURIComponent(m[1]));
    if (!ci) return send("NOT_FOUND");
    return send("OK", { ci: strip(ci), detail: {}, cards: cardsByHost[ci.ci_id] ?? [], ports: [], maintainers: ci.primary_maintainer ? [{ name: ci.primary_maintainer, role: "PRIMARY" }] : [] });
  }

  return send("NOT_FOUND");
});

server.listen(PORT, "127.0.0.1", () => console.log("[mock] http://localhost:" + server.address().port));
