#!/usr/bin/env node
// P5 数据大屏、自助报表与 API 网关契约验收（F27–F34，8-01～8-07、9-01～9-08、10-01～10-07）。
import assert from "node:assert/strict";
import crypto from "node:crypto";
import zlib from "node:zlib";

const arg = process.argv.find(a => a.startsWith("--target="));
const ix = process.argv.indexOf("--target");
const TARGET = (arg ? arg.slice(9) : ix >= 0 ? process.argv[ix + 1] : process.env.VERIFY_TARGET || "http://127.0.0.1:4010").replace(/\/+$/, "");
const PASSWORD = process.env.VERIFY_PASSWORD || process.env.MOCK_PASSWORD || "Mock@2026demo";
const sessions = {};
const stamp = crypto.randomBytes(3).toString("hex");
const N = s => s + "-" + stamp;
const ctx = {};

async function login(user) {
  const r = await fetch(TARGET + "/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: user, password: PASSWORD }) });
  assert.equal(r.status, 200, user + " 登录失败");
  const cookie = r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  sessions[user] = { cookie, epoch: 1 };
  const me = await call(user, "GET", "/auth/me");
  sessions[user].epoch = me.data.reset_epoch;
}
async function call(user, method, path, body, opts = {}) {
  const headers = {};
  const s = sessions[user];
  if (s) headers.Cookie = s.cookie;
  if (!["GET", "HEAD"].includes(method)) {
    headers["X-Request-Id"] = crypto.randomUUID();
    headers["X-Reset-Epoch"] = String(s?.epoch ?? 1);
  }
  for (const [k, v] of Object.entries(opts.headers || {})) { if (v === null) delete headers[k]; else headers[k] = String(v); }
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const r = await fetch(TARGET + (opts.external ? path : "/api/v1" + path), { method, headers, body: payload, signal: AbortSignal.timeout(15000) });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  if ((r.headers.get("content-type") || "").includes("application/json")) { try { json = JSON.parse(buf.toString()); } catch {} }
  return { status: r.status, json, data: json?.data, buf, headers: r.headers };
}
async function ok(user, method, path, body, opts) {
  const r = await call(user, method, path, body, opts);
  assert.equal(r.status, 200, method + " " + path + " 期望 200，实际 " + r.status + "：" + r.buf.toString().slice(0, 500));
  return r.json ? r.json.data : r.buf;
}
async function err(status, user, method, path, body, opts) {
  const r = await call(user, method, path, body, opts);
  assert.equal(r.status, status, method + " " + path + " 期望 " + status + "，实际 " + r.status + "：" + r.buf.toString().slice(0, 500));
  return r.json;
}
const g = (u, p) => ok(u, "GET", p);
const post = (u, p, b = {}) => ok(u, "POST", p, b);
const put = (u, p, b = {}) => ok(u, "PUT", p, b);
const del = (u, p, row) => ok(u, "DELETE", p + "?row_version=" + row.row_version);

function zip(files) {
  const local = [], central = []; let off = 0;
  for (const [name, content] of files) {
    const n = Buffer.from(name), d = Buffer.from(content);
    let c = 0xffffffff;
    for (const b of d) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
    c = (c ^ 0xffffffff) >>> 0;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt32LE(c, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const e = Buffer.alloc(46); e.writeUInt32LE(0x02014b50); e.writeUInt16LE(20, 4); e.writeUInt16LE(20, 6); e.writeUInt32LE(c, 16); e.writeUInt32LE(d.length, 20); e.writeUInt32LE(d.length, 24); e.writeUInt16LE(n.length, 28); e.writeUInt32LE(off, 42);
    local.push(h, n, d); central.push(e, n); off += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...local, cd, end]);
}
function unzip(b) {
  const e = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); assert(e >= 0, "不是 ZIP 文件");
  const count = b.readUInt16LE(e + 10); let p = b.readUInt32LE(e + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), el = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), off = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nl).toString();
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28);
    const d = b.subarray(start, start + size);
    out.set(name, method === 8 ? zlib.inflateRawSync(d) : d);
    p += 46 + nl + el + cl;
  }
  return out;
}
function xlsx() {
  const rows = [["id", "biz_id", "alert_count", "latency_ms"], [1, "BIZ-001", 2, 100], [2, "BIZ-002", 3, 200], [3, "BIZ-001", 1, 300]];
  const sheet = "<worksheet><sheetData>" + rows.map((r, i) => "<row>" + r.map((v, j) => typeof v === "number"
    ? '<c r="' + "ABCD"[j] + (i + 1) + '"><v>' + v + "</v></c>"
    : '<c r="' + "ABCD"[j] + (i + 1) + '" t="inlineStr"><is><t>' + v + "</t></is></c>").join("") + "</row>").join("") + "</sheetData></worksheet>";
  return zip([["xl/workbook.xml", '<workbook><sheets><sheet name="Sheet1" r:id="rId1"/></sheets></workbook>'], ["xl/worksheets/sheet1.xml", sheet]]);
}
const file = (name, content) => ({ name, content_base64: Buffer.from(content).toString("base64") });
const svg = color => '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="' + color + '"/><script>alert(1)<\/script></svg>';
const FLUX = 'from(bucket: "demobucket") |> range(start: 2026-01-01T00:00:00Z, stop: 2026-01-01T01:00:00Z) |> filter(fn: (r) => r._measurement == "demo_temp" and r._field == "value" and r.host == "demo1") |> sort(columns: ["_time"]) |> keep(columns: ["_time", "host", "_value"])';
const db = { source_type: "MYSQL", host: "10.10.8.30", port: 3306, database: "ops", username: "readonly", secret: "demo" };
async function createTested(u, kind, config) {
  const t = await post(u, "/" + kind + "/datasources/test", { config });
  assert.equal(t.conn_status, "SUCCESS");
  const row = await post(u, "/" + kind + "/datasources", { ...config, test_id: t.test_id });
  assert.equal(row.conn_status, "SUCCESS");
  return row;
}

