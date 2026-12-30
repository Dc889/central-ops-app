#!/usr/bin/env node
// P1 底座契约验收：健康检查、登录与会话、登出即时失效（C06）、访客越权拦截（C04）、CMDB 台账列表与详情（API-M02-004、API-M02-005）。
// 接口路径、字段与错误码依据 docs/architecture/03_前后端接口协议与后端函数清单.md 第 1 章、API-M01-001～003、API-M02-004～005。
// 目标地址：--target=<地址> 优先，其次环境变量 VERIFY_TARGET，默认 http://127.0.0.1:4010（Mock）。
// 演示账号口令：环境变量 VERIFY_PASSWORD，其次 MOCK_PASSWORD，默认与 Mock 一致。
// 全部通过退出码 0，任一失败退出码 1。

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
function expect(cond, reason) {
  if (!cond) throw new CheckError(reason);
}
function show(v) {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s && s.length > 200 ? s.slice(0, 200) + "…" : String(s);
}

async function call(method, path, { cookie, body } = {}) {
  const headers = { Accept: "application/json", "X-Request-Id": crypto.randomUUID() };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(TARGET + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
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
  for (const k of ["code", "message", "data", "errors", "request_id", "server_time"]) {
    expect(k in r.json, "响应体缺少统一信封字段 " + k + "：" + show(r.json));
  }
  expect(Array.isArray(r.json.errors), "响应体 errors 不是数组：" + show(r.json.errors));
}

function expectOk(r, label) {
  expect(r.status === 200, label + " 期望 HTTP 200，实际 " + r.status + "：" + show(r.text));
  expectEnvelope(r);
  expect(r.json.code === "OK", label + " 期望 code=OK，实际 " + show(r.json.code));
}

function expectError(r, status, code, label) {
  expect(r.status === status, label + " 期望 HTTP " + status + "，实际 " + r.status + "：" + show(r.text));
  expectEnvelope(r);
  expect(r.json.code === code, label + " 期望 code=" + code + "，实际 " + show(r.json.code));
}

function sessionCookie(r) {
  for (const c of r.setCookies) {
    const m = /^\s*OPS_SID=([^;]*)/.exec(c);
    if (m && m[1]) return "OPS_SID=" + m[1];
  }
  return null;
}

async function login(username, password) {
  const r = await call("POST", "/api/v1/auth/login", { body: { username, password } });
  return r;
}

async function loginOk(username) {
  const r = await login(username, PASSWORD);
  expectOk(r, username + " 登录");
  const cookie = sessionCookie(r);
  expect(cookie, username + " 登录成功但未下发 OPS_SID 会话 Cookie");
  return { r, cookie };
}

function walkMenus(nodes, out = { labels: [], leaves: 0 }) {
  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (n && typeof n.label === "string") out.labels.push(n.label);
    if (n && Array.isArray(n.children) && n.children.length) walkMenus(n.children, out);
    else out.leaves++;
  }
  return out;
}

function expectPage(r, label) {
  expectOk(r, label);
  const d = r.json.data;
  expect(d && Array.isArray(d.items), label + " 返回 data.items 不是数组：" + show(d));
  expect(Number.isInteger(d.total), label + " 返回 data.total 不是整数：" + show(d.total));
  return d;
}

