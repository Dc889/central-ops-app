#!/usr/bin/env node
// P1 底座契约验收：健康检查、登录与会话、登出即时失效（C04）、访客越权拦截（C04）、CMDB 台账列表与详情（API-M02-004、API-M02-005）。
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

const epochs = new Map(); // 会话 Cookie -> /auth/me 返回的 reset_epoch

async function call(method, path, { cookie, body, epoch } = {}) {
  const requestId = crypto.randomUUID();
  const headers = { Accept: "application/json", "X-Request-Id": requestId };
  if (cookie) headers.Cookie = cookie;
  if (epoch !== undefined) headers["X-Reset-Epoch"] = String(epoch);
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
  return { status: res.status, json, text, setCookies, requestId };
}

function expectEnvelope(r) {
  expect(r.json && typeof r.json === "object", "响应不是 JSON 对象：" + show(r.text));
  for (const k of ["code", "message", "data", "errors", "request_id", "server_time"]) {
    expect(k in r.json, "响应体缺少统一信封字段 " + k + "：" + show(r.json));
  }
  expect(Array.isArray(r.json.errors), "响应体 errors 不是数组：" + show(r.json.errors));
  expect(typeof r.json.message === "string", "响应体 message 不是字符串：" + show(r.json.message));
  expect(typeof r.json.request_id === "string" && r.json.request_id.length > 0, "响应体 request_id 不是非空字符串：" + show(r.json.request_id));
  expect(r.json.request_id === r.requestId, "响应体 request_id 期望回显请求头 X-Request-Id " + r.requestId + "，实际 " + show(r.json.request_id));
  expect(typeof r.json.server_time === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?\+08:00$/.test(r.json.server_time), "响应体 server_time 不是带 +08:00 的 ISO 8601 时间：" + show(r.json.server_time));
  for (const e of r.json.errors) {
    expect(e && typeof e === "object" && "code" in e && "field" in e && "msg" in e, "errors 元素应为 {code, field, msg}：" + show(e));
  }
}