const cases = [];
const test = (id, name, run) => cases.push({ id, name, run });

test("8-01", "大屏六类数据源接入、测试、预览及连接失败分类", async () => {
  const u = "sec01";
  const imported = await post(u, "/vis/datasources/import-file", { file: file("sample.xlsx", xlsx()) });
  assert.equal(imported.rows.length, 3);
  const csv = await post(u, "/vis/datasources/import-file", { file: file("sample.csv", "id,biz_id,alert_count,latency_ms\n1,BIZ-001,2,100\n2,BIZ-002,3,200\n3,BIZ-001,1,300\n"), encoding: "UTF-8" });
  const configs = [
    db, { ...db, source_type: "MARIADB" },
    { source_type: "INFLUXDB", host: "10.10.8.30", port: 8086, database: "demobucket", username: "demoorg", secret: "demo" },
    { source_type: "API", url: "http://10.10.8.30:8080/api/alerts", method: "GET", data_path: "rows", headers: {} },
    { source_type: "EXCEL", file_table_id: imported.file_table_id },
    { source_type: "CSV", file_table_id: csv.file_table_id },
  ];
  ctx.vis = [];
  for (const c of configs) {
    const row = await createTested(u, "vis", { ...c, name: N("大屏源" + c.source_type) });
    ctx.vis.push(row);
    assert(!("password" in row) && !("secret" in row));
    const query = c.source_type === "INFLUXDB" ? FLUX : c.source_type === "API" ? "GET" : ["EXCEL", "CSV"].includes(c.source_type) ? "SELECT * FROM imported_data" : "SELECT * FROM demo_alert";
    const r = await post(u, "/vis/query/preview", { source_id: row.source_id, query, params: {} });
    assert.equal(r.rows.length, 3);
    if (c.source_type === "INFLUXDB") assert.deepEqual(r.rows.map(x => x._value), [60, 61.5, 63]);
  }
  assert.equal((await post(u, "/vis/datasources/test", { config: { ...db, name: "错误口令", secret: "wrong" } })).conn_error, "AUTH_FAILED");
  assert.equal((await post(u, "/vis/datasources/test", { config: { ...db, name: "不可达", host: "192.0.2.1" } })).conn_error, "UNREACHABLE");
  assert.equal((await post(u, "/vis/datasources/test", { config: { ...db, name: "库不存在", database: "missing" } })).conn_error, "NOT_FOUND");
  assert.equal((await post(u, "/vis/datasources/test", { config: { source_type: "API", name: "错误认证", url: "http://10.10.8.30:8080/api/alerts", headers: { Authorization: "Bearer wrong" } } })).conn_error, "AUTH_FAILED");
  await err(422, u, "POST", "/vis/datasources/import-file", { file: file("bad.xlsx", "broken") });
  await err(422, u, "POST", "/vis/datasources/import-file", { file: file("bad.csv", "a,b\n1\n") });

  let row = ctx.vis[1];
  row = await put(u, "/vis/datasources/" + row.source_id, { ...row, row_version: row.row_version, name: N("大屏源改名") });
  assert.equal(row.name, N("大屏源改名"));
  await err(409, u, "PUT", "/vis/datasources/" + row.source_id, { ...row, row_version: 0 });
  const exported = await ok(u, "POST", "/vis/query/export", { source_id: ctx.vis[0].source_id, query: "SELECT * FROM demo_alert", params: {} });
  assert(exported.toString().includes("BIZ-001"));
});

