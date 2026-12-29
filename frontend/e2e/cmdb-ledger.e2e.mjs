// 浏览器端到端检查与截图：使用本机已安装的 Chrome 或 Edge（playwright-core，不下载浏览器）。
// 前提：模拟服务 4010 与前端 5173 已启动（npm run dev）。
// 覆盖：C06 正常路线（登录 → CMDB 台账列表、筛选、分页），C04 反例（只读访客 403、错误口令 LOGIN_FAILED）。
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const MOCK = process.env.MOCK_BASE || "http://127.0.0.1:4010";
const PASSWORD = process.env.MOCK_PASSWORD || "Mock@2026demo";
const OUT = process.env.SHOT_DIR || path.resolve("e2e-shots");
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log((ok ? "  通过  " : "  失败  ") + name + (detail ? "  " + detail : ""));
}

async function launch() {
  for (const channel of ["chrome", "msedge"]) {
    try { return await chromium.launch({ channel, headless: true }); } catch { /* 尝试下一个 */ }
  }
  throw new Error("未找到可用的 Chrome 或 Edge");
}

async function login(page, username, password) {
  await page.goto(BASE + "/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("口令").fill(password);
  await page.getByRole("button", { name: /登\s*录/ }).click();
}

// 接口层反例：直接调用模拟接口，核对契约错误码。
async function apiChecks() {
  const anon = await fetch(MOCK + "/api/v1/cmdb/cis");
  const anonBody = await anon.json();
  check("C04 反例：未登录直调 GET /api/v1/cmdb/cis 返回 401 UNAUTHENTICATED", anon.status === 401 && anonBody.code === "UNAUTHENTICATED", anon.status + " " + anonBody.code);

  const bad = await fetch(MOCK + "/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "admin01", password: "wrong" }) });
  const badBody = await bad.json();
  check("C04 反例：错误口令登录返回 401 LOGIN_FAILED", bad.status === 401 && badBody.code === "LOGIN_FAILED", bad.status + " " + badBody.code);

  const ok = await fetch(MOCK + "/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "admin01", password: PASSWORD }) });
  const cookie = (ok.headers.get("set-cookie") || "").split(";")[0];
  const okBody = await ok.json();
  check("登录正常：admin01 登录返回 OK，出参含 user_id、roles、expire_at", ok.status === 200 && okBody.code === "OK" && okBody.data.user_id === "admin01" && Array.isArray(okBody.data.roles) && !!okBody.data.expire_at);

  const list = await fetch(MOCK + "/api/v1/cmdb/cis?page=1&page_size=20", { headers: { cookie } });
  const listBody = await list.json();
  const keys = ["ci_id", "ci_type", "ci_name", "ip", "biz_id", "biz_name", "device_model", "run_status", "primary_maintainer"];
  const item = listBody.data?.items?.[0] ?? {};
  check("C06：GET /api/v1/cmdb/cis 返回分页结构 items/total/page/page_size 与契约字段", list.status === 200 && ["items", "total", "page", "page_size"].every((k) => k in listBody.data) && keys.every((k) => k in item), "total=" + listBody.data?.total);

  const badSize = await fetch(MOCK + "/api/v1/cmdb/cis?page_size=30", { headers: { cookie } });
  const badSizeBody = await badSize.json();
  check("反例：page_size=30 返回 422 VALIDATION_FAILED", badSize.status === 422 && badSizeBody.code === "VALIDATION_FAILED", badSize.status + " " + badSizeBody.code);

  const g = await fetch(MOCK + "/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "guest01", password: PASSWORD }) });
  const gCookie = (g.headers.get("set-cookie") || "").split(";")[0];
  const gList = await fetch(MOCK + "/api/v1/cmdb/cis", { headers: { cookie: gCookie } });
  const gBody = await gList.json();
  check("C04 反例：只读访客 guest01 直调配置项列表返回 403 FORBIDDEN", gList.status === 403 && gBody.code === "FORBIDDEN", gList.status + " " + gBody.code);
}

const browser = await launch();
try {
  await apiChecks();

  // 登录页截图
  const ctx0 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p0 = await ctx0.newPage();
  await p0.goto(BASE + "/login");
  await p0.getByRole("button", { name: /登\s*录/ }).waitFor();
  await p0.screenshot({ path: path.join(OUT, "01-login.png") });

  // 登录页反例
  await login(p0, "admin01", "wrong-pass");
  const errShown = await p0.getByText("用户名或口令错误").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  check("C04 反例：登录页输入错误口令，页面提示“用户名或口令错误”", errShown);
  await p0.screenshot({ path: path.join(OUT, "02-login-failed.png") });
  await ctx0.close();

  // C06 正常路线：admin01 登录进入 CMDB 台账
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const listCalls = [];
  page.on("request", (r) => { if (r.url().includes("/api/v1/cmdb/cis?")) listCalls.push(r.url()); });
  await login(page, "admin01", PASSWORD);
  await page.waitForURL("**/cmdb");
  await page.getByRole("heading", { name: "CMDB 台账" }).waitFor();
  await page.getByText("gpu-a03").waitFor();
  const menuVisible = await page.locator(".ant-menu").getByText("CMDB 台账").isVisible();
  const rows = await page.locator(".ant-table-tbody tr.ant-table-row").count();
  check("C06 正常路线：admin01 登录后进入 CMDB 台账，左侧菜单有入口，列表显示配置项", menuVisible && rows === 20, "本页行数=" + rows);
  const totalText = await page.locator(".ant-pagination-total-text").innerText();
  check("C06：分页显示总条数，默认每页 20 条", /共\s*\d+\s*条/.test(totalText), totalText);
  await page.screenshot({ path: path.join(OUT, "03-cmdb-ledger.png"), fullPage: true });

  // 第 2 页
  await page.locator(".ant-pagination-next").click();
  await page.waitForTimeout(800);
  const page2 = listCalls.some((u) => u.includes("page=2"));
  const rows2 = await page.locator(".ant-table-tbody tr.ant-table-row").count();
  check("C06：翻到第 2 页时请求 page=2", page2 && rows2 > 0, "第 2 页行数=" + rows2);
  await page.screenshot({ path: path.join(OUT, "04-cmdb-ledger-page2.png"), fullPage: true });

  // 筛选：运行状态 = 离线
  await page.locator(".ant-pagination-item-1").click();
  await page.getByRole("combobox", { name: "运行状态" }).click();
  await page.locator(".ant-select-item-option[title='离线']").click();
  await page.waitForTimeout(800);
  const offlineRows = await page.locator(".ant-table-tbody tr.ant-table-row").count();
  const offlineReq = listCalls.some((u) => u.includes("run_status=OFFLINE"));
  check("C06：按运行状态“离线”筛选，请求带 run_status=OFFLINE，只剩离线主机", offlineReq && offlineRows === 1, "行数=" + offlineRows);
  await page.screenshot({ path: path.join(OUT, "05-cmdb-ledger-filter-offline.png"), fullPage: true });

  // 关键字筛选无结果
  await page.getByRole("button", { name: "清空筛选" }).first().click();
  await page.getByLabel("关键字").fill("不存在的名称");
  const emptyShown = await page.getByText("没有符合条件的数据").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  check("筛选无结果时显示“没有符合条件的数据”", emptyShown);

  // 详情
  await page.getByRole("button", { name: "清空筛选" }).first().click();
  await page.getByText("gpu-a03").waitFor();
  await page.locator("tr", { hasText: "HOST000003" }).getByRole("button", { name: "查看详情" }).click();
  const detailShown = await page.getByText("配置项详情").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  check("查看详情：打开配置项详情", detailShown);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "06-cmdb-detail.png") });
  await ctx.close();

  // C04 反例：只读访客
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p2 = await ctx2.newPage();
  await login(p2, "guest01", PASSWORD);
  await p2.waitForURL("**/cmdb");
  const denied = await p2.getByText("您没有权限执行此操作").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  const leaked = await p2.getByText("gpu-a03").count();
  const menuHidden = (await p2.locator(".ant-menu").getByText("CMDB 台账").count()) === 0;
  check("C04 反例：只读访客 guest01 打开 CMDB 台账，提示无权限、不显示数据、菜单无 CMDB 台账", denied && leaked === 0 && menuHidden);
  await p2.screenshot({ path: path.join(OUT, "07-cmdb-guest-denied.png"), fullPage: true });
  await ctx2.close();

  // 信息架构：7 大业务域、16 个侧边栏叶子入口；细粒度配置在页内 Tabs；外围页面可浏览。
  const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p3 = await ctx3.newPage();
  await p3.goto(BASE + "/login");
  await p3.getByRole("button", { name: /登\s*录/ }).waitFor();
  const panel = await p3.locator(".login-panel").boundingBox();
  const vp = p3.viewportSize();
  const centered = !!panel && !!vp && Math.abs((panel.y + panel.height / 2) - vp.height / 2) <= 8;
  check("登录卡片在视口中垂直居中", centered, panel ? "卡片中心=" + Math.round(panel.y + panel.height / 2) + " 视口中心=" + vp.height / 2 : "未找到登录卡片");
  await login(p3, "admin01", PASSWORD);
  await p3.waitForURL("**/cmdb");
  await p3.locator(".ant-menu-item").first().waitFor();
  const leafCount = await p3.locator(".ant-menu .ant-menu-item").count();
  const domains = ["资产中心", "服务台", "监控告警", "日志中心", "AI 中心", "数据洞察", "平台管理"];
  let domainOk = true;
  for (const d of domains) if ((await p3.locator(".ant-menu-root").getByText(d, { exact: true }).count()) === 0) domainOk = false;
  const overviewOk = (await p3.locator(".ant-menu-root").getByText("运维总览", { exact: true }).count()) > 0;
  const menuText = await p3.locator(".ant-menu-root").innerText();
  const tenderHit = ["增删改查", "运维人员日志管理", "服务台指标数据分析", "运维人员数据分析可视化", "运维人员报表分析管理"].filter((w) => menuText.includes(w));
  check("侧边栏为 7 大业务域 + 运维总览，叶子入口共 16 个，且无招标条款式命名", leafCount === 16 && domainOk && overviewOk && tenderHit.length === 0, "叶子=" + leafCount + (tenderHit.length ? " 命中=" + tenderHit.join(",") : ""));

  await p3.locator(".ant-menu-root").getByText("告警中心", { exact: true }).click();
  await p3.waitForURL("**/monitor/alerts");
  const tabs = await p3.locator(".ant-tabs-tab").allInnerTexts();
  check("告警中心页内 Tabs 为告警总览、告警分析、屏蔽规则、丰富规则", ["告警总览", "告警分析", "屏蔽规则", "丰富规则"].every((x) => tabs.includes(x)), tabs.join("/"));

  await p3.locator(".ant-menu-root").getByText("运维总览", { exact: true }).click();
  await p3.waitForURL("**/overview");
  const offlineShown = await p3.getByText("gpu-b05").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  check("运维总览可浏览，离线服务器列表显示 gpu-b05", offlineShown);

  await p3.locator(".ant-menu-root").getByText("系统与权限", { exact: true }).click();
  await p3.waitForURL("**/system");
  const userShown = await p3.getByText("admin01").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  check("系统与权限可浏览，用户列表显示演示账号", userShown);
  await ctx3.close();

} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log("[test:e2e] " + (failed ? "不通过" : "全部通过") + "：" + (results.length - failed) + "/" + results.length);
process.exit(failed ? 1 : 0);