function expectOk(r, label) {
  expect(r.status === 200, label + " 期望 HTTP 200，实际 " + r.status + "：" + show(r.text));
  expectEnvelope(r);
  expect(r.json.code === "OK", label + " 期望 code=OK，实际 " + show(r.json.code));
  expect(r.json.errors.length === 0, label + " 成功响应 errors 应为空数组，实际 " + show(r.json.errors));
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

function expectCookieAttributes(r, username) {
  const raw = r.setCookies.find((c) => /^\s*OPS_SID=[^;]+/.test(c)) || "";
  const attrs = raw.split(";").slice(1).map((s) => s.trim().toLowerCase());
  expect(attrs.includes("httponly"), username + " 登录下发的 OPS_SID 缺少 HttpOnly：" + show(raw));
  expect(attrs.includes("samesite=lax"), username + " 登录下发的 OPS_SID 缺少 SameSite=Lax：" + show(raw));
}

function rememberEpoch(cookie, me) {
  const e = me && me.json && me.json.data && me.json.data.reset_epoch;
  if (Number.isInteger(e)) epochs.set(cookie, e);
}

// 演示环境写请求须带当前轮次 X-Reset-Epoch；轮次取自该会话 /auth/me 的 reset_epoch。
async function logout(cookie) {
  if (!epochs.has(cookie)) {
    const me = await call("GET", "/api/v1/auth/me", { cookie });
    rememberEpoch(cookie, me);
  }
  return call("POST", "/api/v1/auth/logout", { cookie, epoch: epochs.get(cookie) });
}

async function cleanup(cookie) {
  try { await logout(cookie); } catch {}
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
  expectCookieAttributes(r, username);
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
  expect(Number.isInteger(d.total) && d.total >= 0, label + " 返回 data.total 不是非负整数：" + show(d.total));
  expect(Number.isInteger(d.page) && d.page >= 1, label + " 返回 data.page 不是不小于 1 的整数：" + show(d.page));
  expect([20, 50, 100].includes(d.page_size), label + " 返回 data.page_size 不是 20、50 或 100：" + show(d.page_size));
  expect(d.items.length === Math.min(d.page_size, Math.max(0, d.total - (d.page - 1) * d.page_size)), label + " 本页条数 " + d.items.length + " 与 total=" + d.total + "、page=" + d.page + "、page_size=" + d.page_size + " 不符");
  const ids = d.items.map((x) => x && x.ci_id);
  expect(new Set(ids).size === ids.length, label + " 同一页存在重复 ci_id：" + show(ids));
  return d;
}

async function fetchAllCis(cookie, query, label) {
  const items = [];
  let total = null;
  for (let page = 1; page <= 1000; page++) {
    const d = expectPage(await call("GET", "/api/v1/cmdb/cis?page=" + page + "&page_size=100" + query, { cookie }), label + " 第 " + page + " 页");
    expect(d.page === page, label + " 第 " + page + " 页回显 page=" + show(d.page));
    if (total === null) total = d.total;
    expect(d.total === total, label + " 翻页过程中 total 从 " + total + " 变为 " + show(d.total));
    items.push(...d.items);
    if (d.items.length === 0 || items.length >= total) break;
  }
  expect(items.length === total, label + " 逐页累计 " + items.length + " 条，与 total=" + total + " 不一致");
  const ids = items.map((x) => x && x.ci_id);
  expect(new Set(ids).size === ids.length, label + " 跨页存在重复 ci_id");
  return { items, total };
}

function expectSameIds(actual, expected, label) {
  const a = new Set(actual.map((x) => x.ci_id));
  const e = new Set(expected.map((x) => x.ci_id));
  const missing = [...e].filter((id) => !a.has(id));
  const extra = [...a].filter((id) => !e.has(id));
  expect(actual.length === expected.length && missing.length === 0 && extra.length === 0, label + " 结果与预期不一致：期望 " + expected.length + " 条，实际 " + actual.length + " 条，缺少 " + show(missing) + "，多出 " + show(extra));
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
      expect(typeof r.json.data.expire_at === "string" && /\+08:00$/.test(r.json.data.expire_at), "登录返回 expire_at 不是带 +08:00 的时间：" + show(r.json.data.expire_at));
      const me = await call("GET", "/api/v1/auth/me", { cookie });
      expectOk(me, "GET /api/v1/auth/me");
      rememberEpoch(cookie, me);
      const d = me.json.data || {};
      expect(d.user_id === "admin01", "当前用户 user_id 期望 admin01，实际 " + show(d.user_id));
      for (const k of ["person_id", "name", "env"]) expect(typeof d[k] === "string" && d[k].length > 0, "当前用户 " + k + " 不是非空字符串：" + show(d[k]));
      expect(Array.isArray(d.roles) && d.roles.includes("R1"), "当前用户 roles 应包含 R1，实际 " + show(d.roles));
      expect(typeof d.can_handle_entry === "boolean", "当前用户 can_handle_entry 不是布尔值：" + show(d.can_handle_entry));
      expect(Array.isArray(d.perms), "当前用户 perms 不是数组：" + show(d.perms));
      expect(Number.isInteger(d.reset_epoch), "当前用户 reset_epoch 不是整数：" + show(d.reset_epoch));
      expect(Array.isArray(d.menus), "当前用户 menus 不是数组");
      const top = d.menus.map((m) => m && m.label);
      expect(top.includes("资产中心"), "admin01 菜单缺少一级业务域“资产中心”，实际一级菜单：" + show(top));
      const all = walkMenus(d.menus);
      expect(all.labels.includes("CMDB 台账"), "admin01 菜单缺少“CMDB 台账”");
      expect(all.leaves <= 16, "侧边栏叶子入口 " + all.leaves + " 个，超过 16 个");
      const asset = d.menus.find((m) => m && m.label === "资产中心");
      expect(asset && Array.isArray(asset.children) && asset.children.some((c) => c && c.label === "CMDB 台账"), "“CMDB 台账”应位于一级业务域“资产中心”之下");
      for (const m of d.menus) {
        if (m && Array.isArray(m.children)) expect(m.children.length <= 3, "业务域“" + m.label + "”下有 " + m.children.length + " 个入口，超过 3 个");
      }
      await logout(cookie);
    },
  },
  {
    id: "P1-05",
    name: "C04 登出后会话即时失效",
    async run() {
      const { cookie } = await loginOk("admin01");
      const before = await call("GET", "/api/v1/auth/me", { cookie });
      expectOk(before, "登出前 GET /api/v1/auth/me");
      rememberEpoch(cookie, before);
      const other = await loginOk("admin01");
      const out = await logout(cookie);
      expectOk(out, "POST /api/v1/auth/logout");
      expect(out.json.data && out.json.data.ok === true, "登出返回 data.ok 期望 true，实际 " + show(out.json.data));
      for (const path of ["/api/v1/auth/me", "/api/v1/cmdb/cis"]) {
        const after = await call("GET", path, { cookie });
        expectError(after, 401, "UNAUTHENTICATED", "登出后用旧凭证 GET " + path);
      }
      const still = await call("GET", "/api/v1/auth/me", { cookie: other.cookie });
      expectOk(still, "登出其中一个会话后，同账号另一会话 GET /api/v1/auth/me");
      await cleanup(other.cookie);
    },
  },
  {
    id: "P1-06",
    name: "C04 访客角色权限拦截",
    async run() {
      const { r, cookie } = await loginOk("guest01");
      expect(Array.isArray(r.json.data.roles) && r.json.data.roles.length === 1 && r.json.data.roles[0] === "R8", "guest01 登录返回 roles 应仅为 [R8]，实际 " + show(r.json.data.roles));
      const me = await call("GET", "/api/v1/auth/me", { cookie });
      expectOk(me, "guest01 GET /api/v1/auth/me");
      rememberEpoch(cookie, me);
      const gd = me.json.data || {};
      expect(gd.user_id === "guest01", "guest01 当前用户 user_id 期望 guest01，实际 " + show(gd.user_id));
      expect(Array.isArray(gd.roles) && gd.roles.length === 1 && gd.roles[0] === "R8", "guest01 当前用户 roles 应仅为 [R8]，实际 " + show(gd.roles));
      expect(Array.isArray(gd.menus) && gd.menus.length > 0, "guest01 当前用户 menus 应为非空数组（仅公开菜单）：" + show(gd.menus));
      expect(Array.isArray(gd.perms) && !gd.perms.includes("cmdb:read"), "guest01 当前用户 perms 应为数组且不含 cmdb:read：" + show(gd.perms));
      const labels = walkMenus(gd.menus).labels;
      expect(!labels.includes("CMDB 台账"), "guest01 菜单不应包含“CMDB 台账”");
      const list = await call("GET", "/api/v1/cmdb/cis", { cookie });
      expectError(list, 403, "FORBIDDEN", "guest01 GET /api/v1/cmdb/cis");
      const detail = await call("GET", "/api/v1/cmdb/cis/HOST000001", { cookie });
      expectError(detail, 403, "FORBIDDEN", "guest01 GET /api/v1/cmdb/cis/HOST000001");
      await logout(cookie);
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

        const all = await fetchAllCis(cookie, "", "全量列表");
        expect(all.total === p1.total, "全量列表 total=" + all.total + " 与第 1 页 total=" + p1.total + " 不一致");
        const names = all.items.map((x) => String(x.ci_name || ""));
        let keyword = null;
        for (const n of names) {
          for (let len = 1; len <= n.length && !keyword; len++) {
            const k = n.slice(0, len);
            const hits = names.filter((x) => x.includes(k)).length;
            if (hits > 0 && hits < names.length) keyword = k;
          }
          if (keyword) break;
        }
        expect(keyword, "台账中所有配置项名称相同，无法选取能区分命中与未命中的关键字");
        const expectedHits = all.items.filter((x) => String(x.ci_name || "").includes(keyword));
        const found = await fetchAllCis(cookie, "&keyword=" + encodeURIComponent(keyword), "关键字搜索");
        expect(found.total > 0, "关键字“" + keyword + "”搜索结果为空");
        expectSameIds(found.items, expectedHits, "关键字“" + keyword + "”搜索");
        const trimmed = await fetchAllCis(cookie, "&keyword=" + encodeURIComponent("  " + keyword + "  "), "关键字去首尾空格搜索");
        expectSameIds(trimmed.items, expectedHits, "关键字“  " + keyword + "  ”去首尾空格搜索");
        const none = await fetchAllCis(cookie, "&keyword=" + encodeURIComponent("no-such-ci-name-000"), "零命中关键字搜索");
        expect(none.total === 0, "不存在的关键字搜索 total 期望 0，实际 " + none.total);

        const expectedOff = all.items.filter((x) => x.run_status === "OFFLINE");
        expect(expectedOff.length > 0, "演示基线中没有 run_status=OFFLINE 的配置项，无法验证离线筛选");
        const off = await fetchAllCis(cookie, "&run_status=OFFLINE", "离线状态筛选");
        expectSameIds(off.items, expectedOff, "run_status=OFFLINE 筛选");

        const expectedCombo = all.items.filter((x) => x.ci_type === "HOST" && x.run_status === "OFFLINE");
        expect(expectedCombo.length > 0, "演示基线中没有离线主机，无法验证类型与离线组合筛选");
        const combo = await fetchAllCis(cookie, "&ci_type=HOST&run_status=OFFLINE", "类型与离线组合筛选");
        expectSameIds(combo.items, expectedCombo, "ci_type=HOST&run_status=OFFLINE 组合筛选");

        const bizSample = all.items.find((x) => typeof x.biz_id === "string" && x.biz_id);
        if (bizSample) {
          const byBiz = await fetchAllCis(cookie, "&biz_id=" + encodeURIComponent(bizSample.biz_id), "业务筛选");
          expectSameIds(byBiz.items, all.items.filter((x) => x.biz_id === bizSample.biz_id), "biz_id=" + bizSample.biz_id + " 筛选");
        }
        const modelSample = all.items.find((x) => typeof x.device_model === "string" && x.device_model);
        if (modelSample) {
          const byModel = await fetchAllCis(cookie, "&device_model=" + encodeURIComponent(modelSample.device_model), "型号筛选");
          expectSameIds(byModel.items, all.items.filter((x) => x.device_model === modelSample.device_model), "device_model=" + modelSample.device_model + " 筛选");
        }

        const def = expectPage(await call("GET", "/api/v1/cmdb/cis", { cookie }), "默认分页");
        expect(def.page === 1 && def.page_size === 20, "默认分页期望 page=1、page_size=20，实际 page=" + show(def.page) + "、page_size=" + show(def.page_size));
        const p50 = expectPage(await call("GET", "/api/v1/cmdb/cis?page=1&page_size=50", { cookie }), "每页 50 条");
        expect(p50.page_size === 50, "page_size=50 回显异常：" + show(p50.page_size));
        for (const bad of ["page=0", "page=abc", "page_size=30"]) {
          const r = await call("GET", "/api/v1/cmdb/cis?" + bad, { cookie });
          expectError(r, 422, "VALIDATION_FAILED", "非法分页参数 " + bad + " GET /api/v1/cmdb/cis");
        }
        const badSort = await call("GET", "/api/v1/cmdb/cis?sort=" + encodeURIComponent("not_a_field:asc"), { cookie });
        expectError(badSort, 422, "VALIDATION_FAILED", "非白名单排序 GET /api/v1/cmdb/cis?sort=not_a_field:asc");

        for (const [user, role] of [["ops01", "R4"], ["desk01", "R5"], ["sec01", "R6"]]) {
          const who = await loginOk(user);
          try {
            expect(Array.isArray(who.r.json.data.roles) && who.r.json.data.roles.includes(role), user + " 登录返回 roles 应包含 " + role + "，实际 " + show(who.r.json.data.roles));
            const lr = expectPage(await call("GET", "/api/v1/cmdb/cis?page=1&page_size=20", { cookie: who.cookie }), user + " GET /api/v1/cmdb/cis");
            expect(lr.total === p1.total, user + " 看到的台账总数 " + lr.total + " 与 admin01 的 " + p1.total + " 不一致");
            const dr = await call("GET", "/api/v1/cmdb/cis/" + encodeURIComponent(all.items[0].ci_id), { cookie: who.cookie });
            expectOk(dr, user + " GET /api/v1/cmdb/cis/" + all.items[0].ci_id);
          } finally {
            await cleanup(who.cookie);
          }
        }
      } finally {
        await cleanup(cookie);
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
        expect(d.ci && typeof d.ci === "object" && !Array.isArray(d.ci), "详情 ci 应为对象：" + show(d.ci));
        expect(d.detail && typeof d.detail === "object" && !Array.isArray(d.detail), "详情 detail 应为对象：" + show(d.detail));
        expect(d.ci && d.ci.ci_id === pick.ci_id, "详情 ci.ci_id 期望 " + pick.ci_id + "，实际 " + show(d.ci && d.ci.ci_id));
        expect(d.ci.ci_name === pick.ci_name, "详情 ci.ci_name 期望 " + show(pick.ci_name) + "，实际 " + show(d.ci.ci_name));
        for (const k of ["biz_id", "biz_name", "primary_maintainer"]) {
          expect(d.ci[k] === pick[k], "详情 ci." + k + " 期望 " + show(pick[k]) + "，实际 " + show(d.ci[k]));
        }
        expect(Array.isArray(d.cards) && Array.isArray(d.ports) && Array.isArray(d.maintainers), "详情 cards、ports、maintainers 应为数组");
        const missing = await call("GET", "/api/v1/cmdb/cis/CI-NOT-EXIST-000", { cookie });
        expectError(missing, 404, "NOT_FOUND", "GET /api/v1/cmdb/cis/CI-NOT-EXIST-000");
      } finally {
        await cleanup(cookie);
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