test("8-02", "素材批量上传、分类检索、预览、编辑与删除", async () => {
  const form = new FormData();
  form.append("files", new Blob([svg("#123456")], { type: "image/svg+xml" }), N("背景") + ".svg");
  form.append("files", new Blob([svg("#1677aa")], { type: "image/svg+xml" }), N("图标") + ".svg");
  form.append("category", "ICON");
  form.append("tags", JSON.stringify(["验收"]));
  const r = await post("admin01", "/vis/assets", form);
  assert.equal(r.items.length, 2);
  ctx.icon = r.items[1];
  let bg = r.items[0];
  bg = await put("admin01", "/vis/assets/" + bg.asset_id, { row_version: bg.row_version, name: N("背景图"), category: "BACKGROUND", tags: [] });
  const list = await g("admin01", "/vis/assets?category=BACKGROUND&keyword=" + encodeURIComponent(N("背景图")));
  assert.equal(list.total, 1);
  const blob = await ok("admin01", "GET", "/vis/asset-blobs/" + ctx.icon.current_sha256);
  assert(blob.toString().includes("<svg"));
  assert(!blob.toString().includes("<script"));
  await err(422, "admin01", "POST", "/vis/assets", { files: [file("bad.svg", "<html>bad</html>")], category: "ICON" });
  await err(422, "admin01", "POST", "/vis/assets", { files: [file("bad.png", "MZ executable")], category: "ICON" });
  await del("admin01", "/vis/assets/" + bg.asset_id, bg);
  await err(404, "admin01", "GET", "/vis/assets/" + bg.asset_id);
});

test("8-03", "大屏模板新建、组件试取数、发布与启停", async () => {
  const source = ctx.vis[0];
  const binding = { source_id: source.source_id, query: "SELECT * FROM demo_alert", params: {}, dimension: "biz_id", measure: "alert_count", agg: "SUM" };
  const tried = await post("admin01", "/vis/query/widget-try", { source_id: source.source_id, query: binding.query, params: {} });
  assert.equal(tried.rows.length, 3);
  let t = await post("admin01", "/vis/templates", { name: N("算力运行总览验收版"), width: 1920, height: 1080, category: "算力运行", background: { color: "#0b1728" }, widgets: [
    { component_id: "w1", type: "METRIC", binding, style: { title: "告警合计" }, rect: { x: 0, y: 0, w: 600, h: 300 } },
    { component_id: "w2", type: "LINE", binding, style: { title: "告警趋势" }, rect: { x: 640, y: 0, w: 800, h: 500 } },
    { component_id: "w3", type: "IMAGE", binding: null, style: { sha256: ctx.icon.current_sha256 }, rect: { x: 0, y: 600, w: 200, h: 200 } },
  ] });
  assert.equal(t.status, "DRAFT");
  await err(409, "admin01", "POST", "/vis/templates/" + t.template_id + "/screens", { name: N("未发布") });
  for (const [action, status] of [["publish", "PUBLISHED"], ["disable", "DISABLED"], ["enable", "PUBLISHED"]]) {
    t = await post("admin01", "/vis/templates/" + t.template_id + "/" + action, { row_version: t.row_version });
    assert.equal(t.status, status);
  }
  ctx.template = t;
});

test("8-04", "模板包导出及同环境、跨环境导入", async () => {
  const u = "admin01";
  let t = ctx.template;
  const buf = await ok(u, "GET", "/vis/templates/" + t.template_id + "/export");
  const z = unzip(buf);
  const manifest = JSON.parse(z.get("manifest.json"));
  assert(!z.get("manifest.json").toString().includes("10.10.8.30"));
  assert(!z.get("template.json").toString().includes('"secret"'));
  const same = await post(u, "/vis/templates/import", { package: file("same.zip", buf) });
  assert.equal(same.unbound.length, 0);
  assert.equal(same.template.name, t.name + "（导入）");
  assert.deepEqual(same.template.widgets.map(w => w.rect), t.widgets.map(w => w.rect));
  assert.equal(same.template.widgets[0].binding.source_id, ctx.vis[0].source_id);
  manifest.source_env_id = "ENV-OTHER";
  z.set("manifest.json", Buffer.from(JSON.stringify(manifest)));
  const cross = await post(u, "/vis/templates/import", { package: file("cross.zip", zip([...z])) });
  assert.equal(cross.unbound.length, 2);
  await err(422, u, "POST", "/vis/templates/import", { package: file("bad.zip", "broken") });
  const doc = JSON.parse(z.get("template.json"));
  doc.widgets[0].binding.query = "DELETE FROM demo_alert";
  z.set("template.json", Buffer.from(JSON.stringify(doc)));
  await err(422, u, "POST", "/vis/templates/import", { package: file("unsafe.zip", zip([...z])) });
  ctx.imported = [same.template, cross.template];
});

