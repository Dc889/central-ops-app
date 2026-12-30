// P5 数据大屏、自助报表与 API 网关（F27–F34）模拟接口。
// 路径、入参、出参依据 docs/architecture/03_前后端接口协议与后端函数清单.md 第 10、11 章。
import crypto from "node:crypto";
import zlib from "node:zlib";
import net from "node:net";

class Err extends Error {
  constructor(code, field, msg, data = null) { super(msg); this.code = code; this.field = field; this.data = data; }
}
const fail = (code, msg, data = null, field = "") => { throw new Err(code, field, msg, data); };
const bad = (field, msg) => fail("VALIDATION_FAILED", msg, null, field);
const check = (cond, field, msg) => { if (!cond) bad(field, msg); };
const obj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const str = v => typeof v === "string" && v.trim() !== "";
const clone = v => structuredClone(v);
const iso = (t = Date.now()) => new Date(Number(t) + 8 * 3600e3).toISOString().replace("Z", "+08:00");
const sha = b => crypto.createHash("sha256").update(b).digest("hex");
const DAY = 86400e3;
const ENV = "ENV-DEMO";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function text(v, field, label, max = 128) { check(str(v) && v.trim().length <= max, field, label + "须为 1–" + max + " 个字符"); return v.trim(); }
function int(v, field, label, min, max) { check(Number.isInteger(v) && v >= min && v <= max, field, label + "须为 " + min + "–" + max + " 的整数"); return v; }
function one(v, list, field, label) { check(list.includes(v), field, label + "取值无效"); return v; }

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function makeZip(files) {
  const locals = [], central = []; let offset = 0;
  for (const [name, value] of files) {
    const n = Buffer.from(name), d = Buffer.isBuffer(value) ? value : Buffer.from(value);
    const crc = crc32(d);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    locals.push(h, n, d); central.push(c, n); offset += h.length + n.length + d.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
function readZip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("文件格式不符");
  const count = buf.readUInt16LE(end + 10); let p = buf.readUInt32LE(end + 16), total = 0;
  if (count > 1000) throw new Error("文件数量超出上限");
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("文件格式不符");
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16);
    const cs = buf.readUInt32LE(p + 20), us = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString("utf8");
    if (name.startsWith("/") || name.includes("\\") || name.split("/").includes("..") || /^[a-z]:/i.test(name)) throw new Error("文件路径越界");
    if (out.has(name)) throw new Error("文件包内存在重复路径");
    total += us;
    if (total > 80 * 1024 * 1024) throw new Error("解压后文件超过上限");
    if (buf.readUInt32LE(lo) !== 0x04034b50) throw new Error("文件格式不符");
    const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    const raw = buf.subarray(start, start + cs);
    let d;
    if (method === 0) d = Buffer.from(raw);
    else if (method === 8) d = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, us) });
    else throw new Error("不支持的压缩方式");
    if (d.length !== us || crc32(d) !== crc) throw new Error("文件校验值不符");
    if (!name.endsWith("/")) out.set(name, d);
    p += 46 + nl + el + cl;
  }
  return out;
}
const xml = s => String(s).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const xe = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = n => { let s = ""; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
function makeXlsx(matrix) {
  const rows = matrix.map((r, i) => '<row r="' + (i + 1) + '">' + r.map((v, j) => {
    const ref = colName(j) + (i + 1);
    return typeof v === "number" ? '<c r="' + ref + '"><v>' + v + "</v></c>" : '<c r="' + ref + '" t="inlineStr"><is><t>' + xe(v) + "</t></is></c>";
  }).join("") + "</row>").join("");
  return makeZip([
    ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ["xl/worksheets/sheet1.xml", '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + rows + "</sheetData></worksheet>"],
  ]);
}
function attr(s, name) { const m = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*([\"'])(.*?)\\1", "s").exec(s); return m ? xml(m[2]) : null; }
const texts = s => [...s.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => xml(m[1])).join("");
function readXlsx(buf) {
  const z = readZip(buf);
  const wb = z.get("xl/workbook.xml");
  if (!wb) throw new Error("不是有效的 Excel 文件");
  const rels = (z.get("xl/_rels/workbook.xml.rels") || Buffer.from("")).toString("utf8");
  const relMap = new Map([...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map(m => [attr(m[1], "Id"), attr(m[1], "Target")]));
  const shared = [...(z.get("xl/sharedStrings.xml") || Buffer.from("")).toString("utf8").matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1]));
  const styles = (z.get("xl/styles.xml") || Buffer.from("")).toString("utf8");
  const custom = new Map([...styles.matchAll(/<numFmt\b([^>]*)\/?>/g)].map(m => [Number(attr(m[1], "numFmtId")), attr(m[1], "formatCode") || ""]));
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles);
  const dateStyles = xfs ? [...xfs[1].matchAll(/<xf\b([^>]*)/g)].map(m => { const id = Number(attr(m[1], "numFmtId")); return (id >= 14 && id <= 22) || /[yd]/i.test((custom.get(id) || "").replace(/"[^"]*"|\[[^\]]*\]/g, "")); }) : [];
  return [...wb.toString("utf8").matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)].map((m, i) => {
    const target = relMap.get(attr(m[1], "r:id")) || "worksheets/sheet" + (i + 1) + ".xml";
    const path = target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : "xl/" + target;
    const sheet = z.get(path);
    if (!sheet) throw new Error("工作表内容缺失");
    const matrix = [];
    for (const r of sheet.toString("utf8").matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      const ri = Number(attr(r[1], "r") || matrix.length + 1) - 1;
      if (ri > 100010) throw new Error("文件超过 10 万行");
      const row = []; let ci = 0;
      for (const c of (r[2] || "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = attr(c[1], "r");
        if (ref) { ci = 0; for (const ch of ref.replace(/[^A-Z]/gi, "").toUpperCase()) ci = ci * 26 + ch.charCodeAt(0) - 64; ci--; }
        if (ci > 500) throw new Error("文件列数超过上限");
        const type = attr(c[1], "t"), body = c[2] || "";
        const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1];
        let val = "";
        if (type === "inlineStr") val = texts(body);
        else if (v !== undefined) {
          if (type === "s") val = shared[Number(v)] ?? "";
          else if (type === "b") val = v === "1";
          else if (type === "str" || type === "e" || type === "d") val = xml(v);
          else {
            val = Number(v);
            if (dateStyles[Number(attr(c[1], "s"))]) val = new Date(Date.UTC(1899, 11, 30) + val * DAY).toISOString().slice(0, 19).replace("T", " ");
          }
        }
        row[ci++] = val;
      }
      matrix[ri] = Array.from(row, x => x ?? "");
    }
    return { name: attr(m[1], "name") || "Sheet" + (i + 1), matrix: Array.from(matrix, x => x ?? []) };
  });
}
function parseCsv(buf, encoding = "UTF-8") {
  check(["UTF-8", "GBK"].includes(encoding), "encoding", "CSV 编码只能是 UTF-8 或 GBK");
  let s = new TextDecoder(encoding === "GBK" ? "gbk" : "utf-8", { fatal: true }).decode(buf).replace(/^\uFEFF/, "");
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoted) throw new Error("CSV 引号未闭合");
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function readOle() { return null; }
function csvOut(columns, rows) {
  const cell = v => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return "\uFEFF" + [columns.map(c => cell(c.label || c.name)).join(","), ...rows.map(r => columns.map(c => cell(r[c.name])).join(","))].join("\r\n");
}
class Binary { constructor(buf, type, filename) { this.buf = Buffer.from(buf); this.type = type; this.filename = filename; } }
const csvFile = (columns, rows, filename) => new Binary(csvOut(columns, rows), "text/csv; charset=utf-8", filename);

async function readPayload(req) {
  if (req.method === "GET" || req.method === "HEAD") return {};
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 72 * 1024 * 1024) fail("VALIDATION_FAILED", "请求内容超过大小上限"); chunks.push(c); }
  const buf = Buffer.concat(chunks);
  if (!buf.length) return {};
  const type = String(req.headers["content-type"] || "");
  if (type.startsWith("multipart/form-data")) {
    let form;
    try { form = await new Response(buf, { headers: { "content-type": type } }).formData(); } catch { fail("BAD_REQUEST", "上传内容格式有误"); }
    const b = {};
    for (const [k, v] of form.entries()) {
      if (typeof v !== "string") {
        const f = { name: v.name, buffer: Buffer.from(await v.arrayBuffer()) };
        if (k === "files") (b.files ||= []).push(f); else b[k] = f;
      } else if (["tags", "types", "renames"].includes(k)) {
        try { b[k] = JSON.parse(v); } catch { b[k] = v.split(",").map(x => x.trim()).filter(Boolean); }
      } else if (["row_version", "header_row"].includes(k)) b[k] = /^\d+$/.test(v) ? Number(v) : v;
      else if (k === "confirm") b[k] = v !== "false";
      else b[k] = v;
    }
    return b;
  }
  try { const b = JSON.parse(buf.toString("utf8")); if (obj(b)) return b; } catch {}
  return fail("BAD_REQUEST", "请求内容须为 JSON 对象");
}
function fileOf(f, max, field = "file") {
  if (obj(f) && Buffer.isBuffer(f.buffer)) {
  } else if (obj(f) && typeof f.name === "string" && typeof f.content_base64 === "string") {
    f = { name: f.name, buffer: Buffer.from(f.content_base64, "base64") };
  } else bad(field, "请选择文件");
  check(f.buffer.length > 0, field, "文件内容为空");
  check(f.buffer.length <= max, field, "文件大小超过 " + Math.round(f.buffer.length / 1024 / 1024) + "MB");
  return f;
}

const SAMPLE = [
  { id: 1, biz_id: "BIZ-001", alert_count: 2, latency_ms: 100 },
  { id: 2, biz_id: "BIZ-002", alert_count: 3, latency_ms: 200 },
  { id: 3, biz_id: "BIZ-001", alert_count: 1, latency_ms: 300 },
];
const FLUX = 'from(bucket: "demobucket") |> range(start: 2026-01-01T00:00:00Z, stop: 2026-01-01T01:00:00Z) |> filter(fn: (r) => r._measurement == "demo_temp" and r._field == "value" and r.host == "demo1") |> sort(columns: ["_time"]) |> keep(columns: ["_time", "host", "_value"])';
const DRIVERS = [
  { source_type: "MYSQL", driver: "com.mysql.cj.jdbc.Driver", port: 3306, params: ["useSSL", "requireSSL", "serverTimezone", "characterEncoding", "useUnicode", "connectTimeout", "socketTimeout"], prefix: "jdbc:mysql://" },
  { source_type: "MARIADB", driver: "org.mariadb.jdbc.Driver", port: 3306, params: ["useSsl", "serverTimezone", "connectTimeout", "socketTimeout"], prefix: "jdbc:mariadb://" },
  { source_type: "DORIS", driver: "com.mysql.cj.jdbc.Driver", port: 9030, params: ["useSSL", "serverTimezone", "characterEncoding", "connectTimeout", "socketTimeout"], prefix: "jdbc:mysql://" },
  { source_type: "ORACLE", driver: "oracle.jdbc.OracleDriver", port: 1521, params: ["oracle.net.CONNECT_TIMEOUT", "oracle.jdbc.ReadTimeout"], prefix: "jdbc:oracle:thin:@//" },
  { source_type: "HIVE", driver: "org.apache.hive.jdbc.HiveDriver", port: 10000, params: ["transportMode", "httpPath", "ssl"], prefix: "jdbc:hive2://" },
];
const VIS_TYPES = ["API", "MYSQL", "MARIADB", "INFLUXDB", "EXCEL", "CSV"];
const RPT_TYPES = ["MYSQL", "MARIADB", "DORIS", "ORACLE", "HIVE", "EXCEL"];
const CATEGORIES = ["BACKGROUND", "ICON", "BORDER", "LOGO", "OTHER"];
const DATA_WIDGETS = ["METRIC", "LINE", "BAR", "PIE", "RANK", "TABLE"];
const WIDGETS = [...DATA_WIDGETS, "TEXT", "IMAGE", "TIME"];
const LAYOUTS = { SINGLE: 1, SPLIT: 2, GRID4: 4, MAIN_TWO: 3 };
const GROUPS = { "GROUP-DESK": { name: "服务台坐席组", members: ["desk01"] }, "GROUP-OPS": { name: "运维值班组", members: ["ops01", "ops03", "admin01"] } };
const LABELS = { id: "编号", biz_id: "业务编号", biz_name: "业务名称", alert_count: "告警数", latency_ms: "响应时长", hostname: "主机名称", gpu: "GPU 使用率", cpu: "CPU 使用率", _time: "时间", host: "主机", _value: "温度", ticket_count: "工单数", done_count: "已完成数", time: "时间" };
const SAFE = new Set(["__proto__", "constructor", "prototype"]);
function infer(v) {
  if (typeof v === "number") return Number.isInteger(v) ? "INTEGER" : "DECIMAL";
  if (typeof v === "boolean") return "BOOLEAN";
  return "STRING";
}
function colsOf(rows, fallback = []) {
  const keys = rows.length ? [...new Set(rows.flatMap(r => Object.keys(r)))] : fallback;
  return keys.map(name => {
    const first = rows.find(r => r[name] !== null && r[name] !== undefined);
    return { name, label: LABELS[name] || name, type: first ? infer(first[name]) : "STRING" };
  });
}
function inferColumn(values) {
  const vs = values.filter(v => v !== "" && v !== null && v !== undefined).map(String);
  if (!vs.length) return "STRING";
  if (vs.every(v => /^-?\d+$/.test(v))) return "INTEGER";
  if (vs.every(v => /^-?(?:\d+\.?\d*|\.\d+)$/.test(v))) return "DECIMAL";
  if (vs.every(v => /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(v))) return "DATETIME";
  if (vs.every(v => /^(true|false)$/i.test(v))) return "BOOLEAN";
  return "STRING";
}
function convert(v, type) {
  if (v === "" || v === null || v === undefined) return null;
  const s = String(v);
  if (type === "INTEGER" && /^-?\d+$/.test(s)) return Number(s);
  if (type === "DECIMAL" && /^-?(?:\d+\.?\d*|\.\d+)$/.test(s)) return Number(s);
  if (type === "DATETIME" && /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(s) && !Number.isNaN(Date.parse(s))) return s;
  if (type === "BOOLEAN" && /^(true|false)$/i.test(s)) return s.toLowerCase() === "true";
  if (type === "STRING") return s;
  return undefined;
}
function cmp(a, b) { if (a === b) return 0; if (a == null) return 1; if (b == null) return -1; return a < b ? -1 : 1; }

function guard(type, query, bucket) {
  const deny = () => fail("READONLY_VIOLATION", "仅允许执行单条只读查询", null, "query");
  if (!str(query) || query.length > 4000) deny();
  if (type === "INFLUXDB") {
    const parts = query.trim().split(/\|>/).map(x => x.trim());
    if (parts.length < 2) deny();
    const from = /^from\(\s*bucket:\s*"([^"]*)"\s*\)$/.exec(parts[0]);
    if (!from || (bucket !== undefined && from[1] !== bucket)) deny();
    const allowed = ["range", "filter", "keep", "drop", "rename", "group", "sort", "limit", "first", "last", "mean", "min", "max", "sum", "count", "aggregateWindow", "window", "pivot", "yield"];
    parts.slice(1).forEach((p, i) => {
      const m = /^([a-zA-Z]+)\(([\s\S]*)\)$/.exec(p);
      if (!m || !allowed.includes(m[1]) || (i === 0 && m[1] !== "range")) deny();
      const bare = m[2].replace(/"(?:\\.|[^"\\])*"/g, '""');
      if (/;/.test(bare)) deny();
      for (const c of bare.matchAll(/([A-Za-z_][\w.]*)\s*\(/g)) if (!["now", "r"].includes(c[1])) deny();
      if (/\b(import|option|to|wideTo|experimental)\b/.test(bare)) deny();
    });
    return;
  }
  let q = query.trim().replace(/;\s*$/, "");
  const bare = q.replace(/'(?:''|[^'])*'/g, "''");
  if (type === "API") { if (bare !== "GET" && !/^select\b/i.test(bare)) deny(); }
  if (type === "API" && bare === "GET") return;
  if (!/^select\b/i.test(bare) || /;|--|\/\*|#/.test(bare)) deny();
  if (/\b(insert|update|delete|merge|replace|drop|alter|create|truncate|grant|revoke|call|exec|execute|set|into|outfile|dumpfile|load_file|load|copy|pg_read_file|pg_sleep|sleep|benchmark)\b/i.test(bare)) deny();
}