const cases = [
  {
    id: "P1-01",
    name: "健康检查",
    async run() {
      const r = await call("GET", "/api/v1/health");
      expectOk(r, "GET /api/v1/health");
      expect(r.json.data && r.json.data.status === "UP", "data.status 期望 UP，实际 " + show(r.json.data));
    },
  },
  {
    id: "P1-02",
    name: "未登录访问受保护接口被拒绝",
    async run() {
      for (const path of ["/api/v1/auth/me", "/api/v1/cmdb/cis"]) {
        const r = await call("GET", path);
        expectError(r, 401, "UNAUTHENTICATED", "未登录 GET " + path);
      }
    },
  },
  {
    id: "P1-03",
    name: "错误口令登录被拒绝",
    async run() {
      const r = await login("admin01", PASSWORD + "-wrong");
      expectError(r, 401, "LOGIN_FAILED", "admin01 错误口令登录");
      expect(!sessionCookie(r), "错误口令登录不应下发 OPS_SID 会话 Cookie");
    },
  },
  {
    id: "P1-04",
    name: "正常登录并读取当前用户与菜单",
    async run() {
      const { r, cookie } = await loginOk("admin01");
      expect(r.json.data && r.json.data.user_id === "admin01", "登录返回 user_id 期望 admin01，实际 " + show(r.json.data));
      expect(Array.isArray(r.json.data.roles) && r.json.data.roles.includes("R1"), "admin01 登录返回 roles 应包含 R1，实际 " + show(r.json.data.roles));
      expect(typeof r.json.data.expire_at === "string", "登录返回缺少 expire_at");
      const me = await call("GET", "/api/v1/auth/me", { cookie });
      expectOk(me, "GET /api/v1/auth/me");
      const d = me.json.data || {};
      expect(d.user_id === "admin01", "当前用户 user_id 期望 admin01，实际 " + show(d.user_id));
      expect(Array.isArray(d.menus), "当前用户 menus 不是数组");
      const top = d.menus.map((m) => m && m.label);
      expect(top.includes("资产中心"), "admin01 菜单缺少一级业务域“资产中心”，实际一级菜单：" + show(top));
      const all = walkMenus(d.menus);
      expect(all.labels.includes("CMDB 台账"), "admin01 菜单缺少“CMDB 台账”");
      expect(all.leaves <= 16, "侧边栏叶子入口 " + all.leaves + " 个，超过 16 个");
      await call("POST", "/api/v1/auth/logout", { cookie });
    },
  },
  {
    id: "P1-05",
    name: "C06 登出后会话即时失效",
    async run() {
      const { cookie } = await loginOk("admin01");
      const before = await call("GET", "/api/v1/auth/me", { cookie });
      expectOk(before, "登出前 GET /api/v1/auth/me");
      const out = await call("POST", "/api/v1/auth/logout", { cookie });
      expectOk(out, "POST /api/v1/auth/logout");
      expect(out.json.data && out.json.data.ok === true, "登出返回 data.ok 期望 true，实际 " + show(out.json.data));
      for (const path of ["/api/v1/auth/me", "/api/v1/cmdb/cis"]) {
        const after = await call("GET", path, { cookie });
        expectError(after, 401, "UNAUTHENTICATED", "登出后用旧凭证 GET " + path);
      }
    },
  },
  {
    id: "P1-06",
    name: "C04 访客角色权限拦截",
    async run() {
      const { r, cookie } = await loginOk("guest01");
      expect(Array.isArray(r.json.data.roles) && r.json.data.roles.includes("R8"), "guest01 登录返回 roles 应包含 R8，实际 " + show(r.json.data.roles));
      const me = await call("GET", "/api/v1/auth/me", { cookie });
      expectOk(me, "guest01 GET /api/v1/auth/me");
      const labels = walkMenus((me.json.data || {}).menus).labels;
      expect(!labels.includes("CMDB 台账"), "guest01 菜单不应包含“CMDB 台账”");
      const list = await call("GET", "/api/v1/cmdb/cis", { cookie });
      expectError(list, 403, "FORBIDDEN", "guest01 GET /api/v1/cmdb/cis");
      const detail = await call("GET", "/api/v1/cmdb/cis/HOST000001", { cookie });
      expectError(detail, 403, "FORBIDDEN", "guest01 GET /api/v1/cmdb/cis/HOST000001");
      await call("POST", "/api/v1/auth/logout", { cookie });
    },
  },
  {
    id: "P1-07",
    name: "API-M02-004 CMDB 台账分页、关键字搜索与离线状态筛选",
    async run() {
      const { cookie } = await loginOk("admin01");
      try {
        const p1 = expectPage(await call("GET", "/api/v1/cmdb/cis?page=1&page_size=20", { cookie }), "第 1 页");
        expect(p1.page === 1 && p1.page_size === 20, "分页回显期望 page=1、page_size=20，实际 page=" + show(p1.page) + "、page_size=" + show(p1.page_size));
        expect(p1.total > 0, "CMDB 台账总数为 0，无法验证分页、搜索与筛选");
        expect(p1.items.length === Math.min(20, p1.total), "第 1 页条数期望 " + Math.min(20, p1.total) + "，实际 " + p1.items.length);
        for (const it of p1.items) {
          for (const k of ["ci_id", "ci_type", "ci_name", "ip", "biz_id", "biz_name", "device_model", "run_status", "primary_maintainer"]) {
            expect(k in it, "列表条目缺少字段 " + k + "：" + show(it));
          }
        }
        if (p1.total > 20) {
          const p2 = expectPage(await call("GET", "/api/v1/cmdb/cis?page=2&page_size=20", { cookie }), "第 2 页");
          expect(p2.page === 2 && p2.total === p1.total, "第 2 页回显异常：page=" + show(p2.page) + "、total=" + show(p2.total));
          expect(p2.items.length === Math.min(20, p1.total - 20), "第 2 页条数期望 " + Math.min(20, p1.total - 20) + "，实际 " + p2.items.length);
          const ids1 = new Set(p1.items.map((x) => x.ci_id));
          const dup = p2.items.filter((x) => ids1.has(x.ci_id)).map((x) => x.ci_id);
          expect(dup.length === 0, "第 2 页与第 1 页存在重复条目：" + show(dup));
        }

        const all = expectPage(await call("GET", "/api/v1/cmdb/cis?page=1&page_size=100", { cookie }), "全量列表");
        const sample = all.items.find((x) => typeof x.ci_name === "string" && x.ci_name.length >= 3) || all.items[0];
        const keyword = String(sample.ci_name).slice(0, Math.min(5, String(sample.ci_name).length));
        const kw = keyword.toLowerCase();
        const found = expectPage(await call("GET", "/api/v1/cmdb/cis?page_size=100&keyword=" + encodeURIComponent(keyword), { cookie }), "关键字搜索");
        expect(found.items.length > 0, "关键字“" + keyword + "”搜索结果为空");
        const bad = found.items.filter((x) => !String(x.ci_name || "").toLowerCase().includes(kw)).map((x) => x.ci_name);
        expect(bad.length === 0, "关键字“" + keyword + "”搜索结果含不匹配条目：" + show(bad));
        expect(found.total === found.items.length || found.items.length === 100, "关键字搜索 total=" + found.total + " 与返回条数 " + found.items.length + " 不一致");
        expect(found.total <= p1.total, "关键字搜索 total=" + found.total + " 大于台账总数 " + p1.total);
        if (all.items.length === all.total) {
          const want = all.items.filter((x) => String(x.ci_name || "").toLowerCase().includes(kw)).length;
          expect(found.total === want, "关键字“" + keyword + "”搜索 total 期望 " + want + "，实际 " + found.total);
        }

        const off = expectPage(await call("GET", "/api/v1/cmdb/cis?page_size=100&run_status=OFFLINE", { cookie }), "离线状态筛选");
        const notOff = off.items.filter((x) => x.run_status !== "OFFLINE").map((x) => x.ci_id + "=" + show(x.run_status));
        expect(notOff.length === 0, "run_status=OFFLINE 筛选结果含非离线条目：" + show(notOff));
        expect(off.total === off.items.length, "离线筛选 total=" + off.total + " 与返回条数 " + off.items.length + " 不一致");
        if (all.items.length === all.total) {
          const want = all.items.filter((x) => x.run_status === "OFFLINE").length;
          expect(off.total === want, "离线筛选 total 期望 " + want + "，实际 " + off.total);
        }

        const combo = expectPage(await call("GET", "/api/v1/cmdb/cis?page_size=100&ci_type=HOST&run_status=OFFLINE", { cookie }), "类型与离线组合筛选");
        const badCombo = combo.items.filter((x) => x.ci_type !== "HOST" || x.run_status !== "OFFLINE").map((x) => x.ci_id);
        expect(badCombo.length === 0, "ci_type=HOST&run_status=OFFLINE 结果含不匹配条目：" + show(badCombo));
      } finally {
        await call("POST", "/api/v1/auth/logout", { cookie }).catch(() => {});
      }
    },
  },
  {
    id: "P1-08",
    name: "API-M02-005 CMDB 单条配置项详情与不存在 ID",
    async run() {
      const { cookie } = await loginOk("admin01");
      try {
        const list = expectPage(await call("GET", "/api/v1/cmdb/cis?page=1&page_size=20", { cookie }), "CMDB 列表");
        expect(list.items.length > 0, "CMDB 台账为空，无法选取详情查询对象");
        const pick = list.items.find((x) => x.ci_type === "HOST") || list.items[0];
        const r = await call("GET", "/api/v1/cmdb/cis/" + encodeURIComponent(pick.ci_id), { cookie });
        expectOk(r, "GET /api/v1/cmdb/cis/" + pick.ci_id);
        const d = r.json.data || {};
        for (const k of ["ci", "detail", "cards", "ports", "maintainers"]) {
          expect(k in d, "详情返回缺少字段 " + k + "：" + show(d));
        }
        expect(d.ci && d.ci.ci_id === pick.ci_id, "详情 ci.ci_id 期望 " + pick.ci_id + "，实际 " + show(d.ci && d.ci.ci_id));
        expect(d.ci.ci_name === pick.ci_name, "详情 ci.ci_name 期望 " + show(pick.ci_name) + "，实际 " + show(d.ci.ci_name));
        expect(Array.isArray(d.cards) && Array.isArray(d.ports) && Array.isArray(d.maintainers), "详情 cards、ports、maintainers 应为数组");
        const missing = await call("GET", "/api/v1/cmdb/cis/CI-NOT-EXIST-000", { cookie });
        expectError(missing, 404, "NOT_FOUND", "GET /api/v1/cmdb/cis/CI-NOT-EXIST-000");
      } finally {
        await call("POST", "/api/v1/auth/logout", { cookie }).catch(() => {});
      }
    },
  },
];

console.log("P1 契约验收  目标：" + TARGET);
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
