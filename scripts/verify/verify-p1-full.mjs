#!/usr/bin/env node
// P1 底座完整契约验收，依据 docs/architecture/03_前后端接口协议与后端函数清单.md。
// --target=<地址> 优先于 VERIFY_TARGET，默认 http://127.0.0.1:4010。
// --gateway=<地址> 优先于 VERIFY_GATEWAY；未提供时不执行网关探测。
// 默认在末尾执行一次演示复位；--skip-reset 仅检查演示控制台与复位接口的只读及拒绝分支。
// VERIFY_PASSWORD：账号口令；VERIFY_GATEWAY_APP_CODE、VERIFY_GATEWAY_APP_SECRET：网关应用凭证。
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function options(argv, env) {
  const o = { target: env.VERIFY_TARGET || "http://127.0.0.1:4010", gateway: env.VERIFY_GATEWAY || "", skipReset: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--skip-reset") { o.skipReset = true; continue; }
    const eq = a.indexOf("=");
    const key = eq < 0 ? a : a.slice(0, eq);
    if (key !== "--target" && key !== "--gateway") throw new Error("不支持的参数：" + a);
    const value = eq < 0 ? argv[++i] : a.slice(eq + 1);
    if (!value) throw new Error(key + " 缺少地址");
    o[key.slice(2)] = value;
  }
  for (const k of ["target", "gateway"]) {
    if (o[k]) {
      const u = new URL(o[k]);
      if (!["http:", "https:"].includes(u.protocol)) throw new Error(k + " 必须是 HTTP 或 HTTPS 地址");
      o[k] = o[k].replace(/\/+$/, "");
    }
  }
  if (!o.target) throw new Error("目标地址为空");
  return o;
}

let opt;
try { opt = options(process.argv.slice(2), process.env); }
catch (e) { console.error("参数错误：" + e.message); process.exit(1); }

const { target: TARGET, gateway: GATEWAY, skipReset: SKIP_RESET } = opt;
const PASSWORD = process.env.VERIFY_PASSWORD || process.env.MOCK_PASSWORD || "Mock@2026demo";
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const secrets = new Set([PASSWORD, process.env.VERIFY_GATEWAY_APP_SECRET].filter(Boolean));
const active = [];
let passed = 0, failed = 0;
let epoch = 1;

