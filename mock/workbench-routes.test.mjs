import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const paths = [
  "/workbench/overview", "/system/users", "/system/roles", "/system/audit",
  ...Object.entries({
    "/service/entry": "tickets catalog flows",
    "/service/settings": "sla mail",
    "/service/survey": "design triggers respondents",
    "/monitor/alerts": "overview analysis shield enrich",
    "/monitor/compute": "tasks policies metrics plugins",
    "/logs/explore": "dashboard clusters",
    "/logs/governance": "cleaning masking storage alerts",
    "/ai/models": "access grants limits",
    "/ai/kb": "", "/ai/agents": "",
    "/bi/screens": "templates materials sources",
    "/bi/reports": "datasets sources",
    "/gateway": "permissions usage",
  }).flatMap(([page, tabs]) => tabs.split(" ").map(tab => "/workbench/tables?" + new URLSearchParams({ page, tab }))),
];

test("工作台接口认证、列表数据与重启恢复", { timeout: 20000 }, async () => {
  let cookie;
  const snapshots = [];
  for (let round = 0; round < 2; round++) {
    const server = spawn(process.execPath, [fileURLToPath(new URL("./server.mjs", import.meta.url))], {
      env: { ...process.env, MOCK_PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
    });
    const exited = once(server, "exit");
    try {
      const [output] = await Promise.race([once(server.stdout, "data"), exited.then(() => { throw Error("模拟服务启动失败"); })]);
      const base = String(output).match(/http:\/\/localhost:\d+/)[0].replace("localhost", "127.0.0.1") + "/api/v1";
      for (const path of paths) {
        const res = await fetch(base + path, { headers: cookie ? { cookie } : {} });
        assert.equal(res.status, 401, path);
      }
      const login = await fetch(base + "/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "admin01", password: process.env.MOCK_PASSWORD || "Mock@2026demo" }),
      });
      assert.equal(login.status, 200);
      cookie = login.headers.get("set-cookie").split(";")[0];
      const get = async path => (await fetch(base + path, {headers:{cookie}})).json();
      const latest = await get("/mon/cards/latest?metric_code=accel_temp&ci_ids=HOST000101");
      assert.equal(latest.code, 0);
      assert.equal(latest.message, "ok");
      assert.equal(latest.data.items.length, 8);
      const eighth = latest.data.items[7];
      const series = await get("/mon/series?metric_code=accel_temp&ci_id=HOST000101&card_id=" + eighth.card_id);
      assert.equal(series.data.slot_no, 8);
      assert.ok(series.data.points.some(p => p.value === eighth.value));
      const other = await get("/mon/series?metric_code=accel_temp&ci_id=HOST000101&slot_no=1");
      assert.notEqual(other.data.points[0].value,series.data.points[0].value);
      const snapshot = [];
      for (const path of paths) {
        const res = await fetch(base + path, { headers: { cookie } });
        assert.equal(res.status, 200, path);
        const { data } = await res.json();
        if (path.includes("/tables?")) {
          assert.ok(data.rows.length >= 5 && data.rows.length <= 12, path);
          assert.equal(data.total, data.rows.length, path);
        }
        snapshot.push(data);
      }
      snapshots.push(snapshot);
    } finally {
      server.kill();
      await exited;
    }
  }
  assert.deepEqual(...snapshots);
});