import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const base = process.env.E2E_BASE || "http://localhost:5173";
const mock = process.env.MOCK_BASE || "http://127.0.0.1:4010";
const shots = process.env.SHOT_DIR || path.resolve("e2e-shots");
const routes = [
  ["/overview", "运维总览", "", "overview"],
  ["/cmdb", "CMDB 台账", ""],
  ["/service/entry", "入场工单", "tickets catalog flows", "service-entry"],
  ["/service/settings", "服务台配置", "sla mail"],
  ["/service/survey", "满意度回访", "design triggers respondents"],
  ["/monitor/alerts", "告警中心", "overview analysis shield enrich", "monitor-alerts"],
  ["/monitor/compute", "算力监控", "overview tasks policies metrics plugins"],
  ["/logs/explore", "日志检索与看板", "dashboard clusters"],
  ["/logs/governance", "日志治理", "cleaning masking storage alerts", "logs-governance"],
  ["/ai/models", "模型服务", "access grants limits", "ai-models"],
  ["/ai/kb", "知识库", ""],
  ["/ai/agents", "智能体", ""],
  ["/bi/screens", "数据大屏", "cockpits templates materials sources", "bi-cockpit-dark"],
  ["/bi/reports", "自助报表", "datasets sources"],
  ["/gateway", "API 网关", "permissions usage"],
  ["/system", "系统与权限", "users roles audit"],
];

async function assertDark(locator) {
  const color = await locator.evaluate(el => getComputedStyle(el).backgroundColor);
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
  assert.ok(rgb && 0.213 * rgb[1] + 0.715 * rgb[2] + 0.072 * rgb[3] < 75 &&
    Number(rgb[3]) > Number(rgb[1]), "预期深蓝灰背景，实际为 " + color);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  await mkdir(shots, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(10000);
  const login = await page.request.post(base + "/api/v1/auth/login", {
    data: { username: "admin01", password: process.env.MOCK_PASSWORD || "Mock@2026demo" },
  });
  assert.equal(login.status(), 200);
  const errors = [];
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", r => {
    if (r.url().includes("/api/") && r.status() >= 400) errors.push(r.status() + " " + r.url());
  });
  let count = 0;
  for (const [route, title, tabKeys, shot] of routes) {
    const keys = tabKeys ? ["", ...tabKeys.split(" ")] : [""];
    for (const [index, key] of keys.entries()) {
      const url = route + (key ? "?tab=" + key : "");
      await page.goto(base + url, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: title, exact: true }).first().waitFor();
      await assertDark(page.locator(".app-sider"));
      if (key) {
        const tabs = page.getByRole("tab");
        assert.equal(await tabs.count(), keys.length - 1, url);
        assert.equal(await tabs.nth(index - 1).getAttribute("aria-selected"), "true", url);
      }
      if (route === "/bi/screens" && (!key || key === "cockpits")) {
        await assertDark(page.getByTestId("cockpit"));
        await page.getByRole("button", { name: "全屏演示" }).waitFor();
        if (key) {
          await page.getByRole("button", { name: "全屏演示" }).click();
          await page.waitForFunction(() => Boolean(document.fullscreenElement));
          await page.getByRole("button", { name: "退出全屏" }).click();
          await page.waitForFunction(() => !document.fullscreenElement);
        }
      } else if (route === "/monitor/compute" && (!key || key === "overview")) {
        await page.locator(".mon-overview .mon-host").first().waitFor();
      } else {
        await page.locator("tbody tr:has(td):not(.ant-table-placeholder):not(.ant-table-measure-row)").first().waitFor();
      }
      if (route === "/logs/governance" && key === "cleaning") {
        await page.getByRole("row").filter({ hasText: "堡垒机登录日志" }).getByRole("button", { name: "查看" }).click();
        const mapping = page.getByRole("dialog").getByRole("row").filter({ hasText: "转大写，缺失留空" });
        assert.equal(await mapping.getByRole("cell", { name: "level", exact: true }).count(), 2);
      }
      assert.deepEqual(errors, [], url + " " + errors.join("\n"));
      if (shot && !key) await page.screenshot({ path: path.join(shots, "v3-" + shot + ".png") });
      count++;
      console.log("  通过  " + url);
    }
  }
  await page.getByRole("button", { name: "陈启明" }).hover();
  await page.getByText("退出登录", { exact: true }).click();
  await page.waitForURL("**/login");
  await page.goto(base + "/service/entry");
  await page.waitForURL("**/login");
  await page.getByLabel("用户名").waitFor();
  for (const endpoint of ["workbench/overview", "workbench/tables?page=/service/entry&tab=tickets"]) {
    assert.equal((await fetch(mock + "/api/v1/" + endpoint)).status, 401, endpoint);
  }
  console.log("通过 " + count + " 次页面访问、退出后访问控制及工作台匿名拒绝检查");
} finally {
  await browser.close();
}