test("8-05", "大屏实例、演示舱创建、授权播放与轮播配置", async () => {
  ctx.screen = await post("admin01", "/vis/templates/" + ctx.template.template_id + "/screens", { name: N("验收大屏") });
  assert.equal(ctx.screen.status, "READY");
  ctx.cockpit = await post("admin01", "/vis/cockpits", { name: N("验收演示舱"), layout: "SINGLE", interval_sec: 10, transition: "FADE",
    items: [{ seq: 1, screen_id: ctx.screen.screen_id }, { seq: 2, screen_id: "SC000002" }],
    grants: [{ subject_type: "USER", subject_id: "desk01", valid_to: null }] });
  const k = ctx.cockpit.cockpit_id;
  assert((await g("desk01", "/play/cockpits")).some(x => x.cockpit_id === k));
  const opened = await post("desk01", "/play/cockpits/" + k + "/open");
  assert.equal(opened.screens.length, 2);
  assert.equal(opened.interval_sec, 10);
  const w = opened.screens[0].snapshot.widgets[0];
  const data = await post("desk01", "/play/query", { cockpit_id: k, component_id: w.component_id });
  assert.equal(data.rows.length, 3);
  await post("desk01", "/play/cockpits/" + k + "/pages/SC000002");
  assert.equal((await post("desk01", "/play/cockpits/" + k + "/heartbeat")).ok, true);
  await err(403, "ops03", "POST", "/play/cockpits/" + k + "/open", {});
  await err(403, "desk01", "POST", "/play/query", { cockpit_id: k, component_id: "SC000001-d" });
  await err(422, "desk01", "POST", "/play/query", { cockpit_id: k, component_id: w.component_id, query: FLUX });
});

test("8-07", "模板编辑与素材替换不影响已投放快照，引用中不可删除", async () => {
  const u = "admin01", t = ctx.template;
  const changed = await put(u, "/vis/templates/" + t.template_id, { ...t, name: N("修改后的模板"), widgets: t.widgets.map((w, i) => i === 0 ? { ...w, style: { ...w.style, title: "修改后的指标" } } : w) });
  assert.equal(changed.template_version, t.template_version + 1);
  ctx.template = changed;
  const oldHash = ctx.icon.current_sha256;
  const replaced = await post(u, "/vis/assets/" + ctx.icon.asset_id + "/replace", { file: file("new.svg", svg("#ffaa00")), row_version: ctx.icon.row_version });
  assert.notEqual(replaced.current_sha256, oldHash);
  ctx.icon = replaced;
  const screen = await g(u, "/vis/screens/" + ctx.screen.screen_id);
  assert.equal(screen.snapshot.widgets[0].style.title, "告警合计");
  assert.equal(screen.snapshot.widgets[2].style.sha256, oldHash);
  const e1 = await err(409, u, "DELETE", "/vis/assets/" + ctx.icon.asset_id + "?row_version=" + ctx.icon.row_version);
  assert(e1.data.references.length > 0);
  await err(409, u, "DELETE", "/vis/datasources/" + ctx.vis[0].source_id + "?row_version=" + ctx.vis[0].row_version);
  await err(409, u, "POST", "/vis/screens/" + screen.screen_id + "/enable", { row_version: screen.row_version });
  await err(409, u, "POST", "/vis/screens/" + screen.screen_id + "/disable", { row_version: screen.row_version });

  const k = ctx.cockpit;
  const grant = k.grants[0];
  await post(u, "/vis/cockpit-grants/" + grant.grant_id + "/revoke", { row_version: grant.row_version });
  await err(403, "desk01", "POST", "/play/cockpits/" + k.cockpit_id + "/heartbeat", {});
  await del(u, "/vis/cockpits/" + k.cockpit_id, await g(u, "/vis/cockpits/" + k.cockpit_id));
  let sc = await post(u, "/vis/screens/" + screen.screen_id + "/disable", { row_version: screen.row_version });
  assert.equal(sc.status, "DISABLED");
  sc = await post(u, "/vis/screens/" + screen.screen_id + "/enable", { row_version: sc.row_version });
  assert.equal(sc.status, "READY");
  for (const id of [ctx.screen.screen_id]) await del(u, "/vis/screens/" + id, await g(u, "/vis/screens/" + id));
  for (const t of [ctx.template, ...ctx.imported]) await del(u, "/vis/templates/" + t.template_id, await g(u, "/vis/templates/" + t.template_id));
  await del(u, "/vis/assets/" + ctx.icon.asset_id, await g(u, "/vis/assets/" + ctx.icon.asset_id));
  for (const row of ctx.vis) await del("sec01", "/vis/datasources/" + row.source_id, await g("sec01", "/vis/datasources/" + row.source_id));
});

