#!/usr/bin/env node
// 堡垒机日志 level 映射卡口：校验预置清洗规则，并模拟过关表 3-03 的计数变化。
// 规则被改坏（漏掉 level 映射、不再转大写、缺失时从 result 推断）时以退出码 1 结束。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const RULES_PATH = path.join(ROOT, "config", "log-cleaning", "bastion-rules.json");

const REQUIRED = [
  ["log_time", "log_time"],
  ["level", "level"],
  ["account", "account"],
  ["src_ip", "src_ip"],
  ["dst_ip", "dst_ip"],
  ["action", "action"],
  ["result", "result"],
  ["content", "content"],
  ["command", "extra_fields.command"],
  ["alias", "extra_fields.alias"],
  ["sample_set", "extra_fields.sample_set"],
];

const errors = [];
function fail(msg) { errors.push(msg); }

function setPath(obj, dotted, value) {
  const parts = dotted.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (typeof cur[parts[i]] !== "object" || cur[parts[i]] === null) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function clean(rule, raw) {
  const doc = {};
  for (const m of rule.field_map || []) {
    const present = Object.prototype.hasOwnProperty.call(raw, m.source) && raw[m.source] !== null && raw[m.source] !== undefined;
    let value;
    if (present) value = raw[m.source];
    else if (m.default !== undefined) value = m.default;
    else value = "";
    if (m.source === "level" || m.target === "level") {
      if (!present) {
        // 缺失留空；只有规则显式允许时才错误地从 result 推断
        value = m.infer_from_result === true && String(raw.result || "").toLowerCase() === "failed" ? "ERROR" : "";
      } else if (m.transform === "uppercase") {
        value = String(value).toUpperCase();
      } else {
        value = String(value);
      }
    }
    setPath(doc, m.target, value);
  }
  return doc;
}

function stats(docs) {
  const rank = {};
  let error = 0;
  for (const d of docs) {
    if (d.level === "ERROR") error++;
    if (d.result === "failed" && d.action === "login") rank[d.account] = (rank[d.account] || 0) + 1;
  }
  return { total: docs.length, error, rank };
}

let rule;
try {
  rule = JSON.parse(fs.readFileSync(RULES_PATH, "utf8"));
} catch (e) {
  console.error("[check:bastion-level] 不通过：无法读取规则文件 config/log-cleaning/bastion-rules.json：" + e.message);
  process.exit(1);
}

if (rule.log_type !== "BASTION") fail("log_type 必须为 BASTION");
if (rule.status !== "ENABLED") fail("预置规则必须处于 ENABLED");
const map = Array.isArray(rule.field_map) ? rule.field_map : [];
for (const [src, dst] of REQUIRED) {
  if (!map.some((m) => m.source === src && m.target === dst)) fail("field_map 缺少映射 " + src + " -> " + dst);
}
const levelMap = map.find((m) => m.source === "level" && m.target === "level");
if (levelMap) {
  if (levelMap.transform !== "uppercase") fail("level 映射必须转大写（transform=uppercase）");
  if (levelMap.missing !== "empty") fail("level 缺失时必须留空（missing=empty）");
  if (levelMap.infer_from_result !== false) fail("level 缺失时不得从 result 推断（infer_from_result=false）");
}

if (!errors.length) {
  const base = (account, level) => {
    const row = {
      log_time: "2026-01-01T10:00:00+08:00",
      account,
      src_ip: "10.99.0.33",
      dst_ip: "10.10.0.1",
      action: "login",
      result: "failed",
      content: "login failed",
    };
    if (level !== undefined) row.level = level;
    return row;
  };

  // 单条检查：level=ERROR 原样入库
  const one = clean(rule, base("rank01", "ERROR"));
  if (one.level !== "ERROR") fail("单条检查失败：注入 level=ERROR 后存储值为 " + JSON.stringify(one.level));

  // 转大写
  const lower = clean(rule, base("rank01", "error"));
  if (lower.level !== "ERROR") fail("转大写失败：error 存储为 " + JSON.stringify(lower.level));

  // 兼容检查：不带 level 的失败登录，level 必须为空，不能由 result=failed 推断
  const missing = clean(rule, base("rank01"));
  if (missing.level !== "") fail("兼容检查失败：缺少 level 时应留空，实际为 " + JSON.stringify(missing.level));

  // 3-03：rank01 注入 5 条
  const docs = [];
  for (let i = 0; i < 5; i++) docs.push(clean(rule, base("rank01", "ERROR")));
  const before = stats(docs);
  if (before.total !== 5 || before.error !== 5 || before.rank.rank01 !== 5) {
    fail("3-03 基线不符：合计=" + before.total + " ERROR=" + before.error + " rank01=" + (before.rank.rank01 || 0) + "，期望 5/5/5");
  }
  // 再注入 rank02 的 1 条失败登录
  docs.push(clean(rule, base("rank02", "ERROR")));
  const after = stats(docs);
  if (after.total !== 6 || after.error !== 6 || after.rank.rank01 !== 5 || after.rank.rank02 !== 1) {
    fail("3-03 注入后不符：合计=" + after.total + " ERROR=" + after.error + " rank01=" + (after.rank.rank01 || 0) + " rank02=" + (after.rank.rank02 || 0) + "，期望合计与 ERROR 均由 5 变 6，排行 rank01=5、rank02=1");
  } else {
    console.log("[check:bastion-level] 3-03 模拟：注入 rank01 共 5 条后 合计=" + before.total + " ERROR=" + before.error + "；再注入 rank02 共 1 条后 合计=" + after.total + " ERROR=" + after.error + "，排行 rank01=" + after.rank.rank01 + "、rank02=" + after.rank.rank02);
  }
}

if (errors.length) {
  console.error("[check:bastion-level] 不通过：" + errors.length + " 项");
  for (const e of errors) console.error("  " + e);
  process.exit(1);
}
console.log("[check:bastion-level] 通过：BASTION 预置规则 ENABLED，field_map 含 level -> level（转大写、缺失留空、不推断）");