class CheckError extends Error {}
function expect(c, reason) { if (!c) throw new CheckError(reason); }
function show(v) {
  let s = typeof v === "string" ? v : JSON.stringify(v);
  s = String(s);
  for (const secret of secrets) s = s.split(secret).join("***");
  s = s.replace(/("?(?:task_cred|password|password_hash)"?\s*[:=]\s*")[^"]*(")/gi, "$1***$2");
  return s.length > 240 ? s.slice(0, 240) + "…" : s;
}
const obj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const enc = encodeURIComponent;
const qs = values => "?" + new URLSearchParams(Object.entries(values).map(([k, v]) => [k, String(v)])).toString();

async function call(method, path, who = null, options = {}) {
  const base = options.base || TARGET;
  const requestId = crypto.randomUUID();
  const headers = { Accept: "application/json", "X-Request-Id": requestId };
  if (who) headers.Cookie = who.cookie;
  if (WRITES.has(method)) headers["X-Reset-Epoch"] = String(options.epoch ?? (who?.epoch ?? epoch));
  if (options.omitEpoch) delete headers["X-Reset-Epoch"];
  if (options.headers) Object.assign(headers, options.headers);
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let res, text;
  try {
    res = await fetch(base + path, {
      method, headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      redirect: "manual", signal: AbortSignal.timeout(10000),
    });
    text = await res.text();
  } catch (e) {
    throw new CheckError("无法连接 " + base + path + "（" + (e?.cause?.code || e?.name || "请求失败") + "）");
  }
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, setCookies: res.headers.getSetCookie(), requestId, label: method + " " + path };
}

function envelopeCheck(r) {
  expect(obj(r.json), r.label + " 响应不是 JSON 对象，HTTP " + r.status + "：" + show(r.text));
  for (const k of ["code", "message", "data", "errors", "request_id", "server_time"])
    expect(k in r.json, r.label + " 缺少响应字段 " + k);
  expect(typeof r.json.message === "string", r.label + " message 不是字符串");
  expect(Array.isArray(r.json.errors), r.label + " errors 不是数组");
  expect(r.json.request_id === r.requestId, r.label + " request_id 未回显 X-Request-Id");
  expect(datetime(r.json.server_time), r.label + " server_time 格式错误");
  for (const e of r.json.errors)
    expect(obj(e) && "code" in e && "field" in e && "msg" in e, r.label + " errors 元素格式错误");
}
function datetime(v) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?\+08:00$/.test(v);
}
function ok(r) {
  expect(r.status === 200, r.label + " 期望 HTTP 200，实际 " + r.status + "：" + show(r.text));
  envelopeCheck(r);
  expect(r.json.code === "OK" && r.json.errors.length === 0, r.label + " 返回失败：" + show(r.json.code));
  return r.json.data;
}
function error(r, status, code) {
  expect(r.status === status, r.label + " 期望 HTTP " + status + "，实际 " + r.status + "：" + show(r.text));
  envelopeCheck(r);
  if (code) expect(r.json.code === code, r.label + " 期望 " + code + "，实际 " + show(r.json.code));
}
function fields(v, schema, label) {
  expect(obj(v), label + " 应为对象：" + show(v));
  for (const [key, spec] of Object.entries(schema)) {
    expect(key in v, label + " 缺少字段 " + key);
    const val = v[key];
    const types = spec.split("|");
    const valid = types.some(t => {
      if (t === "null") return val === null;
      if (t === "int") return Number.isInteger(val);
      if (t === "array") return Array.isArray(val);
      if (t === "object") return obj(val);
      if (t === "datetime") return datetime(val);
      return typeof val === t;
    });
    expect(valid, label + "." + key + " 期望 " + spec + "，实际 " + show(val));
  }
  return v;
}
function noSecrets(v, label) {
  if (Array.isArray(v)) { for (const x of v) noSecrets(x, label); return; }
  if (obj(v)) {
    for (const [k, x] of Object.entries(v)) {
      expect(!/^(password|password_hash|passwordHash|app_secret|secret_hash)$/i.test(k), label + " 返回了敏感字段 " + k);
      noSecrets(x, label);
    }
  } else if (typeof v === "string") {
    expect(!v.includes(PASSWORD), label + " 返回了账号口令");
  }
}
function page(r, schema, label = r.label) {
  const d = ok(r);
  fields(d, { items: "array", total: "int", page: "int", page_size: "int" }, label);
  expect(d.total >= 0 && d.page >= 1 && [20, 50, 100].includes(d.page_size), label + " 分页数值非法");
  expect(d.items.length <= d.page_size && d.items.length <= d.total, label + " 分页条数异常");
  for (const item of d.items) fields(item, schema, label + " items");
  noSecrets(d, label);
  return d;
}
function cookieOf(r, name) {
  const raw = r.setCookies.find(c => c.trim().startsWith(name + "="));
  if (!raw) return null;
  const pair = raw.split(";")[0].trim();
  if (!pair.slice(name.length + 1)) return null;
  secrets.add(pair.slice(name.length + 1));
  return { pair, raw };
}
function requireCookie(r, name) {
  const c = cookieOf(r, name);
  expect(c, r.label + " 未下发 " + name);
  const attrs = c.raw.split(";").slice(1).map(x => x.trim().toLowerCase());
  expect(attrs.includes("httponly") && attrs.includes("samesite=lax"), name + " 缺少 HttpOnly 或 SameSite=Lax");
  return c;
}
async function signIn(username) {
  const r = await call("POST", "/api/v1/auth/login", null, { body: { username, password: PASSWORD } });
  const d = ok(r);
  const c = requireCookie(r, "OPS_SID");
  const s = { cookie: c.pair, epoch: 1, username, closed: false };
  active.push(s);
  fields(d, { user_id: "string", roles: "array", expire_at: "string" }, "登录");
  expect(d.user_id === username, "登录返回账号与请求不一致");
  const me = ok(await call("GET", "/api/v1/auth/me", s));
  fields(me, {
    user_id: "string", person_id: "string", name: "string", roles: "array", can_handle_entry: "boolean",
    menus: "array", perms: "array", env: "string", reset_epoch: "int",
  }, "当前用户");
  expect(me.user_id === username, "当前用户与登录账号不一致");
  s.epoch = me.reset_epoch;
  s.me = me;
  epoch = me.reset_epoch;
  return s;
}
async function signOut(s) {
  const d = ok(await call("POST", "/api/v1/auth/logout", s, { body: {} }));
  s.closed = true;
  expect(d && d.ok === true, "退出登录应返回 data.ok=true");
}
async function test(id, name, fn) {
  try {
    await fn();
    passed++;
    console.log("[通过] " + id + " " + name);
  } catch (e) {
    failed++;
    console.log("[失败] " + id + " " + name + " —— " + show(e?.message || String(e)));
  }
}
function skip(id, name, reason) { console.log("[跳过] " + id + " " + name + "（" + reason + "）"); }