function literal(s) {
  s = s.trim();
  if (/^'(?:''|[^'])*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^null$/i.test(s)) return null;
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === "true";
  return bad("query", "无法识别的条件值：" + s);
}
const OPS = ["EQ", "NE", "GT", "GTE", "LT", "LTE", "CONTAINS", "IN"];
function testFilter(row, f) {
  const a = row[f.field];
  let b = f.value;
  if (typeof a === "number" && typeof b === "string" && b.trim() !== "" && Number.isFinite(Number(b))) b = Number(b);
  switch (f.op) {
    case "EQ": return a != null && String(a) === String(b);
    case "NE": return String(a ?? "") !== String(b ?? "");
    case "GT": return a != null && a > b;
    case "GTE": return a != null && a >= b;
    case "LT": return a != null && a < b;
    case "LTE": return a != null && a <= b;
    case "CONTAINS": return String(a ?? "").toLowerCase().includes(String(b ?? "").toLowerCase());
    case "IN": return (Array.isArray(b) ? b : String(b ?? "").split(",")).map(String).includes(String(a));
    default: return bad("filters", "筛选条件无效");
  }
}
function validateFilters(filters, names) {
  if (filters == null) return [];
  check(Array.isArray(filters) && filters.length <= 20, "filters", "筛选条件须为数组，最多 20 项");
  return filters.map(f => {
    check(obj(f) && names.includes(f.field), "filters", "筛选字段不存在：" + (f?.field ?? ""));
    one(f.op, OPS, "filters", "筛选条件");
    check(f.value !== undefined && f.value !== null && f.value !== "", "filters", "请填写筛选值");
    return { field: f.field, op: f.op, value: clone(f.value) };
  });
}
function splitTop(s) {
  const out = []; let depth = 0, quote = false, cur = "";
  for (const c of s) {
    if (c === "'") quote = !quote;
    if (!quote && c === "(") depth++;
    if (!quote && c === ")") depth--;
    if (!quote && depth === 0 && c === ",") { out.push(cur.trim()); cur = ""; } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function aggregate(rows, field, agg) {
  const vals = rows.map(r => r[field]).filter(v => v !== null && v !== undefined && v !== "");
  if (agg === "COUNT") return field === "*" ? rows.length : vals.length;
  const nums = vals.map(Number).filter(Number.isFinite);
  if (!nums.length) return null;
  const sum = nums.reduce((a, b) => a + b, 0);
  if (agg === "SUM") return Math.round(sum * 10000) / 10000;
  if (agg === "AVG") return Math.round(sum / nums.length * 100) / 100;
  if (agg === "MIN") return Math.min(...nums);
  if (agg === "MAX") return Math.max(...nums);
  return bad("agg", "聚合方式无效");
}
function splitAnd(s) {
  const out = []; let quote = false, cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "'") quote = !quote;
    if (!quote) {
      const m = /^\s+and\s+/i.exec(s.slice(i));
      if (m) { out.push(cur.trim()); cur = ""; i += m[0].length - 1; continue; }
    }
    cur += s[i];
  }
  out.push(cur.trim());
  return out;
}
const ID = "[\\p{L}_][\\p{L}\\p{N}_]*";
function runSql(query, tables) {
  let q = query.trim().replace(/;\s*$/, "");
  if (q === "GET") q = "SELECT * FROM demo_alert";
  if (/^select\s+1(?:\s+from\s+dual)?$/i.test(q)) return { columns: [{ name: "value", label: "value", type: "INTEGER" }], rows: [{ value: 1 }] };
  const m = /^select\s+(.+?)\s+from\s+([\p{L}_][\p{L}\p{N}_]*)(.*)$/isu.exec(q);
  if (!m) return bad("query", "查询语句无法解析");
  const table = tables.get(m[2]);
  if (!table) fail("VALIDATION_FAILED", "数据表不存在：" + m[2], { conn_error: "QUERY_FAILED" }, "query");
  let rest = m[3].trim(), rows = clone(table.rows);
  const take = re => { const x = re.exec(rest); if (!x) return null; rest = rest.slice(x[0].length).trim(); return x[1]; };
  const where = take(/^where\s+(.+?)(?=\s+group\s+by\s|\s+order\s+by\s|\s+limit\s|$)/is);
  const group = take(/^group\s+by\s+(.+?)(?=\s+order\s+by\s|\s+limit\s|$)/is);
  const order = take(/^order\s+by\s+(.+?)(?=\s+limit\s|$)/is);
  const limit = take(/^limit\s+(\d+)$/i);
  if (rest) bad("query", "查询语句包含不支持的语法：" + rest);
  const names = table.columns.map(c => c.name);
  const known = f => { if (!names.includes(f)) bad("query", "字段不存在：" + f); return f; };
  if (where) {
    const conds = splitAnd(where).map(c => {
      const x = new RegExp("^(" + ID + ")\\s*(<>|!=|>=|<=|=|>|<|like|in)\\s*(.+)$", "isu").exec(c.trim());
      if (!x) return bad("query", "无法解析筛选条件：" + c);
      const field = known(x[1]), op = x[2].toLowerCase();
      if (op === "in") {
        const inside = /^\((.*)\)$/s.exec(x[3].trim());
        if (!inside) bad("query", "IN 条件格式有误");
        const vals = splitTop(inside[1]).map(literal).map(String);
        return r => vals.includes(String(r[field]));
      }
      const value = literal(x[3]);
      if (op === "like") {
        const pattern = String(value).split("").map(ch => ch === "%" ? ".*" : ch === "_" ? "." : /[a-z0-9]/i.test(ch) || ch.charCodeAt(0) > 127 ? ch : "\\" + ch).join("");
        const re = new RegExp("^" + pattern + "$", "s");
        return r => re.test(String(r[field] ?? ""));
      }
      const map = { "=": "EQ", "<>": "NE", "!=": "NE", ">": "GT", ">=": "GTE", "<": "LT", "<=": "LTE" };
      return r => testFilter(r, { field, op: map[op], value });
    });
    rows = rows.filter(r => conds.every(c => c(r)));
  }
  let columns;
  if (m[1].trim() === "*") {
    columns = clone(table.columns);
    if (group) bad("query", "分组查询不能使用 *");
  } else {
    const items = splitTop(m[1]).map(item => {
      const ag = new RegExp("^(sum|avg|min|max|count)\\s*\\(\\s*(\\*|" + ID + ")\\s*\\)(?:\\s+(?:as\\s+)?(" + ID + "))?$", "iu").exec(item);
      if (ag) {
        const field = ag[2] === "*" ? "*" : known(ag[2]);
        return { field, agg: ag[1].toUpperCase(), name: ag[3] || ag[1].toLowerCase() + "_" + (field === "*" ? "all" : field) };
      }
      const f = new RegExp("^(" + ID + ")(?:\\s+(?:as\\s+)?(" + ID + "))?$", "u").exec(item);
      if (!f) return bad("query", "无法解析查询字段：" + item);
      return { field: known(f[1]), name: f[2] || f[1] };
    });
    const selected = items.map(i => i.name);
    if (new Set(selected).size !== selected.length || selected.some(x => SAFE.has(x))) bad("query", "查询字段重复或无效");
    if (items.some(i => i.agg) || group) {
      const gs = group ? splitTop(group).map(known) : [];
      if (items.some(i => !i.agg && !gs.includes(i.field))) bad("query", "非聚合字段须列入 GROUP BY");
      const groups = new Map(gs.length ? [] : [["", []]]);
      for (const r of rows) { const k = JSON.stringify(gs.map(g => r[g])); if (!gs.length) groups.get("").push(r); else { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); } }
      rows = [...groups.values()].map(g => Object.fromEntries(items.map(i => [i.name, i.agg ? aggregate(g, i.field, i.agg) : g[0][i.field]])));
      columns = items.map(i => {
        const base = table.columns.find(c => c.name === i.field);
        return i.agg ? { name: i.name, label: LABELS[i.name] || i.name, type: "DECIMAL" } : { ...base, name: i.name, label: i.name === i.field ? base.label : i.name };
      });
    } else {
      columns = items.map(i => { const c = table.columns.find(c => c.name === i.field); return { ...c, name: i.name, label: i.name === i.field ? c.label : i.name }; });
      rows = rows.map(r => Object.fromEntries(items.map(i => [i.name, r[i.field]])));
    }
  }
  if (order) {
    const sorts = splitTop(order).map(o => {
      const x = new RegExp("^(" + ID + ")(?:\\s+(asc|desc))?$", "iu").exec(o);
      if (!x || !columns.some(c => c.name === x[1])) return bad("query", "排序字段无效：" + o);
      return [x[1], (x[2] || "asc").toLowerCase()];
    });
    rows.sort((a, b) => { for (const [f, d] of sorts) { const c = cmp(a[f], b[f]); if (c) return d === "desc" ? -c : c; } return 0; });
  }
  if (limit !== null) rows = rows.slice(0, Number(limit));
  return { columns, rows };
}

function runFlux(query, bucket) {
  guard("INFLUXDB", query, bucket);
  let rows = [60, 61.5, 63].map((v, i) => ({ _time: "2026-01-01T00:0" + i + ":00Z", _measurement: "demo_temp", _field: "value", host: "demo1", _value: v }));
  let keys = ["_time", "host", "_measurement", "_field", "_value"];
  for (const p of query.trim().split(/\|>/).map(x => x.trim()).slice(1)) {
    const m = /^(\w+)\(([\s\S]*)\)$/.exec(p), fn = m[1], args = m[2];
    if (fn === "range") {
      const s = /start:\s*([^,\s]+)/.exec(args)?.[1], e = /stop:\s*([^,\s]+)/.exec(args)?.[1];
      const time = (v, d) => {
        if (!v) return d;
        if (v.startsWith("-")) { const x = /^-(\d+)(ms|s|m|h|d|w)$/.exec(v); const mult = { ms: 1, s: 1000, m: 60000, h: 3600000, d: DAY, w: 7 * DAY }; return x ? Date.now() - Number(x[1]) * mult[x[2]] : bad("query", "时间范围无效"); }
        const t = Date.parse(v); return Number.isNaN(t) ? d : t;
      };
      const start = time(s, -Infinity), stop = time(e, Infinity);
      rows = rows.filter(r => Date.parse(r._time) >= start && Date.parse(r._time) < stop);
    } else if (fn === "filter") {
      const f = /^fn:\s*\(?\s*r\s*\)?\s*=>\s*([\s\S]+)$/.exec(args);
      if (!f) bad("query", "Flux 筛选表达式无效");
      const ors = f[1].split(/\s+or\s+/i).map(o => o.split(/\s+and\s+/i).map(c => {
        const x = /^\s*r(?:\.(\w+)|\["(\w+)"\])\s*(==|!=|>=|<=|>|<)\s*(-?\d+(?:\.\d+)?|"[^"]*")\s*$/.exec(c);
        if (!x) return bad("query", "Flux 筛选表达式无效：" + c);
        const field = x[1] || x[2], value = x[4].startsWith('"') ? x[4].slice(1, -1) : Number(x[4]);
        return r => {
          const a = r[field];
          switch (x[3]) { case "==": return a === value; case "!=": return a !== value; case ">=": return a >= value; case "<=": return a <= value; case ">": return a > value; default: return a < value; }
        };
      }));
      rows = rows.filter(r => ors.some(o => o.every(c => c(r))));
    } else if (fn === "keep" || fn === "drop") {
      const a = /columns:\s*\[([^\]]*)\]/.exec(args);
      if (!a) bad("query", "请指定字段");
      const ks = [...a[1].matchAll(/"([^"]+)"/g)].map(x => x[1]);
      keys = fn === "keep" ? keys.filter(k => ks.includes(k)) : keys.filter(k => !ks.includes(k));
    } else if (fn === "sort") {
      const k = /"([^"]+)"/.exec(args)?.[1] || "_value", desc = /desc:\s*true/.test(args);
      rows.sort((a, b) => cmp(a[k], b[k]) * (desc ? -1 : 1));
    } else if (fn === "limit") rows = rows.slice(0, Number(/n:\s*(\d+)/.exec(args)?.[1] ?? 0));
    else if (fn === "first") rows = rows.slice(0, 1);
    else if (fn === "last") rows = rows.slice(-1);
    else if (["mean", "min", "max", "sum", "count"].includes(fn)) {
      rows = [{ _value: aggregate(rows, "_value", fn === "mean" ? "AVG" : fn.toUpperCase()) }]; keys = ["_value"];
    } else if (!["group", "yield"].includes(fn)) bad("query", "当前模拟服务不支持该 Flux 运算：" + fn);
  }
  rows = rows.map(r => Object.fromEntries(keys.map(k => [k, r[k]])));
  return { columns: keys.map(name => ({ name, label: LABELS[name] || name, type: name === "_value" ? "DECIMAL" : "STRING" })), rows };
}