test("9-01", "报表外部数据源连接测试、启停、参数校验与 Excel 导入", async () => {
  const u = "sec01";
  ctx.rpt = [];
  const { drivers } = await g(u, "/rpt/drivers");
  for (const type of ["MYSQL", "MARIADB", "DORIS", "ORACLE", "HIVE"]) {
    const d = drivers.find(x => x.source_type === type);
    const cfg = { conn_name: N("报表" + type), source_type: type, description: "", host: "10.10.8.30", port: d.port, username: "readonly", password: "demo", db_name: "ops", driver: d.driver, jdbc_params: {}, auth_mode: type === "HIVE" ? "LDAP" : undefined };
    ctx.rpt.push(await createTested(u, "rpt", cfg));
  }
  let r = ctx.rpt[0];
  r = await put(u, "/rpt/datasources/" + r.source_id, { conn_name: r.conn_name, description: "报表连接", row_version: r.row_version });
  assert.equal(r.conn_status, "SUCCESS");
  assert.equal(r.created_at, ctx.rpt[0].created_at);
  r = await post(u, "/rpt/datasources/" + r.source_id + "/disable", { row_version: r.row_version });
  assert.equal(r.enabled, false);
  await err(409, u, "GET", "/rpt/datasources/" + r.source_id + "/tables");
  r = await post(u, "/rpt/datasources/" + r.source_id + "/enable", { row_version: r.row_version });
  assert.equal(r.enabled, true);
  await err(422, u, "POST", "/rpt/datasources/test", { config: { ...r, password: "demo", jdbc_params: { allowMultiQueries: "true" } } });
  const badTest = await post(u, "/rpt/datasources/test", { config: { ...r, password: "wrong" } });
  assert.equal(badTest.conn_error, "AUTH_FAILED");
  const imported = await post(u, "/rpt/datasources/import-file", { file: file("report.xlsx", xlsx()) });
  assert.deepEqual(imported.columns.map(c => c.type), ["INTEGER", "STRING", "INTEGER", "INTEGER"]);
  ctx.excel = await post(u, "/rpt/datasources", { conn_name: N("报表Excel"), source_type: "EXCEL", file_table_id: imported.file_table_id });
  assert.equal(ctx.excel.conn_status, "SUCCESS");
});

test("9-03", "数据集创建、筛选、查询排序、修改、图表、导出与删除", async () => {
  const u = "sec01", source = ctx.rpt[0];
  const { tables } = await g(u, "/rpt/datasources/" + source.source_id + "/tables");
  const table = tables.find(t => t.name === "demo_alert");
  const config = { name: N("各业务告警与响应时长"), source_id: source.source_id, folder_id: "RF000001", mode: "TABLE", table_name: "demo_alert",
    fields: table.columns.map(c => ({ field_key: c.name, alias: c.label, field_role: ["id", "biz_id"].includes(c.name) ? "DIM" : "MEASURE", field_type: c.type, hidden: false })),
    filters: [{ field: "biz_id", op: "EQ", value: "BIZ-001" }], calc: [{ field_key: "ratio", alias: "单告警时长", expression: "latency_ms / alert_count" }] };
  let d = await post(u, "/rpt/datasets", config);
  const p = "/rpt/datasets/" + d.dataset_id;
  const preview = await post(u, p + "/preview");
  assert.deepEqual(preview.rows.map(r => r.id), [1, 3]);
  assert.equal(preview.rows.reduce((a, r) => a + r.alert_count, 0), 3);
  assert.equal(preview.rows.reduce((a, r) => a + r.latency_ms, 0) / 2, 200);
  assert.equal(preview.rows[0].ratio, 50);
  assert.equal((await post(u, p + "/preview", { filters: [{ field: "id", op: "EQ", value: 3 }] })).rows.length, 1);
  for (const field of ["name", "created_by", "created_at", "updated_at"]) for (const dir of ["asc", "desc"]) {
    const r = await g(u, "/rpt/datasets?page_size=100&sort=" + field + ":" + dir);
    assert(r.items.length >= 2);
  }
  const found = await g(u, "/rpt/datasets?keyword=" + encodeURIComponent("各业务告警"));
  assert(found.items.some(x => x.dataset_id === d.dataset_id));
  const chart = await post(u, p + "/chart", { dim: "biz_id", measure: "alert_count", agg: "SUM" });
  assert.deepEqual(chart.series, [{ label: "BIZ-001", value: 3 }]);
  const csv1 = (await ok(u, "POST", p + "/export", { filters: [{ field: "id", op: "EQ", value: 3 }] })).toString();
  assert.equal(csv1.trim().split(/\r?\n/).length, 2);
  const before = d;
  d = await put(u, p, { ...d, name: N("修改后的数据集") });
  assert.equal(d.created_at, before.created_at);
  assert(d.updated_at > before.updated_at);
  await err(409, u, "DELETE", "/rpt/datasources/" + source.source_id + "?row_version=" + (await g(u, "/rpt/datasources/" + source.source_id)).row_version);
  const custom = await post(u, "/rpt/datasets/preview", { config: { ...config, mode: "SQL", query: "SELECT biz_id, SUM(alert_count) AS total FROM demo_alert GROUP BY biz_id", filters: [], calc: [], fields: [
    { field_key: "biz_id", alias: "业务", field_role: "DIM", field_type: "STRING" }, { field_key: "total", alias: "合计", field_role: "MEASURE", field_type: "INTEGER" }] } });
  assert.deepEqual(custom.rows, [{ biz_id: "BIZ-001", total: 3 }, { biz_id: "BIZ-002", total: 3 }]);
  const ex = await post(u, "/rpt/datasets", { ...config, name: N("Excel数据集"), source_id: ctx.excel.source_id, table_name: "imported_data", filters: [], calc: [] });
  const ep = await post(u, "/rpt/datasets/" + ex.dataset_id + "/preview");
  assert.equal(ep.rows.length, 3);
  assert.equal((await ok(u, "POST", "/rpt/datasets/" + ex.dataset_id + "/export", {})).toString().trim().split(/\r?\n/).length, 4);
  await del(u, p, d);
  await del(u, "/rpt/datasets/" + ex.dataset_id, ex);
  await err(404, u, "GET", p);
  for (const r of [...ctx.rpt, ctx.excel]) await del(u, "/rpt/datasources/" + r.source_id, await g(u, "/rpt/datasources/" + r.source_id));
});