let admin, guest;
const who = {};
function need(s, label = "会话") { expect(s, label + "不可用，前置登录未通过"); return s; }
const A = () => need(admin, "admin01 会话");
const G = () => need(guest, "guest01 会话");
async function get(path, s = A()) { return call("GET", "/api/v1" + path, s); }

const BIZ_FIELDS = {
  biz_id: "string", biz_name: "string", org_id: "string|null", project_id: "string", supplier_id: "string|null",
  owner_user_id: "string", ops_owner_user_id: "string|null", lifecycle: "string", biz_level: "string",
  svc_level: "string|null", row_version: "int", updated_at: "datetime",
};
const CI_FIELDS = {
  ci_id: "string", ci_type: "string", ci_name: "string", ip: "string|null", biz_id: "string|null",
  biz_name: "string|null", device_model: "string|null", run_status: "string|null", primary_maintainer: "string|null",
};
const USER_FIELDS = {
  user_id: "string", person_id: "string", username: "string", email: "string|null", dept_id: "string|null",
  status: "string", auth_epoch: "int", reassigned_epoch: "int|null", can_handle_entry: "boolean",
  last_login_at: "datetime|null", row_version: "int", updated_at: "datetime", roles: "array",
};
const AUDIT_FIELDS = {
  audit_id: "string", operator_id: "string|null", operator_role: "string|null", object_type: "string|null",
  object_id: "string|null", action: "string", occurred_at: "datetime", result: "string",
  client_ip: "string|null", request_id: "string|null", reset_epoch: "int", detail: "object|null", created_at: "datetime",
};

async function protectedList(path, schema, allowed, denied) {
  error(await call("GET", "/api/v1" + path), 401, "UNAUTHENTICATED");
  const d = page(await get(path + qs({ page: 1, page_size: 20 })), schema);
  expect(d.page === 1 && d.page_size === 20, path + " 分页回显错误");
  for (const u of allowed) page(await get(path, need(who[u], u)), schema);
  for (const u of denied) error(await get(path, u === "guest01" ? G() : need(who[u], u)), 403, "FORBIDDEN");
  for (const bad of ["page=abc", "page=0", "page_size=30"]) error(await get(path + "?" + bad), 422, "VALIDATION_FAILED");
  return d;
}

console.log("P1 完整契约验收  目标：" + TARGET);

await test("P1F-00", "基础契约验收 P1-01～P1-08", async () => {
  const script = fileURLToPath(new URL("./verify-p1.mjs", import.meta.url));
  const r = spawnSync(process.execPath, [script, "--target=" + TARGET], { encoding: "utf8", env: process.env, timeout: 120000 });
  if (r.stdout) process.stdout.write(r.stdout.split("\n").filter(Boolean).map(l => "  " + l).join("\n") + "\n");
  expect(!r.error && r.status === 0, "基础契约验收未通过" + (r.error ? "：" + r.error.message : ""));
});