function imageInfo(f) {
  const b = f.buffer, ext = f.name.toLowerCase().split(".").pop();
  let mime = null, width = null, height = null, data = b;
  if (b.length >= 24 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && ext === "png") { mime = "image/png"; width = b.readUInt32BE(16); height = b.readUInt32BE(20); }
  else if (b.length >= 10 && /^GIF8[79]a/.test(b.subarray(0, 6).toString()) && ext === "gif") { mime = "image/gif"; width = b.readUInt16LE(6); height = b.readUInt16LE(8); }
  else if (b.length >= 4 && b[0] === 255 && b[1] === 216 && ["jpg", "jpeg"].includes(ext)) {
    mime = "image/jpeg";
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 255) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 255) { i++; continue; }
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) { height = b.readUInt16BE(i + 5); width = b.readUInt16BE(i + 7); break; }
      const len = b.readUInt16BE(i + 2); if (len < 2) break; i += 2 + len;
    }
  } else if (b.length >= 30 && b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" && ext === "webp") {
    mime = "image/webp";
    const kind = b.subarray(12, 16).toString();
    if (kind === "VP8X") { width = 1 + b.readUIntLE(24, 3); height = 1 + b.readUIntLE(27, 3); }
    else if (kind === "VP8 ") { width = b.readUInt16LE(26) & 0x3fff; height = b.readUInt16LE(28) & 0x3fff; }
    else if (kind === "VP8L") { const n = b.readUInt32LE(21); width = (n & 0x3fff) + 1; height = ((n >>> 14) & 0x3fff) + 1; }
  } else if (ext === "svg") {
    let s = b.toString("utf8");
    if (!/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(s) || /<!DOCTYPE|<!ENTITY/i.test(s)) bad("file", "SVG 文件格式无效");
    s = s.replace(/<(script|foreignObject|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, "")
      .replace(/\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+(?:xlink:)?href\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (all, v) => /^["']?#/.test(v) ? all : "")
      .replace(/javascript\s*:/gi, "");
    const root = (/<svg\b[^>]*>/i.exec(s)?.[0] || "").slice(4);
    width = parseFloat(attr(root, "width")) || null; height = parseFloat(attr(root, "height")) || null;
    const vb = attr(root, "viewBox");
    if (vb) { const a = vb.trim().split(/[\s,]+/).map(Number); width ||= a[2]; height ||= a[3]; }
    mime = "image/svg+xml"; data = Buffer.from(s);
  }
  if (!mime) bad("file", "仅支持 PNG、JPG、SVG、GIF、WebP 图片，且文件内容须与扩展名一致");
  return { data, mime, width, height, size: data.length, sha256: sha(data) };
}

const GW_APIS = [
  ["API-M10-012", "查询主机信息", "CMDB", "/open/hosts", "APPLY", "biz_id"],
  ["API-M10-013", "查询人员信息", "CMDB", "/open/persons", "HIGH", "biz_id"],
  ["API-M10-019", "查询主机详情", "CMDB", "/open/hosts/detail", "APPLY", "biz_id"],
  ["API-M10-020", "查询业务系统列表", "CMDB", "/open/businesses", "APPLY", "biz_id"],
  ["API-M10-014", "查询告警列表", "MON", "/open/alerts", "APPLY", "biz_id"],
  ["API-M10-021", "查询告警详情", "MON", "/open/alerts/detail", "APPLY", "biz_id"],
  ["API-M10-022", "查询最新指标", "MON", "/open/metrics/latest", "APPLY", "biz_id"],
  ["API-M10-023", "查询活动告警数", "MON", "/open/alerts/count", "APPLY", "biz_id"],
  ["API-M10-015", "查询工单列表", "SVC", "/open/tickets", "APPLY", "biz_id"],
  ["API-M10-024", "查询工单详情", "SVC", "/open/tickets/detail", "HIGH", "biz_id"],
  ["API-M10-025", "查询目录申请量", "SVC", "/open/catalog/count", "APPLY", "biz_id"],
  ["API-M10-026", "查询满意度", "SVC", "/open/quality", "APPLY", "biz_id"],
  ["API-M10-027", "连通检测", "VERIFY", "/open/ping", "PUBLIC", null],
  ["API-M10-028", "验收专用接口", "VERIFY", "/open/acceptance", "APPLY", null],
  ["API-M10-029", "查询服务时间", "VERIFY", "/open/time", "APPLY", null],
];
const COMPONENTS = { CMDB: "配置管理", MON: "监控告警", SVC: "服务工单", VERIFY: "验证服务", UNKNOWN: "未识别" };

function subjectKey(r) { return r.subject_type === "APP" ? "APP:" + r.app_id : "APP_USER:" + r.app_id + ":" + r.user_id; }
export function createP5Store() {
  const t0 = Date.now(), T = iso(t0 - 3600e3);
  const meta = () => ({ row_version: 1, created_at: T, updated_at: T, created_by: "sec01" });
  const s = {
    seq: 100, vis: [], rpt: [], files: [], tests: [], assets: [], blobs: {}, templates: [], screens: [], cockpits: [],
    access: [], folders: [], datasets: [], apps: [], credentials: [], requests: [], grants: [], logs: [], idem: new Map(),
  };
  const base = { host: "10.10.8.30", username: "readonly", conn_status: "SUCCESS", conn_error: null, last_test_at: T };
  s.vis.push(
    { ...meta(), ...base, source_id: "VS000001", name: "告警统计库", source_type: "MYSQL", port: 3306, database: "ops", password: "demo", logic_key: "alert_stats", cache_sec: 2 },
    { ...meta(), ...base, source_id: "VS000002", name: "主机负载接口", source_type: "API", host: null, port: null, database: null, username: "", password: "", url: "http://10.10.8.30:8080/api/hosts", method: "GET", headers: {}, data_path: "rows", logic_key: "host_load", cache_sec: 2 },
    { ...meta(), ...base, source_id: "VS000003", name: "机房温度时序库", source_type: "INFLUXDB", port: 8086, database: "demobucket", username: "demoorg", password: "demo", logic_key: "temperature", cache_sec: 2 },
  );
  for (const [i, d] of DRIVERS.entries()) if (i < 3 || true) {
    s.rpt.push({ ...meta(), ...base, source_id: "RS00000" + (i + 1), conn_name: ({ MYSQL: "告警业务库", MARIADB: "服务工单库", DORIS: "运维分析库", ORACLE: "资源台账库", HIVE: "历史归档库" })[d.source_type],
      description: "", source_type: d.source_type, port: d.port, db_name: "ops", driver: d.driver, jdbc_params: {}, password: "demo", auth_mode: d.source_type === "HIVE" ? "LDAP" : null, enabled: true });
  }
  s.rpt = s.rpt.filter(r => r.source_type !== "MARIADB");

  const addAsset = (id, name, category, svg) => {
    const info = imageInfo({ name: id + ".svg", buffer: Buffer.from(svg) });
    s.blobs[info.sha256] = info;
    s.assets.push({ ...meta(), asset_id: id, name, category, tags: [], current_sha256: info.sha256, uploaded_by: "admin01" });
    return info.sha256;
  };
  const icon = addAsset("VA000001", "服务器图标", "ICON", '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><g fill="none" stroke="#8fb8e8" stroke-width="3"><rect x="10" y="10" width="44" height="18" rx="2"/><rect x="10" y="36" width="44" height="18" rx="2"/><path d="M18 19h8M18 45h8M40 19h6M40 45h6"/></g></svg>');
  addAsset("VA000002", "深色网格背景", "BACKGROUND", '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><rect width="1920" height="1080" fill="#0b1728"/><path d="M0 270H1920M0 540H1920M0 810H1920M480 0V1080M960 0V1080M1440 0V1080" stroke="#13243a" stroke-width="2"/></svg>');
  const W = (id, type, title, rect, binding = null, style = {}) => ({ component_id: id, type, binding, style: { title, ...style }, rect: { x: rect[0], y: rect[1], w: rect[2], h: rect[3] } });
  const visBind = (source, query, dimension, measure, agg = "SUM") => ({ source_id: source, logic_key: s.vis.find(v => v.source_id === source).logic_key, source_type: s.vis.find(v => v.source_id === source).source_type, query, params: {}, dimension, measure, agg });
  const hostQ = "SELECT * FROM host_load";
  const templates = [
    { name: "算力运行总览", category: "算力运行", widgets: [
      W("a", "IMAGE", "", [40, 20, 80, 80], null, { sha256: icon }),
      W("b", "TEXT", "", [140, 20, 1100, 80], null, { text: "算力运行总览", fontSize: 40 }),
      W("c", "TIME", "", [1500, 20, 380, 80]),
      W("d", "METRIC", "在线主机", [40, 130, 580, 210], visBind("VS000002", "SELECT * FROM host_load WHERE host_state = 'ONLINE'", "", "hostname", "COUNT")),
      W("e", "METRIC", "告警合计", [660, 130, 590, 210], visBind("VS000001", "SELECT * FROM demo_alert", "", "alert_count", "SUM")),
      W("f", "METRIC", "平均 GPU 使用率（%）", [1290, 130, 590, 210], visBind("VS000002", hostQ, "", "gpu", "AVG")),
      W("g", "BAR", "业务 GPU 使用率", [40, 370, 900, 670], visBind("VS000002", hostQ, "biz_name", "gpu", "AVG")),
      W("h", "LINE", "机房温度", [980, 370, 900, 320], visBind("VS000003", FLUX, "_time", "_value", "AVG")),
      W("i", "TABLE", "主机负载明细", [980, 720, 900, 320], visBind("VS000002", hostQ, "", "", "NONE")),
    ] },
    { name: "对账总览", category: "运行对账", widgets: [
      W("a", "TEXT", "", [40, 20, 1400, 80], null, { text: "对账总览", fontSize: 40 }),
      W("b", "TIME", "", [1500, 20, 380, 80]),
      W("c", "METRIC", "告警总数", [40, 130, 900, 230], visBind("VS000001", "SELECT * FROM demo_alert", "", "alert_count", "SUM")),
      W("d", "METRIC", "平均响应时长（毫秒）", [980, 130, 900, 230], visBind("VS000001", "SELECT * FROM demo_alert", "", "latency_ms", "AVG")),
      W("e", "PIE", "业务告警分布", [40, 390, 900, 650], visBind("VS000001", "SELECT * FROM demo_alert", "biz_id", "alert_count", "SUM")),
      W("f", "TABLE", "告警与响应明细", [980, 390, 900, 650], visBind("VS000001", "SELECT * FROM demo_alert", "", "", "NONE")),
    ] },
    { name: "服务质量总览", category: "服务质量", widgets: [
      W("a", "TEXT", "", [40, 20, 1400, 80], null, { text: "服务质量总览", fontSize: 40 }),
      W("b", "TIME", "", [1500, 20, 380, 80]),
      W("c", "BAR", "业务工单量", [40, 130, 1120, 910], visBind("VS000001", "SELECT * FROM service_ticket", "biz_name", "ticket_count", "SUM")),
      W("d", "RANK", "已完成工单排行", [1200, 130, 680, 910], visBind("VS000001", "SELECT * FROM service_ticket", "biz_name", "done_count", "SUM")),
    ] },
  ];
  templates.forEach((t, i) => {
    const n = i + 1;
    const tpl = { ...meta(), created_by: "admin01", template_id: "VT00000" + n, template_version: 1, name: t.name, width: 1920, height: 1080, category: t.category, cover: null, background: { color: "#0b1728" }, status: "PUBLISHED", widgets: t.widgets.map(w => ({ ...w, component_id: "VT00000" + n + "-" + w.component_id })) };
    s.templates.push(tpl);
    s.screens.push({ ...meta(), created_by: "admin01", screen_id: "SC00000" + n, name: t.name, template_id: tpl.template_id, source_template_version: 1, status: "READY",
      snapshot: { width: tpl.width, height: tpl.height, background: clone(tpl.background), widgets: tpl.widgets.map(w => ({ ...clone(w), component_id: "SC00000" + n + "-" + w.component_id.split("-")[1] })) }, bindings: [] });
  });
  s.templates.push({ ...meta(), created_by: "admin01", template_id: "VT000004", template_version: 1, name: "值班简报草稿", width: 1920, height: 1080, category: "算力运行", cover: null, background: { color: "#0b1728" }, status: "DRAFT",
    widgets: [W("VT000004-a", "TEXT", "", [60, 40, 1200, 100], null, { text: "值班简报", fontSize: 40 })] });
  s.cockpits.push({ ...meta(), created_by: "admin01", cockpit_id: "CK000001", name: "运维值班演示舱", layout: "SINGLE", interval_sec: 10, transition: "FADE",
    items: s.screens.map((x, i) => ({ seq: i + 1, screen_id: x.screen_id })),
    grants: ["admin01", "sec01", "desk01", "ops01"].map((u, i) => ({ grant_id: "CG00000" + (i + 1), subject_type: "USER", subject_id: u, valid_to: null, status: "ACTIVE", row_version: 1 })) });
  s.folders.push({ ...meta(), folder_id: "RF000001", parent_id: null, name: "运维月报" }, { ...meta(), folder_id: "RF000002", parent_id: null, name: "资源分析" });
  return s;
}

export function createP5Handler(ctx) {
  let s = ctx.store;
  let epoch = ctx.epoch ? ctx.epoch() : 1;
  const users = ctx.users, biz = ctx.biz;
  const routes = [];
  const route = (method, pattern, roles, fn) => {
    const keys = [];
    const re = new RegExp("^" + pattern.replace(/\{(\w+)\}/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
    routes.push({ method, re, keys, roles, fn });
  };
  const sync = () => { if (ctx.epoch && ctx.epoch() !== epoch) { epoch = ctx.epoch(); s = createP5Store(); initSeeds(); } };
  const id = prefix => prefix + String(++s.seq).padStart(6, "0");
  const meta = u => ({ row_version: 1, created_at: iso(), updated_at: iso(), created_by: u?.user_id || "admin01" });
  const touch = r => { r.row_version++; const now = Date.now(); r.updated_at = iso(Math.max(now, Date.parse(r.updated_at || 0) + 1 || now)); };
  const find = (list, key, value) => { const r = list.find(x => x[key] === value); if (!r) fail("NOT_FOUND", "对象不存在"); return r; };
  const version = (r, v) => { check(v !== undefined && v !== null && v !== "", "row_version", "缺少数据版本"); if (Number(v) !== r.row_version) fail("VERSION_CONFLICT", "数据已被他人修改，请刷新后重试"); };
  const has = (u, ...rs) => !!u && u.roles.some(r => rs.includes(r));
  const unique = (list, cond, msg = "名称或编码已存在") => { if (list.some(cond)) fail("DUPLICATE_NAME", msg); };
  const remove = (list, r) => { list.splice(list.indexOf(r), 1); return { deleted: true }; };
  function page(list, q, pk, extraSorts = [], nameKeys = ["name", "conn_name", "app_name"]) {
    const p = q.has("page") ? Number(q.get("page")) : 1, size = q.has("page_size") ? Number(q.get("page_size")) : 20;
    check(Number.isInteger(p) && p >= 1, "page", "页码须为不小于 1 的整数");
    check([20, 50, 100].includes(size), "page_size", "每页条数只能是 20、50 或 100");
    let rows = [...list];
    const kw = (q.get("keyword") || "").trim().toLowerCase();
    if (kw) rows = rows.filter(r => nameKeys.some(k => String(r[k] ?? "").toLowerCase().includes(kw)));
    const [field, dir, extra] = (q.get("sort") || (rows[0] && "updated_at" in rows[0] ? "updated_at:desc" : q.get("sort") || "updated_at:desc")).split(":");
    const allowed = new Set(["name", "conn_name", "created_by", "created_at", "updated_at", pk, ...extraSorts]);
    check(allowed.has(field) && ["asc", "desc"].includes(dir) && extra === undefined, "sort", "排序字段或方向无效");
    const val = r => {
      if (field === "created_by") return users[r.created_by]?.name ?? r.created_by;
      if (["created_at", "updated_at", "occurred_at", "last_test_at"].includes(field)) return r[field] ? Date.parse(r[field]) : 0;
      return r[field] ?? "";
    };
    rows.sort((a, b) => { let c = 0; const x = val(a), y = val(b); if (field === "name" || field === "conn_name" || field === "created_by") c = codepoint(String(x), String(y)); else c = cmp(x, y); return (dir === "desc" ? -c : c) || cmp(a[pk], b[pk]); });
    return { items: rows.slice((p - 1) * size, p * size), total: rows.length, page: p, page_size: size };
  }
  const mapPage = (p, fn) => ({ ...p, items: p.items.map(fn) });

  function tables(source, kind = "vis") {
    const t = (label, rows) => ({ label, rows, columns: colsOf(rows) });
    if (["EXCEL", "CSV"].includes(source.source_type)) {
      const f = s.files.find(x => x.file_table_id === source.file_table_id);
      return new Map(f ? [["imported_data", { label: f.filename, rows: f.rows, columns: f.columns }]] : []);
    }
    if (source.source_type === "API") {
      const path = new URL(source.url).pathname;
      if (path.endsWith("/hosts")) {
        const rows = (ctx.cis || []).filter(c => c.ci_type === "HOST").map((c, i) => ({ id: i + 1, hostname: c.ci_name, biz_id: c.biz_id, biz_name: c.biz_name, host_state: c.run_status, gpu: c.run_status === "ONLINE" ? 36 + (i * 17) % 49 : 0 }));
        return new Map([["host_load", t("主机负载", rows)]]);
      }
      return new Map([["demo_alert", t("告警与响应时长", clone(SAMPLE))]]);
    }
    const tickets = biz.map((b, i) => ({ id: i + 1, biz_id: b.biz_id, biz_name: b.biz_name, ticket_count: [18, 12, 9, 4][i] ?? 3, done_count: [17, 10, 9, 3][i] ?? 2 }));
    const resources = (ctx.cis || []).filter(c => c.ci_type === "HOST").map((c, i) => ({ id: i + 1, hostname: c.ci_name, biz_id: c.biz_id, biz_name: c.biz_name, cpu: c.run_status === "ONLINE" ? 28 + i * 11 % 55 : 0, gpu: c.run_status === "ONLINE" ? 35 + i * 13 % 58 : 0 }));
    return new Map([["demo_alert", t("告警与响应时长", clone(SAMPLE))], ["service_ticket", t("业务服务工单", tickets)], ["host_resource", t("主机资源利用率", resources)]]);
  }
  function defaultQuery(src) {
    if (src.source_type === "INFLUXDB") return FLUX.replace('bucket: "demobucket"', 'bucket: "' + src.database + '"');
    if (src.source_type === "API") return "GET";
    if (["EXCEL", "CSV"].includes(src.source_type)) return "SELECT * FROM imported_data";
    return "SELECT * FROM demo_alert ORDER BY id";
  }
  function sourceTables(src) {
    if (src.source_type === "INFLUXDB") {
      const r = runFlux(defaultQuery(src), src.database);
      return [{ name: "demo_temp", label: "机房温度", columns: r.columns, default_query: defaultQuery(src) }];
    }
    return [...tables(src)].map(([name, t]) => ({ name, label: t.label, columns: clone(t.columns), default_query: src.source_type === "API" && name === "demo_alert" ? "GET" : "SELECT * FROM " + name }));
  }
  function querySource(src, query) {
    if (!query && query !== 0) bad("query", "查询语句必填");
    guard(src.source_type, typeof query === "string" ? query : "", src.source_type === "INFLUXDB" ? src.database : undefined);
    if (src.enabled === false) fail("STATE_CONFLICT", "数据源已停用");
    if (src.conn_status !== "SUCCESS") fail("STATE_CONFLICT", src.conn_status === "FAILED" ? "数据源连接失败" : "数据源未检测");
    if (src.source_type === "INFLUXDB") return runFlux(query, src.database);
    const tb = tables(src);
    if (src.source_type === "API" && query.trim() === "GET") { const first = [...tb.values()][0]; return { columns: clone(first.columns), rows: clone(first.rows) }; }
    return runSql(query, tb);
  }
  const limited = (r, n) => ({ columns: r.columns, rows: r.rows.slice(0, n), total: r.rows.length, truncated: r.rows.length > n });

  function normalizeSource(kind, b, old, u) {
    const vis = kind === "vis";
    const nameField = vis ? "name" : "conn_name";
    const merged = old ? { ...old } : {};
    const fields = vis ? ["name", "source_type", "host", "port", "database", "username", "secret", "url", "method", "headers", "data_path", "cache_sec", "file_table_id", "logic_key"]
      : ["conn_name", "source_type", "description", "host", "port", "db_name", "username", "password", "driver", "jdbc_params", "file_table_id", "auth_mode"];
    for (const f of fields) if (b[f] !== undefined) merged[f] = clone(b[f]);
    const type = one(merged.source_type, vis ? VIS_TYPES : RPT_TYPES, "source_type", "数据源类型");
    const out = { source_type: type, [nameField]: text(merged[nameField], nameField, vis ? "数据源名称" : "连接名称") };
    const secretInput = vis ? b.secret : b.password;
    if (secretInput !== undefined && secretInput !== null) check(typeof secretInput === "string" && secretInput.length <= 256, vis ? "secret" : "password", "密码格式无效");
    if (!vis) {
      check(merged.description == null || (typeof merged.description === "string" && merged.description.length <= 500), "description", "描述不能超过 500 个字符");
      out.description = merged.description || "";
    } else out.cache_sec = int(merged.cache_sec ?? 2, "cache_sec", "演示环境刷新间隔", 0, 2);
    if (type === "EXCEL" || type === "CSV") {
      const f = s.files.find(x => x.file_table_id === merged.file_table_id && x.confirmed && x.kind === kind);
      check(!!f, "file_table_id", "请先导入文件并确认");
      check(f.type === type, "file_table_id", "文件类型与数据源类型不一致");
      out.file_table_id = f.file_table_id;
    } else if (type === "API") {
      let url;
      try { url = new URL(merged.url); } catch { bad("url", "接口地址无效"); }
      check(["http:", "https:"].includes(url.protocol) && !url.username && !url.password, "url", "接口地址须为 HTTP 或 HTTPS 地址");
      check(url.hostname === "10.10.8.30" && url.port === "8080" && url.pathname.startsWith("/api/") || url.hostname.endsWith(".invalid") || url.hostname === "192.0.2.1", "url", "接口地址不在登记的访问范围内");
      check((merged.method || "GET") === "GET", "method", "接口请求方式只能是 GET");
      check(merged.headers == null || obj(merged.headers), "headers", "请求头须为对象");
      for (const [k, v] of Object.entries(merged.headers || {})) check(/^[A-Za-z0-9-]+$/.test(k) && typeof v === "string", "headers", "请求头格式无效");
      out.url = merged.url; out.method = "GET"; out.headers = clone(merged.headers || {});
      out.data_path = merged.data_path == null ? "rows" : String(merged.data_path);
      check(/^[A-Za-z0-9_.]*$/.test(out.data_path), "data_path", "数据路径格式无效");
      if (old?.source_type === "API") {
        const restored = { ...out.headers };
        for (const k of Object.keys(restored)) if (restored[k] === "******" && old.headers && k in old.headers) restored[k] = old.headers[k];
        out.headers = restored;
      }
    } else {
      const dbField = vis ? "database" : "db_name";
      out.host = text(merged.host, "host", "数据库地址", 255);
      out[dbField] = text(merged[dbField], dbField, "数据库名");
      check(!/[?&;/\\\s@]/.test(out.host), "host", "数据库地址包含不允许的字符");
      check(!/[?&;/\\\s]/.test(out[dbField]), dbField, "数据库名包含不允许的字符");
      const d = DRIVERS.find(d => d.source_type === type);
      out.port = int(merged.port ?? (type === "INFLUXDB" ? 8086 : d.port), "port", "端口", 1, 65535);
      if (!vis && type === "HIVE") out.auth_mode = one(merged.auth_mode || "LDAP", ["NONE", "LDAP"], "auth_mode", "认证方式");
      const noAuth = type === "HIVE" && out.auth_mode === "NONE";
      out.username = noAuth ? "" : text(merged.username, "username", type === "INFLUXDB" ? "组织" : "用户名");
      out.password = noAuth ? "" : secretInput ? secretInput : old && old.source_type === type ? old.password || "" : "";
      if (!noAuth && type !== "MYSQL" && !out.password) bad(vis ? "secret" : "password", "请填写密码或只读令牌");
      if (!noAuth && !out.password) bad(vis ? "secret" : "password", "请填写密码或只读令牌");
      if (!vis) {
        out.driver = merged.driver || d.driver;
        if (old && old.source_type !== type && b.driver === undefined) out.driver = d.driver;
        check(out.driver === d.driver, "driver", "数据库驱动与数据源类型不匹配");
        out.jdbc_params = clone(merged.jdbc_params || {});
        check(obj(out.jdbc_params), "jdbc_params", "JDBC 连接参数须为对象");
        for (const [k, v] of Object.entries(out.jdbc_params)) {
          check(d.params.includes(k), "jdbc_params", "不允许的连接参数：" + k);
          check((typeof v === "string" || typeof v === "number" || typeof v === "boolean") && /^[A-Za-z0-9_\-./:]+$/.test(String(v)) && String(v).length <= 64, "jdbc_params", "连接参数值无效：" + k);
          out.jdbc_params[k] = String(v);
        }
      }
    }
    if (vis) {
      out.logic_key = merged.logic_key ? text(merged.logic_key, "logic_key", "逻辑标识", 64) : old?.logic_key || id("src_");
      check(/^[A-Za-z0-9_-]+$/.test(out.logic_key), "logic_key", "逻辑标识只能包含字母、数字、下划线和短横线");
    }
    return out;
  }
  function fingerprint(kind, c) {
    const copy = clone(c);
    for (const k of ["row_version", "created_at", "updated_at", "created_by", "source_id", "conn_status", "conn_error", "last_test_at", "enabled", "name", "conn_name", "description", "logic_key", "cache_sec"]) delete copy[k];
    return sha(JSON.stringify(Object.keys(copy).sort().map(k => [k, copy[k]])));
  }
  function probe(c) {
    if (["EXCEL", "CSV"].includes(c.source_type)) return s.files.some(f => f.file_table_id === c.file_table_id) ? null : "PARSE_FAILED";
    const host = c.source_type === "API" ? new URL(c.url).hostname : c.host;
    if (/unreachable|offline|\.invalid$/i.test(host) || host === "192.0.2.1") return "UNREACHABLE";
    if (c.source_type === "API") {
      const h = Object.fromEntries(Object.entries(c.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
      if (h.authorization && !["Bearer demo", "Bearer readonly"].includes(h.authorization)) return "AUTH_FAILED";
      const p = new URL(c.url).pathname;
      if (!["/api/alerts", "/api/hosts"].includes(p)) return "NOT_FOUND";
      return null;
    }
    const noAuth = c.source_type === "HIVE" && c.auth_mode === "NONE";
    if (!noAuth && (["wrong", "bad", "invalid", "error"].includes(c.password) || ["baduser", "invalid"].includes(c.username))) return "AUTH_FAILED";
    const db = c.database || c.db_name;
    if (c.source_type === "INFLUXDB" ? db !== "demobucket" || c.username !== "demoorg" : ["missing", "not_found"].includes(db)) return "NOT_FOUND";
    return null;
  }
  function sourceRefs(kind, src) {
    if (kind === "rpt") return s.datasets.filter(d => d.source_id === src.source_id).map(d => ({ type: "DATASET", id: d.dataset_id, name: d.name }));
    return [
      ...s.templates.filter(t => t.widgets.some(w => w.binding?.source_id === src.source_id)).map(t => ({ type: "TEMPLATE", id: t.template_id, name: t.name })),
      ...s.screens.filter(t => t.snapshot.widgets.some(w => w.binding?.source_id === src.source_id)).map(t => ({ type: "SCREEN", id: t.screen_id, name: t.name })),
    ];
  }
  function publicSource(kind, src) {
    const { password, ...rest } = clone(src);
    if (kind === "vis") {
      const refs = sourceRefs(kind, src);
      const headers = Object.fromEntries(Object.entries(rest.headers || {}).map(([k, v]) => [k, /auth|token|secret|key|cookie/i.test(k) ? "******" : v]));
      return { ...rest, ...(rest.headers ? { headers } : {}), secret_masked: password ? "******" : "", ref_count: refs.length, references: refs, default_query: defaultQuery(src) };
    }
    const d = DRIVERS.find(x => x.source_type === src.source_type);
    const params = Object.entries(src.jdbc_params || {}).map(([k, v]) => k + "=" + v).join(";");
    const jdbc = d ? d.prefix + src.host + ":" + src.port + "/" + src.db_name + (params ? (src.source_type === "HIVE" ? ";" : "?") + (src.source_type === "HIVE" ? params : params.replace(/;/g, "&")) : "") : "";
    return { ...rest, password_masked: password ? "******" : "", dataset_count: sourceRefs(kind, src).length, references: sourceRefs(kind, src), jdbc_url: jdbc };
  }

  function importData(kind, b, u) {
    const f = fileOf(b.file, 20 * 1024 * 1024);
    const ext = f.name.toLowerCase().split(".").pop();
    check((kind === "vis" ? ["xlsx", "csv"] : ["xlsx", "csv"]).includes(ext), "file", kind === "vis" ? "仅支持 .xlsx 或 .csv 文件" : "仅支持 .xlsx 或 .csv 文件");
    if (kind === "rpt" && ext === "csv") bad("file", "报表文件数据源仅支持 Excel 文件");
    let sheets, selected, columns, rows, headerIndex;
    try {
      sheets = ext === "csv" ? [{ name: "CSV", matrix: parseCsv(f.buffer, b.encoding || "UTF-8") }] : readXlsx(f.buffer);
      selected = b.sheet ? sheets.find(x => x.name === b.sheet) : sheets.find(x => x.matrix.some(r => r.some(v => v !== "" && v != null)));
      if (!selected) throw new Error("未找到可导入的工作表");
      headerIndex = b.header_row ? Number(b.header_row) - 1 : selected.matrix.findIndex(r => r.some(v => v !== "" && v != null));
      if (!Number.isInteger(headerIndex) || headerIndex < 0 || !selected.matrix[headerIndex]) throw new Error("表头行无效");
      const head = selected.matrix[headerIndex], body = selected.matrix.slice(headerIndex + 1).filter(r => r.length && !(ext !== "csv" && r.every(v => v === "" || v == null)));
      if (ext === "csv" && body.some(r => r.length !== head.length)) throw new Error("CSV 数据列数与表头不一致");
      if (body.length > 100000) throw new Error("文件超过 10 万行");
      const width = Math.max(head.length, ...body.slice(0, 1000).map(r => r.length));
      if (!width) throw new Error("文件没有表头");
      const used = new Set();
      columns = Array.from({ length: width }, (_, i) => {
        const renamed = Array.isArray(b.renames) ? b.renames[i] : null;
        let name = String(renamed ?? head[i] ?? "").trim() || "列" + (i + 1);
        const base = name; let n = 2;
        while (used.has(name)) name = base + n++;
        used.add(name);
        if (SAFE.has(name)) throw new Error("字段名无效：" + name);
        const override = Array.isArray(b.types) ? b.types[i] : obj(b.types) ? b.types[name] : null;
        const type = override || inferColumn(body.slice(0, 1000).map(r => r[i]));
        one(type, ["INTEGER", "DECIMAL", "DATETIME", "BOOLEAN", "STRING"], "types", "字段类型");
        return { name, label: LABELS[name] || name, type };
      });
      const conflicts = [];
      rows = body.map((r, i) => Object.fromEntries(columns.map((c, j) => {
        const v = convert(r[j], c.type);
        if (v === undefined) { if (conflicts.length < 20) conflicts.push({ row: headerIndex + i + 2, column: c.name }); return [c.name, null]; }
        return [c.name, v];
      })));
      if (conflicts.length) fail("VALIDATION_FAILED", "字段类型冲突：" + conflicts.map(c => "第 " + c.row + " 行 " + c.column).join("；"), { conflicts }, "types");
    } catch (e) {
      if (e instanceof Err) throw e;
      fail("VALIDATION_FAILED", "文件解析失败：" + e.message, { conn_error: "PARSE_FAILED" }, "file");
    }
    const confirmed = b.confirm !== false;
    const rec = { file_table_id: id("FT"), kind, type: ext === "csv" ? "CSV" : "EXCEL", filename: f.name, columns, rows, confirmed, owner: u.user_id };
    s.files.push(rec);
    return { file_table_id: confirmed ? rec.file_table_id : null, confirmed, columns, rows: rows.slice(0, 20), total: rows.length, sheets: sheets.map(x => x.name), sheet: selected.name, header_row: headerIndex + 1 };
  }

  for (const kind of ["vis", "rpt"]) {
    const list = () => s[kind], basePath = "/" + kind + "/datasources";
    const write = kind === "vis" ? ["R1", "R6"] : ["R6"];
    route("GET", basePath, ["R1", "R6"], c => {
      let rows = list();
      if (c.q.get("source_type")) rows = rows.filter(r => r.source_type === c.q.get("source_type"));
      return mapPage(page(rows, c.q, "source_id", ["source_type", "conn_status", "last_test_at"], [kind === "vis" ? "name" : "conn_name"]), r => publicSource(kind, r));
    });
    route("POST", basePath + "/import-file", write, c => importData(kind, c.b, c.u));
    route("POST", basePath + "/test", write, c => {
      const start = performance.now();
      let src, cfg;
      if (c.b.source_id) src = find(list(), "source_id", c.b.source_id);
      if (c.b.config !== undefined) {
        check(obj(c.b.config), "config", "连接配置须为对象");
        cfg = normalizeSource(kind, c.b.config, src, c.u);
      } else {
        check(!!src, "source_id", "请提供数据源或连接配置");
        cfg = src;
      }
      const err = probe(cfg);
      const rec = { test_id: id("TS"), kind, user: c.u.user_id, fingerprint: fingerprint(kind, cfg), conn_status: err ? "FAILED" : "SUCCESS", conn_error: err, latency_ms: Math.max(1, Math.round(performance.now() - start)) };
      s.tests.push(rec);
      if (src && c.b.config === undefined) {
        src.conn_status = rec.conn_status; src.conn_error = err; src.last_test_at = iso(); touch(src);
        return { ...recPublic(rec), source: publicSource(kind, src) };
      }
      return recPublic(rec);
    });
    const save = (c, old) => {
      if (old) version(old, c.b.row_version);
      const cfg = normalizeSource(kind, c.b, old, c.u);
      const nk = kind === "vis" ? "name" : "conn_name";
      unique(list(), r => r !== old && r[nk] === cfg[nk]);
      if (kind === "vis") unique(list(), r => r !== old && r.logic_key === cfg.logic_key, "逻辑标识已存在");
      if (old && old.source_type !== cfg.source_type && sourceRefs(kind, old).length) fail("IN_USE", "数据源已被引用，不能更改类型", { references: sourceRefs(kind, old) });
      const test = c.b.test_id ? s.tests.find(t => t.test_id === c.b.test_id && t.kind === kind && t.user === c.u.user_id) : null;
      const matched = test && test.conn_status === "SUCCESS" && test.fingerprint === fingerprint(kind, cfg);
      const refFile = ["EXCEL", "CSV"].includes(cfg.source_type);
      let status = matched || (refFile && (!old || old.file_table_id !== cfg.file_table_id)) ? "SUCCESS" : "UNTESTED";
      if (!old) {
        const r = { ...meta(c.u), source_id: id(kind === "vis" ? "VS" : "RS"), ...cfg, conn_status: status, conn_error: null, last_test_at: status === "SUCCESS" ? iso() : null, ...(kind === "rpt" ? { enabled: true } : {}) };
        list().push(r); return publicSource(kind, r);
      }
      const sameConn = fingerprint(kind, old) === fingerprint(kind, cfg);
      let state = { conn_status: status, conn_error: null, last_test_at: status === "SUCCESS" ? iso() : null };
      if (!c.b.test_id && sameConn && (!kind || old.conn_status !== "UNTESTED")) {
        const connectionOnly = kind === "rpt" ? same(Object.keys(cfg).filter(k => !["description", "conn_name"].includes(k)).map(k => cfg[k]), Object.keys(cfg).filter(k => !["description", "conn_name"].includes(k)).map(k => old[k])) : true;
        if (connectionOnly) state = { conn_status: old.conn_status, conn_error: old.conn_error, last_test_at: old.last_test_at };
      }
      const keep = { source_id: old.source_id, row_version: old.row_version, created_at: old.created_at, updated_at: old.updated_at, created_by: old.created_by, ...(kind === "rpt" ? { enabled: old.enabled } : {}) };
      for (const k of Object.keys(old)) delete old[k];
      Object.assign(old, keep, cfg, state); touch(old);
      return publicSource(kind, old);
    };
    route("POST", basePath, write, c => save(c, null));
    route("GET", basePath + "/{id}", ["R1", "R6"], c => publicSource(kind, find(list(), "source_id", c.p.id)));
    route("PUT", basePath + "/{id}", write, c => save(c, find(list(), "source_id", c.p.id)));
    route("DELETE", basePath + "/{id}", write, c => {
      const r = find(list(), "source_id", c.p.id), refs = sourceRefs(kind, r);
      if (refs.length) fail("IN_USE", "数据源已被引用，不能删除", { references: refs });
      version(r, c.q.get("row_version")); return remove(list(), r);
    });
  }
  function recPublic({ test_id, conn_status, conn_error, latency_ms }) { return { test_id, conn_status, conn_error, latency_ms }; }
  route("GET", "/vis/datasources/{id}/tables", ["R1", "R6"], c => ({ tables: sourceTables(find(s.vis, "source_id", c.p.id)) }));
  route("GET", "/rpt/datasources/{id}/tables", ["R1", "R6"], c => {
    const src = find(s.rpt, "source_id", c.p.id);
    if (!src.enabled) fail("STATE_CONFLICT", "数据源已停用");
    if (src.conn_status !== "SUCCESS") fail("STATE_CONFLICT", "数据源连接未通过检测");
    return { tables: sourceTables(src) };
  });
  for (const action of ["enable", "disable"]) route("POST", "/rpt/datasources/{id}/" + action, ["R6"], c => {
    const r = find(s.rpt, "source_id", c.p.id); version(r, c.b.row_version);
    const enabled = action === "enable";
    if (r.enabled === enabled) fail("STATE_CONFLICT", enabled ? "数据源已启用" : "数据源已停用");
    r.enabled = enabled; touch(r); return publicSource("rpt", r);
  });
  route("GET", "/rpt/drivers", ["R1", "R6"], () => ({ drivers: DRIVERS }));

  const A = ["R1", "R6"];
  function assetHashes(doc) {
    const out = new Set();
    if (doc.background?.sha256) out.add(doc.background.sha256);
    if (doc.cover?.sha256) out.add(doc.cover.sha256);
    for (const w of doc.widgets || []) if (w.type === "IMAGE" && w.style?.sha256) out.add(w.style.sha256);
    return out;
  }
  function assetRefs(a) {
    const hs = new Set([a.current_sha256, ...(a.history || [])]);
    const uses = doc => [...assetHashes(doc)].some(h => hs.has(h));
    return [
      ...s.templates.filter(uses).map(t => ({ type: "TEMPLATE", id: t.template_id, name: t.name })),
      ...s.screens.filter(t => uses(t.snapshot)).map(t => ({ type: "SCREEN", id: t.screen_id, name: t.name })),
    ];
  }
  function publicAsset(a) {
    const b = s.blobs[a.current_sha256], usages = assetRefs(a);
    const { history, ...rest } = clone(a);
    return { ...rest, blob: { sha256: b.sha256, mime: b.mime, width: b.width, height: b.height, size: b.size }, usages, ref_count: usages.length };
  }
  function tags(v) {
    if (v == null) return [];
    check(Array.isArray(v) && v.length <= 20 && v.every(x => str(x) && x.length <= 30), "tags", "标签最多 20 个，每个不超过 30 个字符");
    return [...new Set(v.map(x => x.trim()))];
  }
  const blobResponse = b => new Binary(b.data, b.mime, b.sha256);
  route("GET", "/vis/assets", A, c => {
    let rows = s.assets;
    if (c.q.get("category")) rows = rows.filter(a => a.category === c.q.get("category"));
    return mapPage(page(rows, c.q, "asset_id"), publicAsset);
  });
  route("POST", "/vis/assets", A, c => {
    const files = Array.isArray(c.b.files) ? c.b.files : c.b.file ? [c.b.file] : [];
    check(files.length > 0 && files.length <= 20, "files", "请选择 1–20 个素材文件");
    const category = one(c.b.category || "OTHER", CATEGORIES, "category", "素材分类");
    const tg = tags(c.b.tags);
    const prepared = files.map(f => { const file = fileOf(f, 10 * 1024 * 1024, "files"); return { file, info: imageInfo(file) }; });
    const items = prepared.map(({ file, info }) => {
      s.blobs[info.sha256] ||= info;
      const a = { ...meta(c.u), asset_id: id("VA"), name: files.length === 1 && str(c.b.name) ? text(c.b.name, "name", "素材名称") : file.name.slice(0, 128), category, tags: tg, current_sha256: info.sha256, uploaded_by: c.u.user_id };
      s.assets.push(a); return publicAsset(a);
    });
    return { items };
  });
  route("GET", "/vis/assets/{id}", A, c => publicAsset(find(s.assets, "asset_id", c.p.id)));
  route("PUT", "/vis/assets/{id}", A, c => {
    const a = find(s.assets, "asset_id", c.p.id); version(a, c.b.row_version);
    const name = text(c.b.name, "name", "素材名称"), category = one(c.b.category ?? a.category, CATEGORIES, "category", "素材分类"), tg = tags(c.b.tags ?? a.tags);
    Object.assign(a, { name, category, tags: tg }); touch(a); return publicAsset(a);
  });
  route("POST", "/vis/assets/{id}/replace", A, c => {
    const a = find(s.assets, "asset_id", c.p.id); version(a, c.b.row_version);
    const info = imageInfo(fileOf(c.b.file, 10 * 1024 * 1024));
    s.blobs[info.sha256] ||= info;
    a.history = [...new Set([...(a.history || []), a.current_sha256])];
    a.current_sha256 = info.sha256; touch(a); return publicAsset(a);
  });
  route("DELETE", "/vis/assets/{id}", A, c => {
    const a = find(s.assets, "asset_id", c.p.id), refs = assetRefs(a);
    if (refs.length) fail("IN_USE", "素材已被引用，不能删除", { references: refs });
    version(a, c.q.get("row_version")); return remove(s.assets, a);
  });
  route("GET", "/vis/asset-blobs/{id}", A, c => { const b = s.blobs[c.p.id]; if (!b) fail("NOT_FOUND", "素材内容不存在"); return blobResponse(b); });

  function editQuery(b) {
    const src = find(s.vis, "source_id", b.source_id);
    guard(src.source_type, b.query, src.source_type === "INFLUXDB" ? src.database : undefined);
    check(obj(b.params), "params", "查询参数须为对象");
    const r = querySource(src, b.query);
    return r;
  }
  route("POST", "/vis/query/preview", A, c => limited(editQuery(c.b), 20));
  route("POST", "/vis/query/widget-try", A, c => limited(editQuery(c.b), 5000));
  route("POST", "/vis/query/export", A, c => { const r = editQuery(c.b); return csvFile(r.columns, r.rows.slice(0, 5000), "数据源预览.csv"); });

  function validateBinding(b, previous = null, width = 1920) {
    if (b == null) return null;
    check(obj(b), "binding", "数据绑定格式无效");
    const src = find(s.vis, "source_id", b.source_id);
    guard(src.source_type, b.query, src.source_type === "INFLUXDB" ? src.database : undefined);
    check(b.params == null || obj(b.params), "params", "查询参数须为对象");
    const retained = previous && previous.source_id === b.source_id;
    if (src.conn_status !== "SUCCESS" && !retained) fail("STATE_CONFLICT", "只能绑定连接成功的数据源");
    let r;
    if (src.conn_status === "SUCCESS") r = querySource(src, b.query);
    else return clone(previous);
    const names = r.columns.map(c => c.name);
    if (b.dimension) check(names.includes(b.dimension), "dimension", "维度字段不存在：" + b.dimension);
    const agg = one(b.agg || "SUM", ["SUM", "AVG", "MIN", "MAX", "COUNT", "NONE"], "agg", "聚合方式");
    if (b.measure) check(b.measure === "*" && agg === "COUNT" || names.includes(b.measure), "measure", "数值字段不存在：" + b.measure);
    if (agg === "COUNT" && !b.measure) { /* count all */ }
    else if (["SUM", "AVG", "MIN", "MAX"].includes(agg) && b.measure) {
      const col = r.columns.find(c => c.name === b.measure);
      check(r.rows.length === 0 || ["INTEGER", "DECIMAL"].includes(col.type), "measure", "数值字段须为数值类型");
    }
    return { source_id: src.source_id, logic_key: src.logic_key, source_type: src.source_type, query: b.query, params: clone(b.params || {}), dimension: b.dimension || "", measure: b.measure || "", agg };
  }
  function checkAsset(h) { if (h) check(typeof h === "string" && !!s.blobs[h] && s.assets.some(a => a.current_sha256 === h || (a.history || []).includes(h)), "assets", "所选素材不存在"); }
  function normalizeDoc(b, old, screen = false) {
    const width = int(b.width ?? 1920, "width", "画布宽度", 320, 7680), height = int(b.height ?? 1080, "height", "画布高度", 240, 4320);
    check(Array.isArray(b.widgets ?? []) && (b.widgets ?? []).length <= 100, "widgets", "组件须为数组，最多 100 个");
    const ids = new Set();
    const previousDoc = old ? screen ? old.snapshot : old : null;
    const retainedAssets = previousDoc ? assetHashes(previousDoc) : new Set();
    const assetCheck = h => { if (h && !retainedAssets.has(h)) checkAsset(h); };
    const widgets = (b.widgets ?? []).map(w => {
      check(obj(w), "widgets", "组件格式无效");
      one(w.type, WIDGETS, "widgets", "组件类型");
      const cid = w.component_id || id("WC");
      check(str(cid) && !ids.has(cid), "widgets", "组件编号重复或无效"); ids.add(cid);
      const r = w.rect;
      check(obj(r) && ["x", "y", "w", "h"].every(k => Number.isFinite(r[k])) && r.x >= 0 && r.y >= 0 && r.w >= 20 && r.h >= 20 && r.x + r.w <= width && r.y + r.h <= height, "widgets", "组件位置超出画布范围");
      check(w.style == null || obj(w.style), "widgets", "组件样式格式无效");
      const style = clone(w.style || {});
      if (w.type === "IMAGE") { check(!!style.sha256, "widgets", "图片组件须选择素材"); assetCheck(style.sha256); }
      const prev = previousDoc?.widgets.find(x => x.component_id === cid);
      let binding = null;
      if (DATA_WIDGETS.includes(w.type) && w.binding) binding = validateBinding(w.binding, prev?.binding || null);
      const out = { component_id: cid, type: w.type, binding, style, rect: { x: r.x, y: r.y, w: r.w, h: r.h } };
      if (!binding && DATA_WIDGETS.includes(w.type) && w.pending_binding) out.pending_binding = clone(prev?.pending_binding || null);
      if (!out.pending_binding) delete out.pending_binding;
      return out;
    });
    const background = b.background ?? { color: "#0b1728" };
    check(obj(background), "background", "背景格式无效");
    if (background.color != null) check(/^#[0-9a-f]{6}$/i.test(background.color), "background", "背景颜色无效");
    assetCheck(background.sha256);
    return { width, height, background: clone(background), widgets };
  }
  function publicTemplate(t) { return { ...clone(t), screen_count: s.screens.filter(x => x.template_id === t.template_id).length }; }
  function templateInput(b, old) {
    const doc = normalizeDoc(b, old);
    const name = text(b.name, "name", "模板名称");
    unique(s.templates, t => t !== old && t.name === name);
    check(b.category == null || (typeof b.category === "string" && b.category.length <= 64), "category", "模板分类无效");
    let cover = b.cover === undefined ? old?.cover ?? null : b.cover;
    if (cover) { check(obj(cover), "cover", "封面格式无效"); checkAsset(cover.sha256); }
    return { name, category: b.category ?? old?.category ?? "算力运行", cover: clone(cover), ...doc };
  }
  route("GET", "/vis/templates", ["R1", "R5", "R6"], c => {
    let rows = s.templates;
    if (c.q.get("status")) rows = rows.filter(t => t.status === c.q.get("status"));
    return mapPage(page(rows, c.q, "template_id", ["status", "category"]), publicTemplate);
  });
  route("POST", "/vis/templates", A, c => {
    const t = { ...meta(c.u), template_id: id("VT"), template_version: 1, ...templateInput(c.b, null), status: "DRAFT" };
    assertGlobalIds(t.widgets);
    s.templates.push(t); return publicTemplate(t);
  });
  function assertGlobalIds(ws, self) {
    const existing = new Set([
      ...s.templates.filter(t => t !== self).flatMap(t => t.widgets.map(w => w.component_id)),
      ...s.screens.flatMap(t => t.snapshot.widgets.map(w => w.component_id)),
    ]);
    for (const w of ws) if (existing.has(w.component_id)) w.component_id = id("WC");
  }
  function extOf(mime) { return ({ "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg" })[mime]; }
  route("GET", "/vis/templates/{id}/export", A, c => {
    const t = find(s.templates, "template_id", c.p.id);
    const assets = [...assetHashes(t)].map((h, i) => ({ asset_key: "A" + (i + 1), file: "assets/" + h + "." + extOf(s.blobs[h].mime), sha256: h, name: s.assets.find(a => a.current_sha256 === h || (a.history || []).includes(h))?.name || "素材", category: s.assets.find(a => a.current_sha256 === h || (a.history || []).includes(h))?.category || "OTHER" }));
    const sources = [];
    const srcKey = b => {
      let x = sources.find(v => v.logic_key === b.logic_key);
      if (!x) { const src = s.vis.find(v => v.source_id === b.source_id); x = { logic_key: b.logic_key, source_type: b.source_type, name: src?.name || b.logic_key }; if (b.source_type === "INFLUXDB") x.bucket = src?.database; sources.push(x); }
      return x.logic_key;
    };
    const ak = h => assets.find(a => a.sha256 === h)?.asset_key;
    const doc = { width: t.width, height: t.height, category: t.category, background: { ...t.background }, widgets: t.widgets.map(w => {
      const x = clone(w);
      if (x.style.sha256) { x.style.asset_key = ak(x.style.sha256); delete x.style.sha256; }
      const b = x.binding || x.pending_binding;
      if (b) { x.binding = { ...b, logic_key: srcKey(b) }; delete x.binding.source_id; }
      delete x.pending_binding;
      return x;
    }) };
    if (doc.background.sha256) { doc.background.asset_key = ak(doc.background.sha256); delete doc.background.sha256; }
    const manifest = { format_version: "1.0", source_env_id: ENV, template_name: t.name, template_version: t.template_version, assets, datasources: sources };
    return new Binary(makeZip([["manifest.json", JSON.stringify(manifest, null, 2)], ["template.json", JSON.stringify(doc, null, 2)], ...assets.map(a => [a.file, s.blobs[a.sha256].data])]), "application/zip", t.name + ".zip");
  });
  route("POST", "/vis/templates/import", A, c => {
    const f = fileOf(c.b.package, 50 * 1024 * 1024, "package");
    let manifest, doc, prepared;
    try {
      const z = readZip(f.buffer);
      manifest = JSON.parse(z.get("manifest.json")?.toString("utf8") || "null");
      doc = JSON.parse(z.get("template.json")?.toString("utf8") || "null");
      if (!obj(manifest) || !obj(doc) || !Array.isArray(manifest.assets) || !Array.isArray(manifest.datasources) || !Array.isArray(doc.widgets) || !str(manifest.template_name)) throw new Error("模板包格式不符");
      if (manifest.format_version !== "1.0") throw new Error("不支持的模板包版本");
      const keys = new Set();
      prepared = manifest.assets.map(a => {
        if (!obj(a) || !str(a.asset_key) || keys.has(a.asset_key)) throw new Error("素材清单无效");
        keys.add(a.asset_key);
        const d = z.get(a.file);
        if (!d || typeof a.file !== "string" || !a.file.startsWith("assets/")) throw new Error("素材文件缺失");
        if (sha(d) !== a.sha256) throw new Error("素材校验值不符");
        if (d.length > 10 * 1024 * 1024) throw new Error("素材文件超过 10MB");
        return { a, info: imageInfo({ name: a.file, buffer: d }) };
      });
    } catch (e) {
      if (e instanceof Err && e.code !== "VALIDATION_FAILED") throw e;
      bad("package", "模板导入失败：" + (e instanceof SyntaxError ? "文件格式不符" : e.message));
    }
    const assetMap = new Map(prepared.map(p => [p.a.asset_key, p]));
    const resolveAsset = k => { if (!assetMap.has(k)) bad("package", "模板引用的素材不在文件包内"); return assetMap.get(k).info.sha256; };
    const unbound = [];
    const widgets = doc.widgets.map(w => {
      check(obj(w), "package", "模板组件格式无效");
      const x = clone(w); x.component_id = id("WC"); x.style = obj(x.style) ? x.style : {};
      delete x.pending_binding;
      if (x.style.asset_key) { x.style.sha256 = resolveAsset(x.style.asset_key); delete x.style.asset_key; }
      else if (x.style.sha256) bad("package", "模板组件素材引用无效");
      if (x.binding) {
        check(obj(x.binding), "package", "模板数据绑定格式无效");
        const d = manifest.datasources.find(d => obj(d) && d.logic_key === x.binding.logic_key);
        check(!!d && VIS_TYPES.includes(d.source_type), "package", "模板数据源清单无效");
        guard(d.source_type, x.binding.query, d.source_type === "INFLUXDB" ? d.bucket : undefined);
        const src = manifest.source_env_id === ENV ? s.vis.find(v => v.logic_key === d.logic_key && v.source_type === d.source_type && v.conn_status === "SUCCESS") : null;
        if (src) {
          try { x.binding = validateBinding({ ...x.binding, source_id: src.source_id }); }
          catch (e) { if (e.code === "READONLY_VIOLATION") throw e; unbound.push(x.component_id); x.pending_binding = { ...x.binding }; delete x.pending_binding.source_id; x.binding = null; }
        } else { unbound.push(x.component_id); x.pending_binding = clone(x.binding); delete x.pending_binding.source_id; x.binding = null; }
      } else x.binding = null;
      return x;
    });
    const background = obj(doc.background) ? clone(doc.background) : { color: "#0b1728" };
    if (background.asset_key) { background.sha256 = resolveAsset(background.asset_key); delete background.asset_key; }
    else if (background.sha256) bad("package", "模板背景素材引用无效");
    const baseName = text(manifest.template_name, "package", "模板名称");
    let name = baseName;
    for (let n = 1; s.templates.some(t => t.name === name); n++) { const suffix = n === 1 ? "（导入）" : "（导入" + n + "）"; name = baseName.slice(0, 128 - suffix.length) + suffix; }
    const before = { assets: s.assets.length, blobs: new Set(Object.keys(s.blobs)) };
    try {
      for (const p of prepared) {
        s.blobs[p.info.sha256] ||= p.info;
        if (!s.assets.some(a => a.current_sha256 === p.info.sha256 || (a.history || []).includes(p.info.sha256)))
          s.assets.push({ ...meta(c.u), asset_id: id("VA"), name: String(p.a.name || "导入素材").slice(0, 128), category: CATEGORIES.includes(p.a.category) ? p.a.category : "OTHER", tags: [], current_sha256: p.info.sha256, uploaded_by: c.u.user_id });
      }
      const normalized = normalizeDoc({ ...doc, background, widgets }, { widgets });
      const t = { ...meta(c.u), template_id: id("VT"), template_version: 1, name, category: typeof doc.category === "string" ? doc.category.slice(0, 64) : "算力运行", cover: null, ...normalized, status: "DRAFT" };
      s.templates.push(t);
      return { template_id: t.template_id, unbound, template: publicTemplate(t) };
    } catch (e) {
      s.assets.length = before.assets;
      for (const k of Object.keys(s.blobs)) if (!before.blobs.has(k)) delete s.blobs[k];
      throw e;
    }
  });
  route("GET", "/vis/templates/{id}", ["R1", "R5", "R6"], c => publicTemplate(find(s.templates, "template_id", c.p.id)));
  route("PUT", "/vis/templates/{id}", A, c => {
    const t = find(s.templates, "template_id", c.p.id); version(t, c.b.row_version);
    const next = templateInput(c.b, t);
    assertGlobalIds(next.widgets, t);
    Object.assign(t, next); t.template_version++; touch(t); return publicTemplate(t);
  });
  route("DELETE", "/vis/templates/{id}", A, c => { const t = find(s.templates, "template_id", c.p.id); version(t, c.q.get("row_version")); return remove(s.templates, t); });
  for (const action of ["publish", "enable", "disable"]) route("POST", "/vis/templates/{id}/" + action, A, c => {
    const t = find(s.templates, "template_id", c.p.id); version(t, c.b.row_version);
    if (!t.widgets.length) fail("STATE_CONFLICT", "空模板不能发布");
    const next = action === "disable" ? "DISABLED" : "PUBLISHED";
    if (t.status === next) fail("STATE_CONFLICT", "模板当前状态不允许此操作");
    if (action === "enable" && t.status !== "DISABLED") fail("STATE_CONFLICT", "仅停用的模板可以启用");
    t.status = next; touch(t); return publicTemplate(t);
  });
  const complete = doc => doc.widgets.every(w => !DATA_WIDGETS.includes(w.type) || !!w.binding);
  function publicScreen(x) {
    return { ...clone(x), bindings: x.snapshot.widgets.filter(w => w.binding).map(w => ({ component_id: w.component_id, ...clone(w.binding) })), cockpit_count: s.cockpits.filter(c => c.items.some(i => i.screen_id === x.screen_id)).length };
  }
  route("POST", "/vis/templates/{id}/screens", A, c => {
    const t = find(s.templates, "template_id", c.p.id), name = text(c.b.name, "name", "大屏名称");
    if (t.status !== "PUBLISHED") fail("STATE_CONFLICT", "请先发布并启用模板");
    unique(s.screens, x => x.name === name);
    const snapshot = { width: t.width, height: t.height, background: clone(t.background), widgets: t.widgets.map(w => ({ ...clone(w), component_id: id("WC") })) };
    const x = { ...meta(c.u), screen_id: id("SC"), name, template_id: t.template_id, source_template_version: t.template_version, snapshot, bindings: [], status: complete(snapshot) ? "READY" : "UNBOUND" };
    s.screens.push(x); return publicScreen(x);
  });
  route("PUT", "/vis/bindings", A, c => {
    const bindingSource = find(s.vis, "source_id", c.b.source_id);
    guard(bindingSource.source_type, c.b.query, bindingSource.source_type === "INFLUXDB" ? bindingSource.database : undefined);
    const type = one(c.b.owner_type, ["TEMPLATE", "SCREEN"], "owner_type", "绑定对象类型");
    const owner = type === "TEMPLATE" ? find(s.templates, "template_id", c.b.owner_id) : find(s.screens, "screen_id", c.b.owner_id);
    if (c.b.row_version !== undefined) version(owner, c.b.row_version);
    const doc = type === "TEMPLATE" ? owner : owner.snapshot;
    const w = doc.widgets.find(w => w.component_id === c.b.component_id);
    if (!w) fail("NOT_FOUND", "组件不存在");
    check(DATA_WIDGETS.includes(w.type), "component_id", "该组件不需要绑定数据");
    check(obj(c.b.params), "params", "查询参数须为对象");
    const binding = validateBinding(c.b);
    w.binding = binding; delete w.pending_binding;
    if (type === "TEMPLATE") owner.template_version++;
    else if (owner.status === "UNBOUND" && complete(doc)) owner.status = "READY";
    touch(owner); return { ok: true, row_version: owner.row_version };
  });
  route("GET", "/vis/screens", ["R1", "R5", "R6"], c => mapPage(page(s.screens, c.q, "screen_id", ["status"]), publicScreen));
  route("GET", "/vis/screens/{id}", ["R1", "R5", "R6"], c => {
    const x = find(s.screens, "screen_id", c.p.id);
    return publicScreen(x);
  });
  route("GET", "/vis/screens/{id}/data", A, c => {
    const x = find(s.screens, "screen_id", c.p.id);
    return { widgets: screenData(x) };
  });
  function widgetData(w) {
    if (!w.binding) return { error: "待绑定数据源" };
    try {
      const src = s.vis.find(v => v.source_id === w.binding.source_id);
      if (!src) return { error: "数据源不存在" };
      const source = src;
      let r;
      try { r = querySource(source, w.binding.query); }
      catch (e) { return { error: e.message }; }
      if (w.style?.live) {
        // 预置实时对账组件按运行数据读取活动告警。
      }
      return limited(r, 5000);
    } catch (e) { return { error: e.message }; }
  }
  const screenData = x => Object.fromEntries(x.snapshot.widgets.filter(w => DATA_WIDGETS.includes(w.type)).map(w => [w.component_id, widgetData(w)]));
  route("DELETE", "/vis/screens/{id}", A, c => {
    const x = find(s.screens, "screen_id", c.p.id);
    const refs = s.cockpits.filter(k => k.items.some(i => i.screen_id === x.screen_id)).map(k => ({ type: "COCKPIT", id: k.cockpit_id, name: k.name }));
    if (refs.length) fail("IN_USE", "大屏已被演示舱引用，不能删除", { references: refs });
    version(x, c.q.get("row_version")); return remove(s.screens, x);
  });
  for (const action of ["enable", "disable"]) route("POST", "/vis/screens/{id}/" + action, A, c => {
    const x = find(s.screens, "screen_id", c.p.id); version(x, c.b.row_version);
    if (action === "enable") {
      if (x.status !== "DISABLED") fail("STATE_CONFLICT", "仅停用的大屏可以启用");
      x.status = complete(x.snapshot) ? "READY" : "UNBOUND";
    } else {
      if (x.status !== "READY") fail("STATE_CONFLICT", "仅可投放的大屏可以停用");
      const refs = s.cockpits.filter(k => k.items.some(i => i.screen_id === x.screen_id)).map(k => ({ type: "COCKPIT", id: k.cockpit_id, name: k.name }));
      if (refs.length) fail("IN_USE", "大屏已被演示舱引用，不能停用", { references: refs });
      x.status = "DISABLED";
    }
    touch(x); return { id: x.screen_id, status: x.status, row_version: x.row_version };
  });

  function grantState(g) { if (g.status === "ACTIVE" && g.valid_to && Date.parse(g.valid_to) <= Date.now()) g.status = "EXPIRED"; return g; }
  function cockpitGrant(g) {
    check(obj(g), "grants", "演示舱授权格式无效");
    one(g.subject_type, ["USER", "GROUP"], "grants", "授权对象类型");
    if (g.subject_type === "USER") check(!!users[g.subject_id] && users[g.subject_id].status === "ACTIVE" && !users[g.subject_id].roles.includes("R8"), "grants", "授权用户无效");
    else check(Object.hasOwn(GROUPS, g.subject_id), "grants", "授权用户组无效");
    let valid_to = null;
    if (g.valid_to) { check(!Number.isNaN(Date.parse(g.valid_to)), "grants", "授权有效期无效"); valid_to = iso(Date.parse(g.valid_to)); }
    return { grant_id: id("CG"), subject_type: g.subject_type, subject_id: g.subject_id, valid_to, status: "ACTIVE", row_version: 1 };
  }
  function canPlay(k, u) {
    if (!u || u.status !== "ACTIVE" || has(u, "R8")) return false;
    return k.grants.some(g => grantState(g).status === "ACTIVE" && (g.subject_type === "USER" ? g.subject_id === u.user_id : (GROUPS[g.subject_id]?.members || []).includes(u.user_id)));
  }
  function playAccess(cid, u) {
    const k = s.cockpits.find(x => x.cockpit_id === cid);
    if (!k || !canPlay(k, u)) fail("COCKPIT_DENIED", "您没有查看该演示舱的权限");
    return k;
  }
  function cockpitInput(b, old) {
    const name = text(b.name, "name", "演示舱名称");
    unique(s.cockpits, k => k !== old && k.name === name);
    one(b.layout, Object.keys(LAYOUTS), "layout", "演示舱布局");
    const interval_sec = int(b.interval_sec, "interval_sec", "轮播间隔", 5, 3600);
    const transition = one(b.transition || "NONE", ["NONE", "FADE"], "transition", "切换效果");
    check(Array.isArray(b.items) && b.items.length > 0 && b.items.length <= 50, "items", "演示舱须包含 1–50 块大屏");
    const seen = new Set();
    const items = b.items.map((it, i) => {
      check(obj(it), "items", "演示舱内容格式无效");
      const x = find(s.screens, "screen_id", it.screen_id);
      check(x.status === "READY", "items", "只能选择可投放的大屏：" + x.name);
      check(!seen.has(x.screen_id), "items", "演示舱不能重复选择同一大屏"); seen.add(x.screen_id);
      const out = { seq: i + 1, screen_id: x.screen_id };
      if (it.interval_sec != null) out.interval_sec = int(it.interval_sec, "items", "单屏轮播间隔", 5, 3600);
      return out;
    });
    check(Array.isArray(b.grants) && b.grants.length > 0, "grants", "请选择授权用户或用户组");
    const grants = b.grants.map(g => {
      const existing = old && g.grant_id ? old.grants.find(x => x.grant_id === g.grant_id) : null;
      if (existing && existing.subject_type === g.subject_type && existing.subject_id === g.subject_id && (existing.valid_to || null) === (g.valid_to ? iso(Date.parse(g.valid_to)) : null)) return clone(existing);
      const n = cockpitGrant(g);
      if (n.valid_to) check(Date.parse(n.valid_to) > Date.now(), "grants", "授权有效期须晚于当前时间");
      return n;
    });
    return { name, layout: b.layout, interval_sec, transition, items, grants };
  }
  const publicCockpit = k => ({ ...clone(k), grants: k.grants.map(g => ({ ...grantState(g), subject_name: g.subject_type === "USER" ? users[g.subject_id]?.name : GROUPS[g.subject_id]?.name })) });
  route("GET", "/vis/play-subjects", A, () => ({
    users: Object.values(users).filter(u => u.status === "ACTIVE" && !u.roles.includes("R8")).map(u => ({ user_id: u.user_id, name: u.name })),
    groups: Object.entries(GROUPS).map(([group_id, g]) => ({ group_id, name: g.name })),
    businesses: biz.map(b => ({ biz_id: b.biz_id, biz_name: b.biz_name })),
  }));
  route("GET", "/vis/cockpits", A, c => mapPage(page(s.cockpits, c.q, "cockpit_id"), publicCockpit));
  route("POST", "/vis/cockpits", A, c => { const k = { ...meta(c.u), cockpit_id: id("CK"), ...cockpitInput(c.b, null) }; s.cockpits.push(k); return publicCockpit(k); });
  route("GET", "/vis/cockpits/{id}", A, c => publicCockpit(find(s.cockpits, "cockpit_id", c.p.id)));
  route("PUT", "/vis/cockpits/{id}", A, c => { const k = find(s.cockpits, "cockpit_id", c.p.id); version(k, c.b.row_version); Object.assign(k, cockpitInput(c.b, k)); touch(k); return publicCockpit(k); });
  route("DELETE", "/vis/cockpits/{id}", A, c => { const k = find(s.cockpits, "cockpit_id", c.p.id); version(k, c.q.get("row_version")); return remove(s.cockpits, k); });
  route("POST", "/vis/cockpits/{id}/grants", A, c => {
    const k = find(s.cockpits, "cockpit_id", c.p.id), g = cockpitGrant(c.b);
    if (g.valid_to) check(Date.parse(g.valid_to) > Date.now(), "valid_to", "授权有效期须晚于当前时间");
    k.grants = k.grants.filter(x => !(x.subject_type === g.subject_type && x.subject_id === g.subject_id));
    k.grants.push(g); touch(k); return { grant_id: g.grant_id };
  });
  route("POST", "/vis/cockpit-grants/{id}/revoke", A, c => {
    const k = s.cockpits.find(k => k.grants.some(g => g.grant_id === c.p.id));
    if (!k) fail("NOT_FOUND", "授权不存在");
    const g = k.grants.find(g => g.grant_id === c.p.id); version(g, c.b.row_version);
    g.status = "REVOKED"; g.row_version++; touch(k); return { ok: true };
  });
  const P = ["R1", "R2", "R3", "R4", "R5", "R6", "R7"];
  const playScreen = (x, full = true) => {
    const assets = {};
    for (const h of assetHashes(x.snapshot)) { const b = s.blobs[h]; if (b) assets[h] = "data:" + b.mime + ";base64," + b.data.toString("base64"); }
    return { screen_id: x.screen_id, name: x.name, snapshot: clone(x.snapshot), assets, ...(full ? { data: screenData(x) } : {}) };
  };
  route("GET", "/play/cockpits", P, c => s.cockpits.filter(k => canPlay(k, c.u)).map(k => ({ cockpit_id: k.cockpit_id, name: k.name, layout: k.layout, interval_sec: k.interval_sec, screen_count: k.items.length })));
  route("POST", "/play/cockpits/{id}/open", P, c => {
    const k = playAccess(c.p.id, c.u);
    s.access.push({ cockpit_id: k.cockpit_id, user_id: c.u.user_id, at: iso() });
    return { cockpit_id: k.cockpit_id, name: k.name, layout: k.layout, interval_sec: k.interval_sec, transition: k.transition,
      screens: k.items.map(i => ({ ...playScreen(find(s.screens, "screen_id", i.screen_id), false), interval_sec: i.interval_sec || null })) };
  });
  route("POST", "/play/cockpits/{id}/pages/{sid}", P, c => {
    const k = playAccess(c.p.id, c.u);
    if (!k.items.some(i => i.screen_id === c.p.sid)) fail("COCKPIT_DENIED", "该大屏不属于当前演示舱");
    return { screen: playScreen(find(s.screens, "screen_id", c.p.sid), false) };
  });
  route("POST", "/play/cockpits/{id}/heartbeat", P, c => { playAccess(c.p.id, c.u); return { ok: true, server_time: iso() }; });
  route("POST", "/play/query", P, c => {
    const k = playAccess(c.b.cockpit_id, c.u);
    const w = k.items.map(i => s.screens.find(x => x.screen_id === i.screen_id)).filter(Boolean).flatMap(x => x.snapshot.widgets).find(w => w.component_id === c.b.component_id);
    if (!w) fail("COCKPIT_DENIED", "该组件不属于当前演示舱");
    check(Object.keys(c.b).every(key => ["cockpit_id", "component_id"].includes(key)), "query", "播放期取数只接受演示舱和组件编号");
    return widgetData(w);
  });
  route("GET", "/play/cockpits/{id}/assets/{sha}", P, c => {
    const k = playAccess(c.p.id, c.u);
    const ok = k.items.some(i => { const x = s.screens.find(x => x.screen_id === i.screen_id); return x && assetHashes(x.snapshot).has(c.p.sha); });
    if (!ok || !s.blobs[c.p.sha]) fail("COCKPIT_DENIED", "该素材不属于当前演示舱");
    return blobResponse(s.blobs[c.p.sha]);
  });

  const SEC = ["R6"];
  function folderPath(fid) {
    const out = []; let f = s.folders.find(x => x.folder_id === fid), guardN = 0;
    while (f && guardN++ < 30) { out.unshift(f.name); f = s.folders.find(x => x.folder_id === f.parent_id); }
    return out.join("/");
  }
  const normalizePath = p => String(p || "").split("/").map(x => x.trim()).filter(Boolean).join("/");
  route("GET", "/rpt/folders", A, c => {
    const p = page(s.folders.map(f => ({ ...f, path: folderPath(f.folder_id) })), c.q, "folder_id", ["path"]);
    return p;
  });
  function folderInput(b, old) {
    const name = text(b.name, "name", "目录名称", 64);
    check(!name.includes("/"), "name", "目录名称不能包含 /");
    const parent_id = b.parent_id || null;
    if (parent_id) {
      find(s.folders, "folder_id", parent_id);
      let cur = parent_id, n = 0;
      while (cur && n++ < 30) { if (old && cur === old.folder_id) bad("parent_id", "上级目录不能是自身或下级目录"); cur = s.folders.find(f => f.folder_id === cur)?.parent_id; }
    }
    unique(s.folders, f => f !== old && f.parent_id === parent_id && f.name === name, "同级目录名称已存在");
    return { name, parent_id };
  }
  route("POST", "/rpt/folders", SEC, c => { const f = { ...meta(c.u), folder_id: id("RF"), ...folderInput(c.b, null) }; s.folders.push(f); return { ...f, path: folderPath(f.folder_id) }; });
  route("PUT", "/rpt/folders/{id}", SEC, c => { const f = find(s.folders, "folder_id", c.p.id); version(f, c.b.row_version); Object.assign(f, folderInput(c.b, f)); touch(f); return { ...f, path: folderPath(f.folder_id) }; });
  route("DELETE", "/rpt/folders/{id}", SEC, c => {
    const f = find(s.folders, "folder_id", c.p.id); version(f, c.q.get("row_version"));
    if (s.folders.some(x => x.parent_id === f.folder_id) || s.datasets.some(d => d.folder_id === f.folder_id)) fail("IN_USE", "目录下仍有子目录或数据集，不能删除");
    return remove(s.folders, f);
  });

  // 计算字段仅支持数值、字段和四则运算。
  function compileCalc(expr, names) {
    check(str(expr) && expr.length <= 300, "calc", "计算表达式无效");
    const tokens = expr.match(/\s*(\d+(?:\.\d+)?|[\p{L}_][\p{L}\p{N}_]*|[()+\-*/])/gu)?.map(x => x.trim()) || [];
    check(tokens.join("") === expr.replace(/\s+/g, ""), "calc", "计算表达式包含无效字符");
    let i = 0;
    const atom = () => {
      const t = tokens[i++];
      if (t === "(") { const f = add(); check(tokens[i++] === ")", "calc", "计算表达式括号不匹配"); return f; }
      if (t === "-") { const f = atom(); return r => { const v = f(r); return v == null ? null : -v; }; }
      if (t !== undefined && /^\d/.test(t)) return () => Number(t);
      check(t !== undefined && names.includes(t), "calc", "计算表达式字段不存在：" + (t ?? ""));
      return r => r[t] == null || r[t] === "" ? null : Number(r[t]);
    };
    const mul = () => {
      let f = atom();
      while (tokens[i] === "*" || tokens[i] === "/") {
        const op = tokens[i++], l = f, r = atom();
        f = row => { const a = l(row), b = r(row); if (a == null || b == null) return null; if (op === "/") return b === 0 ? null : a / b; return a * b; };
      }
      return f;
    };
    const add = () => {
      let f = mul();
      while (tokens[i] === "+" || tokens[i] === "-") {
        const op = tokens[i++], l = f, r = mul();
        f = row => { const a = l(row), b = r(row); return a == null || b == null ? null : op === "+" ? a + b : a - b; };
      }
      return f;
    };
    const f = add();
    check(i === tokens.length, "calc", "计算表达式格式无效");
    return f;
  }
  function datasetData(d, extra = []) {
    const src = find(s.rpt, "source_id", d.source_id);
    const mode = one(d.mode, ["TABLE", "SQL"], "mode", "创建方式");
    if (mode === "TABLE") check(str(d.table_name) && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(d.table_name), "table_name", "请选择数据表");
    const query = mode === "TABLE" ? "SELECT * FROM " + d.table_name : d.query;
    const base = querySource(src, query);
    const names = base.columns.map(c => c.name);
    check(Array.isArray(d.fields) && d.fields.length > 0, "fields", "至少选择一个字段");
    const seen = new Set();
    const fields = d.fields.map((f, i) => {
      check(obj(f) && names.includes(f.field_key) && !seen.has(f.field_key), "fields", "数据集字段不存在或重复");
      seen.add(f.field_key);
      check(f.alias == null || (typeof f.alias === "string" && f.alias.length <= 128), "fields", "字段别名过长");
      const col = base.columns.find(c => c.name === f.field_key);
      return { field_key: f.field_key, alias: f.alias || col.label || f.field_key, field_role: one(f.field_role || "DIM", ["DIM", "MEASURE"], "fields", "字段角色"),
        field_type: one(f.field_type || col.type, ["INTEGER", "DECIMAL", "DATETIME", "BOOLEAN", "STRING"], "fields", "字段类型"), hidden: !!f.hidden, sort_no: i + 1 };
    });
    const filters = validateFilters(d.filters, names);
    check(d.calc == null || (Array.isArray(d.calc) && d.calc.length <= 20), "calc", "计算字段格式无效");
    const calc = (d.calc || []).map(c => {
      check(obj(c) && str(c.field_key) && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(c.field_key) && !SAFE.has(c.field_key) && !names.includes(c.field_key), "calc", "计算字段标识无效或与原字段重复");
      return { field_key: c.field_key, alias: text(c.alias || c.field_key, "calc", "计算字段名称"), expression: c.expression };
    });
    check(new Set(calc.map(c => c.field_key)).size === calc.length, "calc", "计算字段标识重复");
    const fns = calc.map(c => compileCalc(c.expression, names));
    const columns = [
      ...fields.filter(f => !f.hidden).map(f => ({ name: f.field_key, label: f.alias, type: f.field_type, role: f.field_role })),
      ...calc.map(c => ({ name: c.field_key, label: c.alias, type: "DECIMAL", role: "MEASURE" })),
    ];
    const allNames = [...fields.map(f => f.field_key), ...calc.map(c => c.field_key)];
    const extraFilters = validateFilters(extra, allNames);
    const rows = [];
    for (const r of base.rows) {
      if (!filters.every(f => testFilter(r, f))) continue;
      const full = {};
      for (const f of fields) {
        const v = convert(r[f.field_key], f.field_type);
        if (v === undefined) bad("fields", "字段类型转换失败：" + f.field_key);
        full[f.field_key] = v;
      }
      calc.forEach((c, i) => { const v = fns[i](r); full[c.field_key] = v == null ? null : Math.round(v * 10000) / 10000; });
      if (extraFilters.every(f => testFilter(full, f))) rows.push(Object.fromEntries(columns.map(c => [c.name, full[c.name]])));
    }
    return { columns, rows, config: { source_id: src.source_id, mode, table_name: mode === "TABLE" ? d.table_name : null, query: mode === "SQL" ? d.query : null, fields, filters, calc } };
  }
  const publicDataset = d => {
    const src = s.rpt.find(x => x.source_id === d.source_id);
    return { ...clone(d), folder_path: folderPath(d.folder_id), source_name: src?.conn_name || "", created_by_name: users[d.created_by]?.name || d.created_by };
  };
  function saveDataset(c, old) {
    if (old) version(old, c.b.row_version);
    const name = text(c.b.name, "name", "数据集名称");
    let folder = null, segments = null;
    if (c.b.folder_id) folder = find(s.folders, "folder_id", c.b.folder_id);
    else {
      const p = normalizePath(c.b.folder_path);
      check(!!p && p.length <= 255, "folder_path", "请选择或填写数据集目录");
      segments = p.split("/");
      check(segments.length <= 10 && segments.every(x => x.length <= 64), "folder_path", "数据集目录过长");
      let parent = null;
      for (const seg of segments) { const f = s.folders.find(f => f.parent_id === parent && f.name === seg); folder = f || null; if (!f) break; parent = f.folder_id; }
    }
    const data = datasetData(c.b);
    if (folder) unique(s.datasets, d => d !== old && d.folder_id === folder.folder_id && d.name === name, "同一目录下已存在同名数据集");
    if (!folder) {
      let parent = null;
      for (const seg of segments) {
        let f = s.folders.find(f => f.parent_id === parent && f.name === seg);
        if (!f) { f = { ...meta(c.u), folder_id: id("RF"), parent_id: parent, name: seg }; s.folders.push(f); }
        folder = f; parent = f.folder_id;
      }
    }
    if (old) { Object.assign(old, data.config, { name, folder_id: folder.folder_id }); touch(old); return publicDataset(old); }
    const d = { ...meta(c.u), dataset_id: id("DS"), name, folder_id: folder.folder_id, ...data.config };
    s.datasets.push(d); return publicDataset(d);
  }
  route("GET", "/rpt/datasets", A, c => {
    let rows = s.datasets;
    if (c.q.get("folder_id")) {
      const ids = new Set([c.q.get("folder_id")]);
      for (let changed = true; changed;) { changed = false; for (const f of s.folders) if (ids.has(f.parent_id) && !ids.has(f.folder_id)) { ids.add(f.folder_id); changed = true; } }
      rows = rows.filter(d => ids.has(d.folder_id));
    }
    return mapPage(page(rows, c.q, "dataset_id", ["source_id"], ["name"]), publicDataset);
  });
  route("POST", "/rpt/datasets/schema", SEC, c => {
    const src = find(s.rpt, "source_id", c.b.source_id);
    const mode = one(c.b.mode, ["TABLE", "SQL"], "mode", "创建方式");
    if (mode === "TABLE") check(str(c.b.table_name) && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(c.b.table_name), "table_name", "请选择数据表");
    const r = querySource(src, mode === "TABLE" ? "SELECT * FROM " + c.b.table_name : c.b.query);
    return { columns: r.columns };
  });
  route("POST", "/rpt/datasets/preview", SEC, c => { check(obj(c.b.config), "config", "数据集配置须为对象"); return limited(datasetData(c.b.config), 100); });
  route("POST", "/rpt/datasets", SEC, c => saveDataset(c, null));
  route("GET", "/rpt/datasets/{id}", A, c => publicDataset(find(s.datasets, "dataset_id", c.p.id)));
  route("PUT", "/rpt/datasets/{id}", SEC, c => saveDataset(c, find(s.datasets, "dataset_id", c.p.id)));
  route("DELETE", "/rpt/datasets/{id}", SEC, c => { const d = find(s.datasets, "dataset_id", c.p.id); version(d, c.q.get("row_version")); return remove(s.datasets, d); });
  route("POST", "/rpt/datasets/{id}/preview", A, c => limited(datasetData(find(s.datasets, "dataset_id", c.p.id), c.b.filters || []), 100));
  route("POST", "/rpt/datasets/{id}/chart", A, c => {
    const d = find(s.datasets, "dataset_id", c.p.id), r = datasetData(d, c.b.filters || []);
    check(r.columns.some(x => x.name === c.b.dim), "dim", "请选择可见的维度字段");
    const agg = one(c.b.agg, ["SUM", "AVG", "MIN", "MAX", "COUNT"], "agg", "聚合方式");
    check(r.columns.some(x => x.name === c.b.measure) || (agg === "COUNT" && c.b.measure === "*"), "measure", "请选择可见的数值字段");
    const groups = new Map();
    for (const row of r.rows) { const k = String(row[c.b.dim] ?? ""); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(row); }
    return { series: [...groups].map(([label, rows]) => ({ label, value: aggregate(rows, c.b.measure, agg) })) };
  });
  route("POST", "/rpt/datasets/{id}/export", A, c => {
    const d = find(s.datasets, "dataset_id", c.p.id), r = datasetData(d, c.b.filters || []);
    const f = csvFile(r.columns, r.rows.slice(0, 50000), d.name + ".csv");
    f.truncated = r.rows.length > 50000;
    return f;
  });

  const G = ["R1", "R4", "R6"];
  const member = (app, u) => !!app && !!u && (app.owner_user_id === u.user_id || app.member_ids.includes(u.user_id));
  function advance() {
    const now = Date.now();
    for (const g of s.grants) if (["ACTIVE", "SUSPENDED"].includes(g.status) && Date.parse(g.valid_to) <= now) { g.status = "EXPIRED"; touch(g); }
    for (const g of [...s.grants]) if (g.status === "SCHEDULED" && Date.parse(g.valid_from) <= now) {
      for (const o of s.grants) if (o !== g && o.subject_key === g.subject_key && o.api_id === g.api_id && ["ACTIVE", "SUSPENDED"].includes(o.status)) {
        o.status = Date.parse(o.valid_to) <= now ? "EXPIRED" : "REVOKED";
        if (o.status === "REVOKED") o.revoke_reason = "REPLACED";
        touch(o);
      }
      g.status = Date.parse(g.valid_to) <= now ? "EXPIRED" : "ACTIVE"; touch(g);
    }
  }
  const visibleApp = (app, u) => has(u, "R1", "R6") || member(app, u);
  function makeGrant(r, u = null) {
    return { grant_id: id("GG"), ...r, subject_key: subjectKey(r), status: r.status || "ACTIVE", revoke_reason: null, row_version: 1, created_at: r.created_at || iso(), updated_at: iso() };
  }
  function publicCred(c) {
    const { digest, ...rest } = c;
    if (rest.status === "ACTIVE" && rest.expire_at && Date.parse(rest.expire_at) <= Date.now()) rest.status = "EXPIRED";
    return rest;
  }
  function issue(app, u, kind, user_id = null, expire_at = null) {
    const secret = (kind === "APP" ? "gwa_" : "gwu_") + crypto.randomBytes(18).toString("hex");
    const c = { credential_id: id("GC"), app_id: app.app_id, kind, user_id, purpose: "GW", digest: sha(secret), secret_masked: secret.slice(0, 4) + "******", status: "ACTIVE", expire_at, created_at: iso(), created_by: u };
    s.credentials.push(c);
    return { ...publicCred(c), secret };
  }
  function maskParams(params) {
    return Object.fromEntries(Object.entries(params || {}).map(([k, v]) => [k, /password|passwd|secret|token|auth|key|cookie|phone|mobile/i.test(k) ? "******" : typeof v === "object" ? JSON.stringify(v).slice(0, 200) : v]));
  }
  function upstream(api, params, scope) {
    const filter = rows => rows.filter(r => !scope || scope === "ALL" || scope.includes(r.biz_id)).filter(r => !params.biz_id || [].concat(params.biz_id).map(String).includes(r.biz_id));
    const hosts = filter((ctx.cis || []).filter(c => c.ci_type === "HOST").map(c => ({ ci_id: c.ci_id, hostname: c.ci_name, device_model: c.device_model, biz_id: c.biz_id, run_status: c.run_status })));
    const alerts = filter(SAMPLE.map(r => ({ alert_id: "AL00000" + r.id, title: r.id === 2 ? "CPU 使用率偏高" : "GPU 温度偏高", level: r.id === 1 ? "CRITICAL" : "MAJOR", biz_id: r.biz_id, occurred_at: iso(Date.now() - r.id * 60000) })));
    const tickets = filter(biz.map((b, i) => ({ ticket_no: "TK00000" + (i + 1), ticket_type: "服务申请", status: i % 2 ? "PROCESSING" : "DONE", biz_id: b.biz_id, submitted_at: iso(Date.now() - (i + 1) * 3600000) })));
    switch (api.path) {
      case "/open/hosts": return { status: 200, body: { items: hosts.filter(h => !params.ci_id || h.ci_id === params.ci_id) } };
      case "/open/hosts/detail": { const h = hosts.find(h => h.ci_id === params.ci_id); return h ? { status: 200, body: h } : { status: 404, body: { message: "主机不存在" } }; }
      case "/open/persons": return { status: 200, body: { items: filter(biz.map(b => ({ user_id: b.owner_user_id, name: users[b.owner_user_id]?.name, biz_id: b.biz_id }))) } };
      case "/open/businesses": return { status: 200, body: { items: filter(biz.map(b => ({ biz_id: b.biz_id, biz_name: b.biz_name, biz_level: b.biz_level }))) } };
      case "/open/alerts": return { status: 200, body: { items: alerts } };
      case "/open/alerts/detail": { const a = alerts.find(a => a.alert_id === params.alert_id); return a ? { status: 200, body: a } : { status: 404, body: { message: "告警不存在" } }; }
      case "/open/alerts/count": return { status: 200, body: { active_alert_count: alerts.length } };
      case "/open/metrics/latest": return { status: 200, body: { items: hosts.map((h, i) => ({ ci_id: h.ci_id, biz_id: h.biz_id, cpu: 30 + i * 3 })) } };
      case "/open/tickets": return { status: 200, body: { items: tickets } };
      case "/open/tickets/detail": { const t = tickets.find(t => t.ticket_no === params.ticket_no); return t ? { status: 200, body: t } : { status: 404, body: { message: "工单不存在" } }; }
      case "/open/catalog/count": return { status: 200, body: { count: tickets.length } };
      case "/open/quality": return { status: 200, body: { satisfaction: 4.6 } };
      case "/open/acceptance": return Number(params.seq) > 0 && Number(params.seq) % 10 === 0 ? { status: 500, body: { message: "上游服务异常" } } : { status: 200, body: { ok: true } };
      case "/open/time": return { status: 200, body: { server_time: iso() } };
      default: return { status: 200, body: { ok: true } };
    }
  }
  function forward(identity, path, method, params, batch = null, ip = "127.0.0.1") {
    const start = performance.now(), occurred = iso();
    advance();
    const api = s.apis.find(a => a.path === path);
    let status = 200, reason = null, body = null, grant = null;
    const finish = () => {
      const request_id = crypto.randomUUID();
      s.logs.push({ request_id, occurred_at: occurred, ingest_time: iso(), created_at: iso(), updated_at: iso(),
        component_id: api?.component_id || "UNKNOWN", api_id: api?.api_id || null, app_id: identity.app?.app_id || "UNKNOWN", user_id: identity.user_id || null,
        path: api ? api.path : path, registered: !!api, method, status, deny_reason: reason, cred_mode: identity.mode || "UNKNOWN", grant_id: grant?.grant_id || null,
        latency_ms: Math.max(1, Math.round(performance.now() - start)), test_batch_id: batch, params_masked: maskParams(params), client_ip: ip });
      return { status, body: status === 200 ? body : { ...(body || {}), ...(reason ? { code: reason } : {}) }, request_id };
    };
    const reject = (code, why) => { status = code; reason = why; return finish(); };
    if (identity.error) return reject(identity.error.status, identity.error.code);
    const app = identity.app;
    if (!app || app.status !== "ACTIVE") return reject(403, "APP_DISABLED");
    if (app.ip_allowlist.length && !app.ip_allowlist.includes(ip)) return reject(403, "IP_DENIED");
    if (!api) return reject(404, "NOT_FOUND");
    if (api.method !== method) return reject(405, "METHOD_NOT_ALLOWED");
    let scope = "ALL";
    if (api.perm_level !== "PUBLIC") {
      const key = identity.mode === "APP" ? "APP:" + app.app_id : "APP_USER:" + app.app_id + ":" + identity.user_id;
      const candidates = s.grants.filter(g => g.subject_key === key && g.api_id === api.api_id);
      grant = candidates.find(g => g.status === "ACTIVE") || null;
      if (!grant) {
        if (candidates.some(g => g.status === "SCHEDULED")) return reject(403, "GRANT_NOT_YET_VALID");
        const last = candidates.find(g => g.status === "SUSPENDED") || [...candidates].sort((a, b) => cmp(b.created_at, a.created_at) || cmp(b.grant_id, a.grant_id))[0];
        return reject(403, last ? "GRANT_" + last.status : "GRANT_NONE");
      }
      if (!grant.allowed_methods.includes(method)) return reject(403, "METHOD_DENIED");
      scope = grant.biz_scope;
      if (scope !== "ALL") {
        if (!api.biz_param) return reject(403, "SCOPE_DENIED");
        const vals = [].concat(params[api.biz_param] ?? []);
        if (!vals.length || vals.some(v => !scope.includes(String(v)))) return reject(403, "SCOPE_DENIED");
      }
    }
    const now = Date.now();
    const recent = s.rate.get(app.app_id)?.filter(t => now - t < 1000) || [];
    if (recent.length >= app.rate_limit) return reject(429, "RATE_LIMITED");
    recent.push(now); s.rate.set(app.app_id, recent);
    const r = upstream(api, params, scope);
    status = r.status; body = r.body;
    if (status >= 400) reason = status === 500 ? "UPSTREAM_ERROR" : status === 404 ? "NOT_FOUND" : null;
    return finish();
  }

  function initSeeds() {
    const t = Date.now(), T = iso(t - 3600e3);
    const m = creator => ({ row_version: 1, created_at: T, updated_at: T, created_by: creator });
    const fields = (src, names) => {
      const cols = sourceTables(s.rpt.find(x => x.source_id === src));
      return names;
    };
    const seedDs = (n, name, source_id, folder_id, table_name) => {
      const src = s.rpt.find(x => x.source_id === source_id);
      const cols = tables(src).get(table_name).columns;
      s.datasets.push({ ...m(n === 2 ? "admin01" : "sec01"), dataset_id: "DS00000" + n, name, source_id, folder_id, table_name, query: null, mode: "TABLE", filters: [], calc: [],
        fields: cols.map((c, i) => ({ field_key: c.name, alias: c.label, field_role: ["INTEGER", "DECIMAL"].includes(c.type) && c.name !== "id" ? "MEASURE" : "DIM", field_type: c.type, hidden: false, sort_no: i + 1 })) });
    };
    seedDs(1, "跨模块对账", "RS000001", "RF000001", "demo_alert");
    seedDs(2, "业务服务工单统计", s.rpt[2].source_id, "RF000001", "service_ticket");
    seedDs(3, "主机资源利用率", s.rpt[3].source_id, "RF000002", "host_resource");
    s.apis = GW_APIS.map(([api_id, api_name, component_id, path, perm_level, biz_param]) => ({ ...m("admin01"), api_id, api_name, component_id, component_name: COMPONENTS[component_id], method: "GET", path, perm_level, biz_param, owner_biz_id: null }));
    s.rate = new Map();
    s.apps.push(
      { ...m("admin01"), app_id: "GWAPP000001", app_name: "值班助手", app_code: "duty-assistant", owner_user_id: "admin01", member_ids: ["admin01", "ops01", "sec01"], biz_id: "BIZ-001", status: "ACTIVE", rate_limit: 50, ip_allowlist: [] },
      { ...m("admin01"), app_id: "GWAPP000002", app_name: "运维门户", app_code: "ops-portal", owner_user_id: "sec01", member_ids: ["sec01", "admin01"], biz_id: "BIZ-002", status: "ACTIVE", rate_limit: 20, ip_allowlist: [] },
      { ...m("admin01"), app_id: "GWAPP000003", app_name: "网关验收应用", app_code: "gateway-check", owner_user_id: "admin01", member_ids: ["admin01", "ops01"], biz_id: null, status: "ACTIVE", rate_limit: 100, ip_allowlist: [] },
    );
    for (const a of s.apps) issue(a, "sec01", "APP");
    issue(s.apps[0], "ops01", "USER", "ops01", iso(t + 30 * DAY));
    const add = (app_id, api_id, biz_scope) => {
      const a = s.apis.find(x => x.api_id === api_id);
      s.grants.push(makeGrant({ subject_type: "APP", app_id, user_id: null, api_id, biz_scope, allowed_methods: ["GET"], valid_from: T, valid_to: iso(t + (a.perm_level === "HIGH" ? 30 : 90) * DAY), granted_level: a.perm_level, request_no: null }));
    };
    add("GWAPP000001", "API-M10-012", ["BIZ-001"]);
    add("GWAPP000001", "API-M10-014", "ALL");
    add("GWAPP000002", "API-M10-015", ["BIZ-002"]);
    add("GWAPP000002", "API-M10-020", "ALL");
    add("GWAPP000003", "API-M10-028", "ALL");
    s.requests.push({ ...m("ops01"), request_no: "GQ000001", app_id: "GWAPP000001", applicant_id: "ops01", status: "PENDING", subject_type: "APP_USER",
      reason: "值班期间需要查看所负责业务的最新监控指标", valid_from: null, expire_days: 7, expect_qps: 2,
      items: [{ api_id: "API-M10-022", biz_scope: ["BIZ-001"], allowed_methods: ["GET"], decision: "PENDING", comment: "", approver_id: null }] });
    for (let i = 0; i < 24; i++) {
      const a = s.apis[[0, 4, 8, 12, 3][i % 5]], app = s.apps[i % 2];
      const at = t - (24 - i) * 120000;
      const status = i === 7 ? 500 : i === 15 ? 403 : i === 23 ? 401 : 200;
      const unknown = i === 23;
      s.logs.push({ request_id: crypto.randomUUID(), occurred_at: iso(at), ingest_time: iso(at + 20), created_at: iso(at), updated_at: iso(at),
        component_id: a.component_id, api_id: a.api_id, app_id: unknown ? "UNKNOWN" : app.app_id, user_id: null, path: a.path, registered: true, method: "GET", status,
        deny_reason: status === 500 ? "UPSTREAM_ERROR" : status === 403 ? "GRANT_NONE" : status === 401 ? "IDENTITY_INVALID" : null,
        cred_mode: unknown ? "UNKNOWN" : "APP", grant_id: null, latency_ms: 12 + (i * 13) % 67, test_batch_id: null, params_masked: a.biz_param ? { biz_id: "BIZ-001" } : {}, client_ip: "127.0.0.1" });
    }
  }
  initSeeds();

  const appPublic = (a, u) => ({ ...clone(a), owner_name: users[a.owner_user_id]?.name || a.owner_user_id, is_member: member(a, u),
    members: a.member_ids.map(id => ({ user_id: id, name: users[id]?.name || id })) });
  route("GET", "/gw/meta", G, c => ({
    apps: s.apps.filter(a => visibleApp(a, c.u)).map(a => appPublic(a, c.u)),
    components: Object.entries(COMPONENTS).filter(([k]) => k !== "UNKNOWN").map(([component_id, name]) => ({ component_id, name })),
    businesses: biz.map(b => ({ biz_id: b.biz_id, biz_name: b.biz_name })),
    users: Object.values(users).filter(u => u.status === "ACTIVE" && has(u, "R1", "R4", "R6")).map(u => ({ user_id: u.user_id, name: u.name })),
  }));
  route("POST", "/gw/apps", ["R1", "R6"], c => {
    const app_name = text(c.b.app_name, "app_name", "应用名称");
    unique(s.apps, a => a.app_name === app_name);
    const owner = users[c.b.owner_user_id];
    check(!!owner && owner.status === "ACTIVE" && has(owner, "R1", "R4", "R6"), "owner_user_id", "应用负责人无效");
    const members = c.b.member_ids ?? [];
    check(Array.isArray(members) && members.every(id => users[id]?.status === "ACTIVE" && has(users[id], "R1", "R4", "R6")), "member_ids", "应用成员无效");
    if (c.b.biz_id) check(biz.some(b => b.biz_id === c.b.biz_id), "biz_id", "业务不存在");
    const app_id = id("GWAPP");
    const a = { ...meta(c.u), app_id, app_name, app_code: app_id.toLowerCase(), owner_user_id: owner.user_id, member_ids: [...new Set([owner.user_id, ...members])], biz_id: c.b.biz_id || null, status: "ACTIVE", rate_limit: 20, ip_allowlist: [] };
    s.apps.push(a); return appPublic(a, c.u);
  });
  route("PUT", "/gw/apps/{id}/policy", ["R1", "R6"], c => {
    const a = find(s.apps, "app_id", c.p.id); version(a, c.b.row_version);
    const status = one(c.b.status ?? a.status, ["ACTIVE", "DISABLED"], "status", "应用状态");
    const rate_limit = int(c.b.rate_limit ?? a.rate_limit, "rate_limit", "每秒调用上限", 1, 1000);
    const ips = c.b.ip_allowlist ?? a.ip_allowlist;
    check(Array.isArray(ips) && ips.length <= 50 && ips.every(ip => typeof ip === "string" && net.isIP(ip)), "ip_allowlist", "IP 白名单包含无效地址");
    Object.assign(a, { status, rate_limit, ip_allowlist: [...new Set(ips)] }); touch(a); return appPublic(a, c.u);
  });
  route("GET", "/gw/apps/{id}/credentials", G, c => {
    const a = find(s.apps, "app_id", c.p.id);
    if (!visibleApp(a, c.u)) fail("FORBIDDEN", "您没有权限查看该应用凭证");
    const all = s.credentials.filter(x => x.app_id === a.app_id);
    return { credentials: has(c.u, "R1", "R6") ? all.filter(x => x.kind === "APP").map(publicCred) : [],
      tokens: all.filter(x => x.kind === "USER" && (has(c.u, "R1", "R6") || x.user_id === c.u.user_id)).map(publicCred) };
  });
  route("POST", "/gw/apps/{id}/credentials", ["R6"], c => {
    const a = find(s.apps, "app_id", c.p.id);
    for (const old of s.credentials) if (old.app_id === a.app_id && old.kind === "APP" && old.status === "ACTIVE") old.status = "REVOKED";
    return issue(a, c.u.user_id, "APP");
  });
  route("POST", "/gw/apps/{id}/tokens", G, c => {
    const a = find(s.apps, "app_id", c.p.id);
    const target = users[c.b.user_id];
    check(!!target && target.status === "ACTIVE" && member(a, target), "user_id", "令牌用户须为应用成员");
    if (!has(c.u, "R1", "R6") && target.user_id !== c.u.user_id) fail("FORBIDDEN", "只能为自己签发个人令牌");
    let expire = c.b.expire_at ? Date.parse(c.b.expire_at) : Date.now() + 30 * DAY;
    check(Number.isFinite(expire) && expire > Date.now(), "expire_at", "令牌到期时间须晚于当前时间");
    return issue(a, c.u.user_id, "USER", target.user_id, iso(expire));
  });
  route("POST", "/gw/credentials/{id}/revoke", ["R1", "R6"], c => {
    const cr = find(s.credentials, "credential_id", c.p.id);
    if (cr.status !== "ACTIVE") fail("STATE_CONFLICT", "该凭证已失效");
    cr.status = "REVOKED"; cr.revoked_at = iso(); return publicCred(cr);
  });

  route("GET", "/gw/apis", G, c => {
    let rows = s.apis;
    if (c.q.get("component_id")) rows = rows.filter(a => a.component_id === c.q.get("component_id"));
    if (c.q.get("perm_level")) rows = rows.filter(a => a.perm_level === c.q.get("perm_level"));
    if (c.q.get("keyword")) { const k = c.q.get("keyword").trim().toLowerCase(); rows = rows.filter(a => (a.api_name + " " + a.path).toLowerCase().includes(k)); }
    return clone(rows);
  });
  route("PUT", "/gw/apis/level", ["R1"], c => {
    advance();
    const level = one(c.b.perm_level, ["PUBLIC", "APPLY", "HIGH"], "perm_level", "权限等级");
    check(Array.isArray(c.b.api_ids) && c.b.api_ids.length > 0, "api_ids", "请选择接口");
    const apis = [...new Set(c.b.api_ids)].map(x => find(s.apis, "api_id", x));
    const affected = { apis: apis.length, suspended: 0, rejected: 0, revoked: 0 }, now = Date.now();
    for (const a of apis) {
      if (level === "HIGH" && a.perm_level !== "HIGH") {
        for (const g of s.grants.filter(g => g.api_id === a.api_id)) {
          if (g.status === "ACTIVE" && Date.parse(g.valid_to) - now > 90 * DAY) { g.status = "SUSPENDED"; g.revoke_reason = "LEVEL_UP"; touch(g); affected.suspended++; }
          if (g.status === "SCHEDULED" && Date.parse(g.valid_to) - Date.parse(g.valid_from) > 90 * DAY) { g.status = "REVOKED"; g.revoke_reason = "LEVEL_UP"; touch(g); affected.revoked++; }
        }
        for (const r of s.requests) if (r.status === "PENDING" && r.expire_days > 90 && r.items.some(i => i.api_id === a.api_id)) {
          r.status = "REJECTED"; r.items.forEach(i => { i.decision = "REJECTED"; i.comment = "接口升级为高敏感，申请期限超过 90 天"; }); touch(r); affected.rejected++;
        }
      }
      a.perm_level = level; touch(a);
    }
    return { affected };
  });
  function requestEligibility(app, u, subject) {
    if (!u || u.status !== "ACTIVE" || !has(u, "R1", "R4", "R6") || !member(app, u)) fail("FORBIDDEN", "申请人须为该应用成员");
    if (app.status !== "ACTIVE") fail("APP_DISABLED", "应用已停用");
    if (subject === "APP" && app.owner_user_id !== u.user_id) fail("FORBIDDEN", "仅应用负责人可申请应用级授权");
  }
  route("POST", "/gw/requests", G, c => {
    advance();
    const b = c.b, app = find(s.apps, "app_id", b.app_id);
    one(b.subject_type, ["APP", "APP_USER"], "subject_type", "授权主体");
    requestEligibility(app, c.u, b.subject_type);
    check(str(b.reason) && b.reason.trim().length >= 10 && b.reason.trim().length <= 300, "reason", "申请理由须为 10–300 个字符");
    check(Array.isArray(b.items) && b.items.length > 0, "items", "请选择需要申请的接口");
    const removed = [], items = [], seen = new Set();
    for (const it of b.items) {
      check(obj(it), "items", "申请接口格式无效");
      const a = find(s.apis, "api_id", it.api_id);
      check(!seen.has(a.api_id), "items", "申请接口不能重复"); seen.add(a.api_id);
      if (a.perm_level === "PUBLIC") { removed.push({ api_id: a.api_id, message: "公开接口无需申请" }); continue; }
      let scope = it.biz_scope;
      if (scope !== "ALL") {
        check(Array.isArray(scope) && scope.length > 0 && scope.every(x => biz.some(y => y.biz_id === x)), "biz_scope", "业务范围无效");
        check(!!a.biz_param, "biz_scope", "该接口不支持限定业务，只能选择全部业务");
        scope = [...new Set(scope)];
      }
      check(Array.isArray(it.allowed_methods) && it.allowed_methods.length > 0 && it.allowed_methods.every(m => m === a.method), "allowed_methods", "请求方法无效");
      const dup = s.requests.some(r => r.status === "PENDING" && r.app_id === app.app_id && r.subject_type === b.subject_type && (b.subject_type === "APP" || r.applicant_id === c.u.user_id) && r.items.some(i => i.api_id === a.api_id));
      if (dup) fail("STATE_CONFLICT", "该接口已有待审批的申请");
      items.push({ api_id: a.api_id, biz_scope: scope, allowed_methods: [...new Set(it.allowed_methods)], decision: "PENDING", comment: "", approver_id: null });
    }
    check(items.length > 0, "items", "公开接口无需申请");
    const high = items.some(i => s.apis.find(a => a.api_id === i.api_id).perm_level === "HIGH");
    int(b.expire_days, "expire_days", "使用期限", 1, high ? 90 : 365);
    let valid_from = null;
    if (b.valid_from) { check(!Number.isNaN(Date.parse(b.valid_from)), "valid_from", "生效时间无效"); valid_from = iso(Date.parse(b.valid_from)); }
    if (b.expect_qps != null) int(b.expect_qps, "expect_qps", "预计调用量", 1, 100000);
    const r = { ...meta(c.u), request_no: id("GQ"), app_id: app.app_id, applicant_id: c.u.user_id, status: "PENDING", subject_type: b.subject_type, reason: b.reason.trim(), valid_from, expire_days: b.expire_days, expect_qps: b.expect_qps ?? null, items };
    s.requests.push(r); return { request_no: r.request_no, status: r.status, removed };
  });
  route("GET", "/gw/requests", G, c => {
    const view = one(c.q.get("view"), ["MINE", "TODO", "DONE"], "view", "申请视图");
    if (view !== "MINE" && !has(c.u, "R1")) fail("FORBIDDEN", "仅运维管理员可查看审批列表");
    const rows = s.requests.filter(r => view === "MINE" ? r.applicant_id === c.u.user_id : view === "TODO" ? r.status === "PENDING" : r.status !== "PENDING");
    return page(rows, c.q, "request_no", ["status"], ["request_no", "reason", "applicant_id"]);
  });
  route("GET", "/gw/requests/{id}", G, c => {
    advance();
    const r = find(s.requests, "request_no", c.p.id);
    if (r.applicant_id !== c.u.user_id && !has(c.u, "R1")) fail("FORBIDDEN", "您没有权限查看该申请");
    const { items, ...request } = clone(r);
    return { request, items, existing_grants: clone(s.grants.filter(g => g.app_id === r.app_id && ["ACTIVE", "SCHEDULED"].includes(g.status))) };
  });
  route("POST", "/gw/requests/{id}/withdraw", G, c => {
    const r = find(s.requests, "request_no", c.p.id);
    if (r.applicant_id !== c.u.user_id) fail("FORBIDDEN", "仅申请人可撤回申请");
    version(r, c.b.row_version);
    if (r.status !== "PENDING") fail("STATE_CONFLICT", "该申请已处理，不能撤回");
    r.status = "WITHDRAWN"; r.items.forEach(i => i.decision = "WITHDRAWN"); touch(r);
    return { id: r.request_no, status: r.status, row_version: r.row_version };
  });
  route("POST", "/gw/requests/{id}/approve", ["R1"], c => {
    advance();
    const r = find(s.requests, "request_no", c.p.id);
    if (r.applicant_id === c.u.user_id) fail("FORBIDDEN", "不能审批本人提交的申请");
    version(r, c.b.row_version);
    if (r.status !== "PENDING") fail("STATE_CONFLICT", "该申请已处理，不能重复审批");
    const ds = c.b.items;
    check(Array.isArray(ds) && ds.length === r.items.length && new Set(ds.map(d => d?.api_id)).size === ds.length && ds.every(d => d && r.items.some(i => i.api_id === d.api_id)), "items", "审批须覆盖全部待审批接口");
    for (const d of ds) {
      one(d.decision, ["APPROVED", "REJECTED"], "decision", "审批结论");
      if (d.decision === "REJECTED") check(str(d.comment) && d.comment.length <= 300, "comment", "驳回时须填写意见");
      check(d.comment == null || (typeof d.comment === "string" && d.comment.length <= 300), "comment", "审批意见不能超过 300 个字符");
    }
    const approved = r.items.filter(i => ds.find(d => d.api_id === i.api_id).decision === "APPROVED");
    const now = Date.now();
    if (approved.length) {
      const app = find(s.apps, "app_id", r.app_id);
      requestEligibility(app, users[r.applicant_id], r.subject_type);
      for (const i of approved) {
        const a = find(s.apis, "api_id", i.api_id);
        if (a.perm_level === "HIGH" && r.expire_days > 90) fail("STATE_CONFLICT", "申请期限超过高敏感接口上限，请驳回");
      }
    }
    const grants = [];
    for (const i of approved) {
      const a = find(s.apis, "api_id", i.api_id);
      const base = { subject_type: r.subject_type, app_id: r.app_id, user_id: r.subject_type === "APP_USER" ? r.applicant_id : null, api_id: i.api_id };
      const key = subjectKey(base);
      const future = r.valid_from && Date.parse(r.valid_from) > now;
      for (const g of s.grants) if (g.subject_key === key && g.api_id === i.api_id && (g.status === "SCHEDULED" || (!future && ["ACTIVE", "SUSPENDED"].includes(g.status)))) {
        g.status = "REVOKED"; g.revoke_reason = "REPLACED"; touch(g);
      }
      const from = future ? Date.parse(r.valid_from) : now;
      const g = makeGrant({ ...base, biz_scope: clone(i.biz_scope), allowed_methods: [...i.allowed_methods], valid_from: iso(from), valid_to: iso(from + r.expire_days * DAY), granted_level: a.perm_level, request_no: r.request_no, status: future ? "SCHEDULED" : "ACTIVE" });
      s.grants.push(g); grants.push(clone(g));
    }
    for (const i of r.items) { const d = ds.find(d => d.api_id === i.api_id); i.decision = d.decision; i.comment = d.comment || ""; i.approver_id = c.u.user_id; }
    r.status = approved.length === r.items.length ? "APPROVED" : approved.length ? "PARTIAL" : "REJECTED";
    touch(r); return { status: r.status, grants };
  });
  const visibleGrant = (g, u) => has(u, "R1") || (g.subject_type === "APP_USER" ? g.user_id === u.user_id : member(s.apps.find(a => a.app_id === g.app_id), u));
  route("GET", "/gw/grants", G, c => {
    advance();
    let rows = s.grants.filter(g => visibleGrant(g, c.u));
    if (c.q.get("app_id")) rows = rows.filter(g => g.app_id === c.q.get("app_id"));
    if (c.q.get("status")) rows = rows.filter(g => g.status === c.q.get("status"));
    return page(rows, c.q, "grant_id", ["status", "valid_to"], ["grant_id", "app_id", "user_id", "api_id"]);
  });
  route("POST", "/gw/grants/{id}/revoke", ["R1"], c => {
    advance();
    const g = find(s.grants, "grant_id", c.p.id); version(g, c.b.row_version);
    if (!["ACTIVE", "SCHEDULED", "SUSPENDED"].includes(g.status)) fail("STATE_CONFLICT", "该授权已失效");
    check(c.b.reason == null || (typeof c.b.reason === "string" && c.b.reason.length <= 300), "reason", "收回原因不能超过 300 个字符");
    g.status = "REVOKED"; g.revoke_reason = "MANUAL"; g.revoke_note = c.b.reason || ""; touch(g);
    return { id: g.grant_id, status: g.status, row_version: g.row_version };
  });
  route("POST", "/gw/debug", G, c => {
    const a = find(s.apps, "app_id", c.b.app_id), api = find(s.apis, "api_id", c.b.api_id);
    if (!member(a, c.u)) fail("FORBIDDEN", "仅应用成员可在线调试");
    one(c.b.mode, ["APP", "USER"], "mode", "调试模式");
    if (c.b.mode === "APP" && a.owner_user_id !== c.u.user_id && !has(c.u, "R1")) fail("FORBIDDEN", "仅应用负责人或应用内运维管理员可使用应用模式");
    check(obj(c.b.params), "params", "调试参数须为对象");
    const method = one(c.b.method || "GET", ["GET", "POST", "PUT", "DELETE"], "method", "请求方法");
    return forward({ app: a, mode: c.b.mode, user_id: c.b.mode === "USER" ? c.u.user_id : null }, api.path, method, c.b.params, null, clientIp(c.req));
  });
  function clientIp(req) { return String(req.socket?.remoteAddress || "127.0.0.1").replace(/^::ffff:/, ""); }

  function filteredLogs(q, requireTime) {
    let rows = s.logs;
    const from = q.get("from"), to = q.get("to");
    if (requireTime || from || to) {
      check(!!from && !!to && Number.isFinite(Date.parse(from)) && Number.isFinite(Date.parse(to)) && Date.parse(from) <= Date.parse(to), "from", "查询时间范围无效");
      rows = rows.filter(l => Date.parse(l.occurred_at) >= Date.parse(from) && Date.parse(l.occurred_at) <= Date.parse(to));
    }
    const component = q.get("component"), app = q.get("app") || q.get("app_id"), path = q.get("path"), api = q.get("api_id");
    if (component) rows = rows.filter(l => l.component_id === component);
    if (app) rows = rows.filter(l => l.app_id === app);
    if (path) rows = rows.filter(l => (l.registered ? l.path : "UNKNOWN") === path);
    if (api) rows = rows.filter(l => l.api_id === api);
    const status = q.get("status");
    if (status) {
      if (status === "SUCCESS") rows = rows.filter(l => l.status < 400);
      else if (status === "ERROR") rows = rows.filter(l => l.status >= 400);
      else if (status === "4XX") rows = rows.filter(l => l.status >= 400 && l.status < 500);
      else if (status === "5XX") rows = rows.filter(l => l.status >= 500);
      else { check(/^\d{3}$/.test(status), "status", "状态筛选无效"); rows = rows.filter(l => l.status === Number(status)); }
    }
    if (q.get("test_batch_id")) rows = rows.filter(l => l.test_batch_id === q.get("test_batch_id"));
    return rows;
  }
  function scopedLogs(c, required) {
    const rows = filteredLogs(c.q, required);
    if (has(c.u, "R1", "R6")) return rows;
    const mine = new Set(s.apps.filter(a => member(a, c.u)).map(a => a.app_id));
    return rows.filter(l => mine.has(l.app_id));
  }
  function stats(rows, mode) {
    const total = rows.length, errors = rows.filter(l => l.status >= 400).length;
    const server = rows.filter(l => l.status >= 500).length;
    const lat = rows.map(l => l.latency_ms).sort((a, b) => a - b);
    return { total, errors, client_errors: errors - server, server_errors: server,
      latency_avg: total ? Math.round(lat.reduce((a, b) => a + b, 0) / total * 100) / 100 : null,
      latency_p95: total ? lat[Math.ceil(total * .95) - 1] : null,
      availability: total ? Math.round((total - (mode === "SERVER_ONLY" ? server : errors)) / total * 10000) / 10000 : null };
  }
  function statsMode(q) {
    one(q.get("dimension"), ["COMPONENT", "APP", "PATH"], "dimension", "统计维度");
    return one(q.get("avail_mode") || "ALL_ERRORS", ["ALL_ERRORS", "SERVER_ONLY"], "avail_mode", "可用率口径");
  }
  route("GET", "/gw/stats/summary", G, c => {
    const mode = statsMode(c.q), rows = scopedLogs(c, true);
    const from = Date.parse(c.q.get("from")), to = Date.parse(c.q.get("to"));
    const n = 12, step = Math.max(1, (to - from + 1) / n);
    const buckets = Array.from({ length: n }, (_, i) => ({ time: iso(from + Math.floor(i * step)), rows: [] }));
    for (const l of rows) buckets[Math.min(n - 1, Math.max(0, Math.floor((Date.parse(l.occurred_at) - from) / step)))].rows.push(l);
    return { ...stats(rows, mode), trend: buckets.map(b => ({ time: b.time, ...stats(b.rows, mode) })) };
  });
  route("GET", "/gw/stats/ranking", G, c => {
    const mode = statsMode(c.q), dim = c.q.get("dimension"), groups = new Map();
    for (const l of scopedLogs(c, true)) {
      const k = dim === "COMPONENT" ? l.component_id : dim === "APP" ? l.app_id : l.registered ? l.path : "UNKNOWN";
      if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l);
    }
    const [field, dir] = (c.q.get("sort") || "total:desc").split(":");
    check(["total", "errors", "latency_avg", "latency_p95", "availability"].includes(field) && ["asc", "desc"].includes(dir), "sort", "排序字段无效");
    return [...groups].map(([key, rows]) => ({ key, label: key === "UNKNOWN" ? "未识别" : dim === "COMPONENT" ? COMPONENTS[key] || key : dim === "APP" ? s.apps.find(a => a.app_id === key)?.app_name || key : key, ...stats(rows, mode) }))
      .sort((a, b) => { const x = a[field] ?? -1, y = b[field] ?? -1; return (dir === "desc" ? y - x : x - y) || cmp(a.key, b.key); });
  });
  route("GET", "/gw/access-logs", G, c => {
    const rows = scopedLogs(c, false);
    if (!c.q.has("sort")) { const q = new URLSearchParams(c.q); q.set("sort", "occurred_at:desc"); return page(rows, q, "request_id", ["occurred_at", "status", "latency_ms"], ["request_id", "path", "deny_reason"]); }
    return page(rows, c.q, "request_id", ["occurred_at", "status", "latency_ms"], ["request_id", "path", "deny_reason"]);
  });

  async function handle(req, p, q, user, readBody, send) {
    sync();
    const path = p.slice("/api/v1".length);
    let matched = null;
    for (const r of routes) {
      const m = r.re.exec(path);
      if (m) { if (r.method === req.method) { matched = { r, m }; break; } matched ||= { r: null, m }; }
    }
    if (!matched) return false;
    if (!matched.r) { failSend(send, new Err("BAD_REQUEST", "", "请求方法不支持")); return true; }
    try {
      if (!has(user, ...matched.r.roles)) fail("FORBIDDEN", "您没有权限执行此操作");
      const params = {};
      matched.r.keys.forEach((k, i) => { try { params[k] = decodeURIComponent(matched.m[i + 1]); } catch { bad(k, "对象编号无效"); } });
      const write = !["GET", "HEAD"].includes(req.method);
      const b = await readPayload(req);
      sync();
      const rid = req.headers["x-request-id"];
      const key = rid ? user.user_id + ":" + rid : null;
      const digest = write ? sha(JSON.stringify([req.method, req.url, b], (k, v) => v)) : null;
      let signature = digest;
      if (write) {
        const copies = JSON.stringify([req.method, req.url, b], function (k, v) { const raw = this[k]; return Buffer.isBuffer(raw) ? sha(raw) : v; });
        signature = sha(copies);
      }
      if (write) {
        const old = s.idem.get(key);
        if (old) {
          if (old.signature !== signature) fail("STATE_CONFLICT", "请求编号重复且请求内容不一致");
          deliver(send, old.result); return true;
        }
      }
      const result = await matched.r.fn({ req, q, b, u: user, p: params });
      if (write && !(result instanceof Binary)) {
        if (path.includes("credentials") || path.endsWith("/tokens")) {
          // 凭证明文仅返回一次，不保存用于重放。
        } else s.idem.set(key, { signature, result: clone(result) });
      }
      deliver(send, result);
    } catch (e) {
      if (!(e instanceof Err)) { console.error(e); send("BAD_REQUEST", null, [], {}, "请求处理失败"); }
      else failSend(send, e);
    }
    return true;
  }
  function failSend(send, e) { send(e.code, e.data, [{ code: e.code, field: e.field || "", msg: e.message }], {}, e.message); }
  function deliver(send, result) {
    if (result instanceof Binary) return send("__BINARY__", result);
    return send("OK", result ?? null);
  }
  handle.gateway = (req, url, send) => {
    sync();
    const h = req.headers;
    const hasApp = h["x-app-code"] !== undefined || h["x-app-secret"] !== undefined;
    const hasUser = h["x-user-token"] !== undefined;
    const app = hasApp ? s.apps.find(a => a.app_code === h["x-app-code"]) : null;
    const token = hasUser ? s.credentials.find(c => c.kind === "USER" && c.digest === sha(String(h["x-user-token"]))) : null;
    const legacy = h["x-app-code"] === (process.env.MOCK_GATEWAY_APP_CODE || "mock-verifier");
    if (legacy || (!hasUser && !app && !(hasUser && hasApp))) return false;
    let identity;
    if (hasApp && hasUser) identity = { error: { status: 400, code: "CRED_AMBIGUOUS" }, mode: "UNKNOWN" };
    else if (hasApp) {
      const valid = s.credentials.some(c => c.app_id === app.app_id && c.kind === "APP" && c.status === "ACTIVE" && c.digest === sha(String(h["x-app-secret"] || "")));
      identity = valid ? { app, mode: "APP" } : { error: { status: 401, code: "IDENTITY_INVALID" }, mode: "APP" };
    } else if (token && publicCred(token).status === "ACTIVE") {
      const a = s.apps.find(a => a.app_id === token.app_id), u = users[token.user_id];
      identity = u && u.status === "ACTIVE" && !u.roles.includes("R8") && member(a, u) ? { app: a, mode: "USER", user_id: u.user_id } : { error: { status: 401, code: "IDENTITY_INVALID" }, mode: "USER" };
    } else identity = { error: { status: 401, code: "IDENTITY_INVALID" }, mode: "USER" };
    const params = {};
    for (const k of new Set(url.searchParams.keys())) { const all = url.searchParams.getAll(k); params[k] = all.length > 1 ? all : all[0]; }
    const openPath = "/open" + url.pathname.slice(3);
    const r = forward(identity, openPath, req.method, params, h["x-test-batch-id"] ? String(h["x-test-batch-id"]) : null, clientIp(req));
    if (r.status === 200) send("OK", r.body);
    else send("__GATEWAY_ERROR__", r);
    return true;
  };
  return handle;
}
function codepoint(a, b) {
  const x = [...a].map(c => c.codePointAt(0)), y = [...b].map(c => c.codePointAt(0));
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}