const debug = (u, mode = "USER", params = { biz_id: "BIZ-001", ci_id: "HOST000003" }) => post(u, "/gw/debug", { app_id: "GWAPP000001", api_id: "API-M10-012", mode, params });
test("10-01", "接口分级、个人申请、调用拒绝、审批授权、调用成功与收回", async () => {
  await put("admin01", "/gw/apis/level", { api_ids: ["API-M10-012"], perm_level: "APPLY" });
  await put("admin01", "/gw/apis/level", { api_ids: ["API-M10-013"], perm_level: "HIGH" });
  const body = { app_id: "GWAPP000001", subject_type: "APP_USER", reason: "值班期间查询所负责业务的主机信息", expire_days: 7,
    items: [{ api_id: "API-M10-012", biz_scope: ["BIZ-001"], allowed_methods: ["GET"] }] };
  const req = await post("ops01", "/gw/requests", body);
  assert.equal(req.status, "PENDING");
  await err(409, "ops01", "POST", "/gw/requests", body);
  const denied = await debug("ops01");
  assert.equal(denied.status, 403);
  const p = "/gw/requests/" + req.request_no;
  let detail = await g("admin01", p);
  await err(403, "ops01", "POST", p + "/approve", { row_version: detail.request.row_version, items: [{ api_id: "API-M10-012", decision: "APPROVED" }] });
  const approved = await post("admin01", p + "/approve", { row_version: detail.request.row_version, items: [{ api_id: "API-M10-012", decision: "APPROVED", comment: "同意" }] });
  assert.equal(approved.status, "APPROVED");
  const success = await debug("ops01");
  assert.equal(success.status, 200);
  assert.equal(success.body.items[0].ci_id, "HOST000003");
  assert.equal((await debug("ops01", "USER", { biz_id: "BIZ-002" })).status, 403);
  const grant = approved.grants[0];
  await post("admin01", "/gw/grants/" + grant.grant_id + "/revoke", { row_version: grant.row_version, reason: "值班结束" });
  assert.equal((await debug("ops01")).status, 403);

  const second = await post("ops01", "/gw/requests", body);
  const p2 = "/gw/requests/" + second.request_no;
  detail = await g("ops01", p2);
  assert.equal((await post("ops01", p2 + "/withdraw", { row_version: detail.request.row_version })).status, "WITHDRAWN");
  const third = await post("ops01", "/gw/requests", body);
  const p3 = "/gw/requests/" + third.request_no;
  detail = await g("admin01", p3);
  await err(422, "admin01", "POST", p3 + "/approve", { row_version: detail.request.row_version, items: [{ api_id: "API-M10-012", decision: "REJECTED" }] });
  assert.equal((await post("admin01", p3 + "/approve", { row_version: detail.request.row_version, items: [{ api_id: "API-M10-012", decision: "REJECTED", comment: "暂不需要" }] })).status, "REJECTED");
  await err(422, "ops01", "POST", "/gw/requests", { ...body, expire_days: 91, items: [{ api_id: "API-M10-013", biz_scope: "ALL", allowed_methods: ["GET"] }] });
  const self = await post("admin01", "/gw/requests", { ...body, subject_type: "APP", items: [{ api_id: "API-M10-029", biz_scope: "ALL", allowed_methods: ["GET"] }] });
  const ps = "/gw/requests/" + self.request_no;
  await err(403, "admin01", "POST", ps + "/approve", { row_version: 1, items: [{ api_id: "API-M10-029", decision: "APPROVED" }] });
  await post("admin01", ps + "/withdraw", { row_version: 1 });
});