try {
  await test("P1F-01", "健康检查、登录与 API-M01-002 登出即时失效", async () => {
    const h = ok(await call("GET", "/api/v1/health"));
    expect(h?.status === "UP", "健康状态不是 UP");
    error(await call("GET", "/api/v1/auth/me"), 401, "UNAUTHENTICATED");
    error(await call("POST", "/api/v1/auth/login", null, { body: { username: "admin01", password: PASSWORD + "-invalid" } }), 401, "LOGIN_FAILED");
    admin = await signIn("admin01");
    guest = await signIn("guest01");
    for (const u of ["ops01", "desk01", "sec01"]) who[u] = await signIn(u);

    const temp = await signIn("admin01");
    if (temp.me.env === "demo") {
      error(await call("POST", "/api/v1/auth/logout", temp, { omitEpoch: true, body: {} }), 400, "BAD_REQUEST");
      ok(await call("GET", "/api/v1/auth/me", temp));
      error(await call("POST", "/api/v1/auth/logout", temp, { epoch: temp.epoch + 1, body: {} }), 409);
      ok(await call("GET", "/api/v1/auth/me", temp));
    }
    await signOut(temp);
    error(await call("GET", "/api/v1/auth/me", temp), 401, "UNAUTHENTICATED");
    error(await call("GET", "/api/v1/cmdb/cis", temp), 401, "UNAUTHENTICATED");
    ok(await get("/auth/me"));
  });

  await test("P1F-02", "API-M01-011 用户与角色查询及权限拦截", async () => {
    const d = await protectedList("/users", USER_FIELDS, [], ["guest01", "ops01"]);
    const filtered = page(await get("/users" + qs({ role_code: "R1", status: "ACTIVE", page_size: 100 })), USER_FIELDS);
    expect(filtered.items.length > 0, "未查询到 R1 用户");
    for (const u of filtered.items) {
      expect(u.status === "ACTIVE", "用户状态筛选结果错误");
      expect(u.roles.some(r => r === "R1" || (obj(r) && (r.role_code === "R1" || r.role === "R1" || r.code === "R1"))), "用户角色筛选结果未包含 R1");
    }
    const none = page(await get("/users" + qs({ keyword: "no-such-user-" + crypto.randomUUID() })), USER_FIELDS);
    expect(none.total === 0, "不存在的用户关键字应返回 0 条");
    expect(d.total >= filtered.total, "用户筛选总数大于全部用户数");
  });

  await test("P1F-03", "API-M01-030 角色字典", async () => {
    error(await call("GET", "/api/v1/dicts?kind=ROLE"), 401, "UNAUTHENTICATED");
    const roles = ok(await get("/dicts?kind=ROLE"));
    expect(Array.isArray(roles), "角色字典应为数组");
    for (const r of roles) fields(r, { code: "string", label: "string" }, "角色字典");
    for (const code of ["R1", "R4", "R5", "R6", "R8"]) expect(roles.some(r => r.code === code), "角色字典缺少 " + code);
    error(await get("/dicts"), 422, "VALIDATION_FAILED");
    error(await get("/dicts?kind=NOT_A_KIND"), 422, "VALIDATION_FAILED");
    error(await get("/dicts?kind=ROLE", G()), 403, "FORBIDDEN");
  });

  await test("P1F-04", "API-M01-026～027 权限空间与成员", async () => {
    error(await call("GET", "/api/v1/spaces"), 401, "UNAUTHENTICATED");
    let adminSpaces;
    for (const s of [A(), need(who.ops01), need(who.sec01)]) {
      const list = ok(await get("/spaces", s));
      expect(Array.isArray(list), "权限空间应为数组");
      for (const x of list) fields(x, { space_id: "string", space_name: "string", is_member: "boolean" }, "权限空间");
      if (s === admin) adminSpaces = list;
    }
    error(await get("/spaces", G()), 403, "FORBIDDEN");
    error(await get("/spaces", need(who.desk01)), 403, "FORBIDDEN");
    if (adminSpaces.length) {
      const path = "/spaces/" + enc(adminSpaces[0].space_id) + "/members";
      const members = ok(await get(path));
      expect(Array.isArray(members), "权限空间成员应为数组");
      for (const m of members) fields(m, { user_id: "string", name: "string" }, "权限空间成员");
      noSecrets(members, "权限空间成员");
      expect(members.some(m => m.user_id === "admin01") === adminSpaces[0].is_member, "权限空间成员与 is_member 不一致");
      error(await get(path, G()), 403, "FORBIDDEN");
    }
    error(await get("/spaces/SPACE-NOT-EXIST-000/members"), 404, "NOT_FOUND");
  });

  let bizOriginal;
  await test("P1F-05", "API-M02-001 业务系统下拉与筛选", async () => {
    const d = await protectedList("/cmdb/biz", BIZ_FIELDS, ["ops01", "desk01", "sec01"], ["guest01"]);
    expect(d.items.length > 0, "业务系统列表为空");
    bizOriginal = [...d.items].sort((a, b) => a.biz_id.localeCompare(b.biz_id))[0];
    const pick = bizOriginal;
    const found = page(await get("/cmdb/biz" + qs({ keyword: "  " + pick.biz_name + "  ", biz_level: pick.biz_level, page_size: 100 })), BIZ_FIELDS);
    expect(found.items.some(x => x.biz_id === pick.biz_id), "业务系统关键字筛选未返回目标业务");
    for (const x of found.items) {
      expect(x.biz_level === pick.biz_level, "业务重要等级筛选结果错误");
      expect(x.biz_name.toLowerCase().includes(pick.biz_name.toLowerCase()), "业务名称筛选结果错误");
    }
    const none = page(await get("/cmdb/biz?keyword=no-such-biz-000"), BIZ_FIELDS);
    expect(none.total === 0, "不存在的业务关键字应返回 0 条");
  });

  await test("P1F-06", "API-M02-004～006 CMDB 资产列表、详情与关系图", async () => {
    const d = page(await get("/cmdb/cis?page=1&page_size=100"), CI_FIELDS);
    expect(d.items.length > 0, "CMDB 资产列表为空");
    const pick = d.items.find(x => x.biz_id) || d.items[0];
    const detail = ok(await get("/cmdb/cis/" + enc(pick.ci_id)));
    fields(detail, { ci: "object", detail: "object", cards: "array", ports: "array", maintainers: "array" }, "资产详情");
    fields(detail.ci, CI_FIELDS, "资产详情 ci");
    expect(detail.ci.ci_id === pick.ci_id && detail.ci.ci_name === pick.ci_name, "资产详情与列表不一致");
    const relations = ok(await get("/cmdb/cis/" + enc(pick.ci_id) + "/relations?depth=1"));
    fields(relations, { nodes: "array", edges: "array" }, "资产关系图");
    if (pick.biz_id) {
      const biz = page(await get("/cmdb/biz" + qs({ keyword: pick.biz_name || "", page_size: 100 })), BIZ_FIELDS);
      expect(biz.items.some(x => x.biz_id === pick.biz_id), "资产所属业务不在业务系统列表中");
      const filtered = page(await get("/cmdb/cis" + qs({ biz_id: pick.biz_id, page_size: 100 })), CI_FIELDS);
      expect(filtered.items.some(x => x.ci_id === pick.ci_id) || d.total > 100, "按业务筛选未返回目标资产");
      expect(filtered.items.every(x => x.biz_id === pick.biz_id), "资产业务筛选结果错误");
    }
    error(await get("/cmdb/cis/CI-NOT-EXIST-000"), 404, "NOT_FOUND");
    error(await get("/cmdb/cis/" + enc(pick.ci_id), G()), 403, "FORBIDDEN");
  });

  await test("P1F-07", "API-M02-003 CMDB 业务属性修改、并发校验与还原", async () => {
    const pick = need(bizOriginal, "业务系统");
    const path = "/api/v1/cmdb/biz/" + enc(pick.biz_id);
    const read = async () => {
      const list = page(await get("/cmdb/biz" + qs({ keyword: pick.biz_name, page_size: 100 })), BIZ_FIELDS);
      const found = list.items.find(x => x.biz_id === pick.biz_id);
      expect(found, "无法读取业务系统 " + pick.biz_id);
      return found;
    };
    const before = await read();
    const changed = before.biz_level === "L3" ? "L2" : "L3";
    error(await call("PATCH", path, null, { epoch: A().epoch, body: { row_version: before.row_version, biz_level: changed } }), 401, "UNAUTHENTICATED");
    for (const s of [G(), need(who.ops01)])
      error(await call("PATCH", path, s, { body: { row_version: before.row_version, biz_level: changed } }), 403, "FORBIDDEN");
    error(await call("PATCH", path, A(), { body: { row_version: before.row_version, biz_level: "INVALID" } }), 422, "VALIDATION_FAILED");
    error(await call("PATCH", path, A(), { body: { row_version: before.row_version, biz_name: "不允许修改" } }), 422, "VALIDATION_FAILED");
    let attempted = false;
    try {
      attempted = true;
      const updated = fields(ok(await call("PATCH", path, A(), { body: { row_version: before.row_version, biz_level: changed } })), BIZ_FIELDS, "修改业务属性");
      expect(updated.biz_id === before.biz_id && updated.biz_level === changed, "修改业务属性返回值错误");
      expect(updated.row_version !== before.row_version, "修改后 row_version 未变化");
      const saved = await read();
      expect(saved.biz_level === changed && saved.row_version === updated.row_version, "修改业务属性未保存");
      error(await call("PATCH", path, A(), { body: { row_version: before.row_version, biz_level: before.biz_level } }), 409, "VERSION_CONFLICT");
      expect((await read()).biz_level === changed, "版本冲突请求改变了业务数据");
    } finally {
      if (attempted) {
        const current = await read();
        if (current.biz_level !== before.biz_level) {
          expect(current.biz_level === changed, "业务属性被其他操作修改，未覆盖当前值");
          ok(await call("PATCH", path, A(), { body: { row_version: current.row_version, biz_level: before.biz_level } }));
        }
        const restored = await read();
        for (const k of ["biz_level", "lifecycle", "owner_user_id", "ops_owner_user_id"])
          expect(restored[k] === before[k], "业务属性还原失败：" + k);
      }
    }
  });

  await test("P1F-08", "API-M01-019～023 用户组新建、查询、修改与删除", async () => {
    const name = "验收组-" + crypto.randomUUID().slice(0, 8);
    let id = null;
    const list = async () => page(await get("/groups" + qs({ keyword: name, page_size: 100 })), { group_id: "string", group_name: "string", member_count: "int", row_version: "int" });
    error(await call("POST", "/api/v1/groups", G(), { body: { group_name: name } }), 403, "FORBIDDEN");
    error(await call("POST", "/api/v1/groups", A(), { body: {} }), 422, "VALIDATION_FAILED");
    try {
      const created = fields(ok(await call("POST", "/api/v1/groups", A(), { body: { group_name: name } })), { group_id: "string", row_version: "int" }, "新建用户组");
      id = created.group_id;
      const path = "/api/v1/groups/" + enc(id);
      const getGroup = async () => fields(ok(await call("GET", path, A())), { group_id: "string", group_name: "string", members: "array", row_version: "int" }, "用户组详情");
      expect((await getGroup()).group_name === name, "新建用户组详情不一致");
      expect((await list()).items.some(g => g.group_id === id), "用户组列表未包含新建记录");
      const renamed = name + "-改";
      const upd = fields(ok(await call("PUT", path, A(), { body: { row_version: created.row_version, group_name: renamed } })), { id: "string", status: "string", row_version: "int" }, "修改用户组");
      const after = await getGroup();
      expect(after.group_name === renamed && after.row_version === upd.row_version, "用户组修改未保存");
      error(await call("DELETE", path + qs({ row_version: created.row_version }), A()), 409, "VERSION_CONFLICT");
      error(await call("DELETE", path + qs({ row_version: after.row_version }), G()), 403, "FORBIDDEN");
      const deleted = ok(await call("DELETE", path + qs({ row_version: after.row_version }), A()));
      expect(deleted?.deleted === true, "删除用户组应返回 deleted=true");
      error(await call("GET", path, A()), 404, "NOT_FOUND");
    } finally {
      // 清理本次唯一名称对应的记录，包括创建响应读取失败但服务端已保存的记录。
      const remaining = id ? await call("GET", "/api/v1/groups/" + enc(id), A()) : null;
      if (!id || remaining.status !== 404) {
        const candidates = await list();
        for (const g of candidates.items) {
          if ((id && g.group_id === id) || (!id && g.group_name === name)) {
            ok(await call("DELETE", "/api/v1/groups/" + enc(g.group_id) + qs({ row_version: g.row_version }), A()));
          }
        }
      }
      expect((await list()).items.every(g => g.group_id !== id && g.group_name !== name), "测试用户组清理失败");
    }
  });

  await test("P1F-09", "API-M01-033 审计日志查询与权限拦截", async () => {
    const d = await protectedList("/audits", AUDIT_FIELDS, ["sec01"], ["guest01", "ops01", "desk01"]);
    expect(d.items.length > 0, "写操作与拒绝调用后审计日志为空");
    expect(d.items.every(a => a.reset_epoch === A().epoch), "默认审计查询包含其他轮次记录");
    const pick = d.items.find(a => a.operator_id && a.object_type && a.object_id) || d.items[0];
    const filter = {};
    for (const k of ["operator_id", "object_type", "object_id", "result"]) if (pick[k] !== null && pick[k] !== "") filter[k] = pick[k];
    const filtered = page(await get("/audits" + qs(filter)), AUDIT_FIELDS);
    expect(filtered.items.length > 0, "审计筛选未返回记录");
    for (const a of filtered.items)
      for (const [k, v] of Object.entries(filter)) expect(a[k] === v, "审计筛选字段 " + k + " 不一致");
    const none = page(await get("/audits" + qs({ object_id: "NO-SUCH-OBJECT-" + crypto.randomUUID() })), AUDIT_FIELDS);
    expect(none.total === 0, "不存在的审计对象应返回 0 条");
    page(await get("/audits?reset_epoch=ALL"), AUDIT_FIELDS);
  });

  if (GATEWAY) {
    await test("P1F-10", "API-M10-011 网关凭证校验与转发", async () => {
      const code = process.env.VERIFY_GATEWAY_APP_CODE;
      const secret = process.env.VERIFY_GATEWAY_APP_SECRET;
      expect(Boolean(code) === Boolean(secret), "VERIFY_GATEWAY_APP_CODE 与 VERIFY_GATEWAY_APP_SECRET 须同时提供");
      const gw = (path, headers = {}, method = "GET") => call(method, path, null, { base: GATEWAY, headers });
      const anonym = await gw("/gw/hosts");
      expect(anonym.status === 401, anonym.label + " 无凭证期望 401，实际 " + anonym.status);
      const invalid = await gw("/gw/hosts", { "X-App-Code": "invalid-verifier", "X-App-Secret": crypto.randomUUID() });
      expect(invalid.status === 401, invalid.label + " 无效凭证期望 401，实际 " + invalid.status);

      const creds = {
        "X-App-Code": code || "mock-verifier",
        "X-App-Secret": secret || "mock-gateway-secret",
      };
      secrets.add(creds["X-App-Secret"]);
      const ambiguous = await gw("/gw/hosts", { ...creds, "X-User-Token": "invalid-verifier-token" });
      expect(ambiguous.status === 400, ambiguous.label + " 混合凭证期望 400，实际 " + ambiguous.status);
      expect(ambiguous.json?.code === "CRED_AMBIGUOUS" || ambiguous.json?.body?.code === "CRED_AMBIGUOUS", "混合凭证应返回 CRED_AMBIGUOUS");

      const unwrap = r => {
        expect(r.status === 200, r.label + " 期望 HTTP 200，实际 " + r.status + "：" + show(r.text));
        let v = r.json;
        expect(obj(v), r.label + " 响应不是 JSON 对象");
        if ("status" in v && "body" in v && obj(v.body)) {
          expect(v.status === 200, r.label + " 上游状态不是 200");
          v = v.body;
        }
        if ("code" in v && "data" in v) {
          expect(v.code === "OK", r.label + " 返回失败：" + show(v.code));
          v = v.data;
        }
        expect(obj(v), r.label + " 转发内容不是对象");
        return v;
      };
      const cis = page(await get("/cmdb/cis?ci_type=HOST&page_size=100"), CI_FIELDS);
      expect(cis.items.length > 0, "没有可用于网关转发验收的主机");
      const host = cis.items[0];
      const query = { ci_id: host.ci_id };
      if (host.biz_id) query.biz_id = host.biz_id;
      const data = unwrap(await gw("/gw/hosts" + qs(query), creds));
      expect(Array.isArray(data.items), "网关主机查询 items 应为数组");
      for (const x of data.items) fields(x, { ci_id: "string", hostname: "string", device_model: "string|null", biz_id: "string|null", run_status: "string|null" }, "网关主机");
      const found = data.items.find(x => x.ci_id === host.ci_id);
      expect(found && found.hostname === host.ci_name && found.biz_id === host.biz_id, "网关转发结果与目标服务资产不一致");
      expect(data.items.length === 1, "网关按 ci_id 查询应只返回一台主机");
      const wrong = await gw("/gw/hosts", creds, "POST");
      expect(wrong.status === 405, "网关不支持的方法期望 405，实际 " + wrong.status);
    });
  } else skip("P1F-10", "网关凭证校验与转发", "未指定网关");

  let consoleSession = null;
  await test("P1F-11", "API-M11-001 演示控制台登录与当前演示状态", async () => {
    const me = ok(await get("/auth/me"));
    expect(me.env === "demo", "当前环境不是 demo，无法验收演示控制台");
    expect(Number.isInteger(me.reset_epoch), "当前演示轮次不是整数");
    error(await call("POST", "/api/v1/demo/login", null, { body: { username: "admin01", password: PASSWORD + "-invalid" } }), 401, "LOGIN_FAILED");
    const denied = await call("POST", "/api/v1/demo/login", G(), { body: { username: "guest01", password: PASSWORD } });
    expect([401, 403].includes(denied.status), "访客登录演示控制台应被拒绝，实际 " + denied.status);
    expect(!cookieOf(denied, "OPS_CONSOLE_SID"), "访客获得了演示控制台会话");
    const r = await call("POST", "/api/v1/demo/login", A(), { body: { username: "admin01", password: PASSWORD } });
    const d = ok(r);
    expect(d?.ok === true, "演示控制台登录应返回 ok=true");
    const c = requireCookie(r, "OPS_CONSOLE_SID");
    const scope = c.raw.split(";").slice(1).map(x => x.trim()).find(x => x.toLowerCase().startsWith("path="));
    expect(scope === "Path=/api/v1/demo" || scope?.toLowerCase() === "path=/api/v1/demo", "演示控制台 Cookie 作用域应为 /api/v1/demo");
    consoleSession = { cookie: c.pair, epoch: me.reset_epoch };
    error(await call("GET", "/api/v1/cmdb/cis", consoleSession), 401, "UNAUTHENTICATED");
  });

  await test("P1F-12", "API-M11-004～005 复位接口权限与不存在任务", async () => {
    const before = ok(await get("/auth/me")).reset_epoch;
    for (const s of [null, G(), A()]) {
      // 使用当前轮次，确保拒绝来自身份或权限校验。
      const r = await call("POST", "/api/v1/demo/reset", s, { epoch: before, body: {} });
      if (s) error(r, 403);
      else expect([401, 403].includes(r.status), "匿名复位应被拒绝，实际 " + r.status);
    }
    const c = need(consoleSession, "演示控制台会话");
    const missing = await call("GET", "/api/v1/demo/reset/RESET-NOT-EXIST-000", c, { headers: { "X-Reset-Cred": crypto.randomUUID() } });
    expect([403, 404].includes(missing.status), "不存在的复位任务应返回 403 或 404，实际 " + missing.status);
    envelopeCheck(missing);
    expect(ok(await get("/auth/me")).reset_epoch === before, "被拒绝的复位请求改变了演示轮次");
  });

  if (SKIP_RESET) skip("P1F-13", "演示复位与会话失效", "--skip-reset");
  else if (failed > 0) {
    await test("P1F-13", "演示复位与会话失效", async () => { throw new CheckError("前置检查失败，未执行演示复位以保留现场"); });
  } else {
    await test("P1F-13", "API-M11-004～005 演示复位与会话失效", async () => {
      const c = need(consoleSession, "演示控制台会话");
      const before = ok(await get("/auth/me")).reset_epoch;
      const started = ok(await call("POST", "/api/v1/demo/reset", c, { epoch: before, body: {} }));
      if (started?.task_cred) secrets.add(String(started.task_cred));
      fields(started, { reset_job_id: "string", task_cred: "string" }, "复位");
      expect(started.reset_job_id.length > 0 && started.task_cred.length > 0, "复位任务编号或凭据为空");
      const path = "/api/v1/demo/reset/" + enc(started.reset_job_id);
      const deadline = Date.now() + 40000;
      let progress;
      while (Date.now() < deadline) {
        progress = ok(await call("GET", path, c, { headers: { "X-Reset-Cred": started.task_cred } }));
        fields(progress, { step: "int", status: "string", diff: "array" }, "复位进度");
        expect(progress.step >= 0 && progress.step <= 7, "复位步骤超出范围");
        if (progress.status === "SUCCESS" || progress.status === "FAILED") break;
        expect(progress.status === "RUNNING" || progress.status === "WAITING", "未知复位状态：" + show(progress.status));
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      const rejected = await call("GET", path, c, { headers: { "X-Reset-Cred": "invalid-" + crypto.randomUUID() } });
      expect([401, 403].includes(rejected.status), "错误复位凭据应被拒绝，实际 " + rejected.status);
      error(await call("GET", "/api/v1/auth/me", A()), 401, "UNAUTHENTICATED");
      for (const s of active) s.closed = true;
      admin = await signIn("admin01");
      expect(progress?.status === "SUCCESS" && progress.step === 7, "复位未完成：" + show(progress));
      expect(progress.diff.length === 0, "复位基线校验存在差异：" + show(progress.diff));
      expect(admin.epoch === before + 1, "复位后轮次期望 " + (before + 1) + "，实际 " + admin.epoch);
      error(await call("POST", "/api/v1/auth/logout", admin, { epoch: before, body: {} }), 409);
      ok(await get("/auth/me"));
      page(await get("/cmdb/cis"), CI_FIELDS);
    });
  }
} finally {
  for (const s of active) {
    if (s.closed) continue;
    try {
      const me = await call("GET", "/api/v1/auth/me", s);
      if (me.status === 401) { s.closed = true; continue; }
      await signOut(s);
    } catch (e) {
      failed++;
      console.log("[失败] 清理会话 " + s.username + " —— " + show(e?.message || String(e)));
    }
  }
}

console.log("结果：" + passed + "/" + (passed + failed) + " 通过" + (failed ? "，" + failed + " 条失败" : ""));
process.exitCode = failed ? 1 : 0;
