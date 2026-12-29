// 研发期模拟服务（Mock）。端口 4010，路径、入参、出参、错误码按 docs/architecture/03_前后端接口协议与后端函数清单.md。
// 仅研发期使用，交付构建不包含。数据全部为设计文档 3.4、5.5.1、5.5.2 中的虚构演示数据。
import http from "node:http";
import crypto from "node:crypto";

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

function nowIso() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().replace("Z", "+08:00");
}
function envelope(code, message, data, errors, requestId) {
  return { code, message, data: data ?? null, errors: errors ?? [], request_id: requestId, server_time: nowIso() };
}
const STATUS = {
  OK: 200, UNAUTHENTICATED: 401, LOGIN_FAILED: 401, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION_FAILED: 422,
};
const MESSAGE = {
  OK: "成功", UNAUTHENTICATED: "登录已过期，请重新登录", LOGIN_FAILED: "用户名或口令错误",
  FORBIDDEN: "您没有权限执行此操作", NOT_FOUND: "对象不存在", VALIDATION_FAILED: "参数校验失败",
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

const MENUS_ALL = [
  { key: "cmdb", label: "CMDB 台账", path: "/cmdb" },
  { key: "entry", label: "入场流程管理", children: [
    { key: "f01", label: "入场管理流程增删改查", path: "/entry/flows" },
    { key: "f02", label: "服务级别SLA管理", path: "/entry/sla" },
    { key: "f03", label: "邮件服务渠道管理", path: "/entry/mail" },
    { key: "f04", label: "入场服务目录", path: "/entry/catalog" },
  ] },
  { key: "log", label: "运维人员日志管理", children: [
    { key: "f05", label: "日志清洗", path: "/log/clean" },
    { key: "f06", label: "日志存储", path: "/log/storage" },
    { key: "f07", label: "日志脱敏规则配置", path: "/log/mask" },
    { key: "f08", label: "日志监控告警", path: "/log/alert" },
    { key: "f09", label: "配置日志仪表盘", path: "/log/dashboard" },
    { key: "f10", label: "日志聚类分析规则配置", path: "/log/cluster" },
    { key: "f11", label: "大模型接入管理", path: "/log/models" },
    { key: "f12", label: "模型授权管理", path: "/log/grants" },
    { key: "f13", label: "限流策略管理", path: "/log/limits" },
    { key: "f14", label: "知识库管理", path: "/log/kb" },
    { key: "f15", label: "Agent智能体", path: "/log/agents" },
  ] },
  { key: "desk", label: "服务台指标数据分析", children: [
    { key: "f16", label: "算力服务器监控指标管理", path: "/desk/metrics" },
    { key: "f17", label: "算力服务器监控插件管理", path: "/desk/plugins" },
    { key: "f18", label: "算力服务器监控采集任务管理", path: "/desk/tasks" },
    { key: "f19", label: "算力服务器监控策略管理", path: "/desk/policies" },
    { key: "f20", label: "算力服务器告警总览", path: "/desk/alerts" },
    { key: "f21", label: "算力服务器告警分析", path: "/desk/alert-analysis" },
    { key: "f22", label: "算力服务器告警屏蔽规则管理", path: "/desk/shield" },
    { key: "f23", label: "算力服务器告警丰富规则管理", path: "/desk/enrich" },
  ] },
  { key: "survey", label: "满意度回访调查", children: [
    { key: "f24", label: "问卷设计", path: "/survey/design" },
    { key: "f25", label: "问卷触发规则管理", path: "/survey/triggers" },
    { key: "f26", label: "问卷填写人管理", path: "/survey/respondents" },
  ] },
  { key: "viz", label: "运维人员数据分析可视化", children: [
    { key: "f27", label: "数据源管理", path: "/viz/sources" },
    { key: "f28", label: "素材管理", path: "/viz/materials" },
    { key: "f29", label: "大屏模版", path: "/viz/templates" },
    { key: "f30", label: "演示舱", path: "/viz/cockpit" },
  ] },
  { key: "report", label: "运维人员报表分析管理", children: [
    { key: "f31", label: "数据集", path: "/report/datasets" },
    { key: "f32", label: "数据源", path: "/report/sources" },
  ] },
  { key: "gw", label: "API 网关", children: [
    { key: "f33", label: "权限管理", path: "/gw/permissions" },
    { key: "f34", label: "运行数据查看", path: "/gw/usage" },
  ] },
];
// 1.7.2：CMDB 轻量台账 R1 ●，R4/R5/R6 ○，R2/R3/R7/R8 —。
const CMDB_READ = new Set(["R1", "R4", "R5", "R6"]);
function menusFor(user) {
  const canCmdb = user.roles.some((r) => CMDB_READ.has(r));
  return MENUS_ALL.filter((m) => m.key !== "cmdb" || canCmdb);
}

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
const strip = ({ updated_at, ...rest }) => rest;
const kw = (q) => (q.get("keyword") || "").trim().toLowerCase();

const server = http.createServer(async (req, res) => {
  const requestId = req.headers["x-request-id"] || crypto.randomUUID();
  const url = new URL(req.url, "http://localhost");
  const send = (code, data, errors, headers = {}) => {
    res.writeHead(STATUS[code] || 500, { "Content-Type": "application/json; charset=utf-8", "X-Request-Id": requestId, ...headers });
    res.end(JSON.stringify(envelope(code, MESSAGE[code] || code, data, errors, requestId)));
  };
  const p = url.pathname;
  const q = url.searchParams;

  if (req.method === "POST" && p === "/api/v1/auth/login") {
    const body = await readBody(req);
    if (!body || typeof body.username !== "string" || typeof body.password !== "string" || !body.username || !body.password) {
      return send("VALIDATION_FAILED", null, [{ code: "VALIDATION_FAILED", field: !body?.username ? "username" : "password", msg: "必填" }]);
    }
    const u = USERS[body.username.trim().toLowerCase()];
    if (!u || u.status !== "ACTIVE" || body.password !== MOCK_PASSWORD) return send("LOGIN_FAILED");
    const sid = crypto.randomUUID();
    sessions.set(sid, u.user_id);
    const expire = new Date(Date.now() + 8 * 3600 * 1000 + 8 * 3600 * 1000).toISOString().replace("Z", "+08:00");
    return send("OK", { user_id: u.user_id, roles: u.roles, expire_at: expire }, [], { "Set-Cookie": "OPS_SID=" + sid + "; Path=/; HttpOnly; SameSite=Lax" });
  }

  const user = currentUser(req);

  if (req.method === "POST" && p === "/api/v1/auth/logout") {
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
      env: "demo", reset_epoch: 1,
    });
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
    return send("OK", { ci: strip(ci), detail: {}, cards: [], ports: [], maintainers: ci.primary_maintainer ? [{ name: ci.primary_maintainer, role: "PRIMARY" }] : [] });
  }

  return send("NOT_FOUND");
});

server.listen(PORT, "127.0.0.1", () => console.log("[mock] http://localhost:" + PORT));