test("10-02", "应用凭证签发、个人令牌、IP 访问控制与吊销", async () => {
  const app = await post("admin01", "/gw/apps", { app_name: N("验收应用"), owner_user_id: "admin01", member_ids: ["ops01"], biz_id: "BIZ-001" });
  const p = "/gw/apps/" + app.app_id;
  await err(403, "admin01", "POST", p + "/credentials", {});
  const cred = await post("sec01", p + "/credentials");
  const list = await g("sec01", p + "/credentials");
  assert(!JSON.stringify(list).includes(cred.secret));
  const batch = N("credential-test");
  const headers = { "X-App-Code": app.app_code, "X-App-Secret": cred.secret, "X-Test-Batch-Id": batch };
  const invoke = (h = headers) => call(null, "GET", "/gw/ping", undefined, { external: true, headers: h });
  assert.equal((await invoke()).status, 200);
  let a = await put("admin01", p + "/policy", { row_version: app.row_version, ip_allowlist: ["192.0.2.10"], rate_limit: 10, status: "ACTIVE" });
  assert.equal((await invoke()).status, 403);
  a = await put("admin01", p + "/policy", { row_version: a.row_version, ip_allowlist: [], rate_limit: 10, status: "DISABLED" });
  assert.equal((await invoke()).status, 403);
  a = await put("admin01", p + "/policy", { row_version: a.row_version, status: "ACTIVE" });
  const token = await post("ops01", p + "/tokens", { user_id: "ops01" });
  const th = { "X-User-Token": token.secret, "X-Test-Batch-Id": batch };
  assert.equal((await invoke(th)).status, 200);
  assert.equal((await invoke({ ...headers, ...th })).status, 400);
  await post("sec01", "/gw/credentials/" + cred.credential_id + "/revoke");
  await post("sec01", "/gw/credentials/" + token.credential_id + "/revoke");
  assert.equal((await invoke()).status, 401);
  assert.equal((await invoke(th)).status, 401);
});

test("10-06", "网关运行统计三维度一致、批次筛选与流水脱敏", async () => {
  const u = "sec01", batch = N("stats");
  const cred = await post(u, "/gw/apps/GWAPP000003/credentials");
  for (let i = 1; i <= 20; i++) {
    const r = await call(null, "GET", "/gw/acceptance?seq=" + i + "&token=hidden", undefined, { external: true, headers: { "X-App-Code": "gateway-check", "X-App-Secret": cred.secret, "X-Test-Batch-Id": batch } });
    assert.equal(r.status, i % 10 === 0 ? 500 : 200);
  }
  const q = "?" + new URLSearchParams({ from: new Date(Date.now() - 3600000).toISOString(), to: new Date(Date.now() + 1000).toISOString(), test_batch_id: batch });
  const summary = await g("admin01", "/gw/stats/summary" + q + "&dimension=COMPONENT");
  assert.equal(summary.total, 20); assert.equal(summary.errors, 2); assert.equal(summary.availability, .9);
  for (const dim of ["COMPONENT", "APP", "PATH"]) {
    const rows = await g("admin01", "/gw/stats/ranking" + q + "&dimension=" + dim);
    assert.equal(rows.reduce((a, r) => a + r.total, 0), 20);
  }
  const logs = await g("admin01", "/gw/access-logs?status=ERROR&test_batch_id=" + encodeURIComponent(batch));
  assert.equal(logs.total, 2);
  assert(logs.items.every(l => l.latency_ms >= 0 && l.params_masked.token === "******"));
  await err(422, "admin01", "GET", "/gw/stats/summary?dimension=BAD");
  await post("sec01", "/gw/credentials/" + cred.credential_id + "/revoke");
});

test("SEC", "未登录、角色越权与非法参数拦截", async () => {
  for (const p of ["/vis/datasources", "/vis/assets", "/vis/templates", "/rpt/datasets", "/rpt/datasources", "/gw/apis"]) await err(401, null, "GET", p);
  for (const p of ["/vis/datasources", "/vis/assets", "/vis/templates", "/rpt/datasets", "/rpt/datasources", "/gw/apis", "/gw/access-logs"]) await err(403, "guest01", "GET", p);
  await err(403, "ops01", "POST", "/vis/templates", { name: "越权模板" });
  await err(403, "admin01", "POST", "/rpt/datasets", {});
  await err(403, "ops01", "PUT", "/gw/apis/level", { api_ids: ["API-M10-012"], perm_level: "PUBLIC" });
  await err(422, "sec01", "POST", "/vis/datasources", { ...db, name: "" });
  await err(422, "sec01", "POST", "/vis/datasources", { ...db, name: N("端口错误"), port: 70000 });
  await err(422, "admin01", "GET", "/rpt/datasets?sort=unknown:asc");
  await err(422, "admin01", "POST", "/vis/templates", { name: N("越界模板"), widgets: [{ type: "TEXT", rect: { x: 1900, y: 0, w: 200, h: 100 } }] });
  await err(422, "admin01", "POST", "/vis/cockpits", { name: N("间隔错误"), items: [{ screen_id: "SC000001" }], layout: "SINGLE", interval_sec: 1, grants: [{ subject_type: "USER", subject_id: "admin01" }] });
  for (const p of ["/vis/query/preview", "/vis/query/widget-try", "/vis/query/export", "/vis/bindings"]) {
    const e = await err(422, "sec01", p === "/vis/bindings" ? "PUT" : "POST", p, { source_id: "VS000001", query: "DELETE FROM demo_alert", params: {}, owner_type: "TEMPLATE", owner_id: "VT000001", component_id: "none" });
    assert.equal(e.code, "READONLY_VIOLATION");
    const influx = await err(422, "sec01", p === "/vis/bindings" ? "PUT" : "POST", p, { source_id: "VS000003", query: 'from(bucket: "demobucket") |> range(start: -1h) |> to(bucket: "demobucket")', params: {} });
    assert.equal(influx.code, "READONLY_VIOLATION");
  }
  await err(422, "sec01", "POST", "/rpt/datasets", { name: N("非法查询"), source_id: "RS000001", folder_id: "RF000001", mode: "SQL", query: "SELECT 1; DROP TABLE demo_alert", fields: [{ field_key: "id" }] });
});

test("EPOCH", "写请求缺少请求编号或轮次返回 400，旧轮次返回 409，复位后恢复初始数据", async () => {
  const u = "admin01";
  const body = { name: N("轮次校验模板"), widgets: [] };
  const paths = ["/vis/templates", "/rpt/folders", "/gw/apps"];
  for (const p of paths) {
    await err(400, u, "POST", p, body, { headers: { "X-Request-Id": null } });
    await err(400, u, "POST", p, body, { headers: { "X-Reset-Epoch": null } });
    await err(409, u, "POST", p, body, { headers: { "X-Reset-Epoch": sessions[u].epoch - 1 } });
  }
  assert.equal((await g(u, "/vis/templates?keyword=" + encodeURIComponent(body.name))).total, 0);
  if (!process.argv.includes("--skip-reset")) {
    const r = await fetch(TARGET + "/api/v1/demo/login", { method: "POST", headers: { "Content-Type": "application/json", Cookie: sessions[u].cookie }, body: JSON.stringify({ username: "admin01", password: PASSWORD }) });
    assert.equal(r.status, 200);
    sessions[u].cookie += "; " + r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    const old = sessions[u].epoch;
    const res = await fetch(TARGET + "/api/v1/demo/reset", { method: "POST", headers: { "Content-Type": "application/json", Cookie: sessions[u].cookie, "X-Request-Id": crypto.randomUUID(), "X-Reset-Epoch": String(old) }, body: "{}" });
    assert.equal(res.status, 200);
    await login(u);
    assert.equal(sessions[u].epoch, old + 1);
    await err(409, u, "POST", "/vis/templates", body, { headers: { "X-Reset-Epoch": old } });
  }
});

console.log("P5 契约验收  目标：" + TARGET);
let failed = 0;
try {
  for (const u of ["admin01", "sec01", "ops01", "ops03", "desk01", "guest01"]) await login(u);
  for (const c of cases) {
    try { await c.run(); console.log("[通过] " + c.id + " " + c.name); }
    catch (e) { failed++; console.log("[失败] " + c.id + " " + c.name + " —— " + e.message); }
  }
} catch (e) { failed++; console.log("[失败] " + e.message); }
for (const [u, s] of Object.entries(sessions)) {
  try { await call(u, "POST", "/auth/logout", {}); } catch {}
}
console.log("结果：" + (cases.filter(() => true).length ? "" : "") + (cases.length - failed) + "/" + cases.length + " 通过");
process.exit(failed ? 1 : 0);
