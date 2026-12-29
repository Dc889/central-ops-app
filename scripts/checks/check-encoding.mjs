#!/usr/bin/env node
// 编码卡口：文本文件必须是 UTF-8、无 BOM、无空字节；发现 UTF-16 或非法 UTF-8 立即以退出码 1 结束。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKIP_DIRS = new Set([".git", "node_modules", "target", "dist", "build", "coverage", ".data", "volumes", "playwright-report", "test-results"]);
const BINARY_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".woff", ".woff2", ".ttf", ".otf", ".eot", ".pdf", ".zip", ".gz", ".7z", ".jar", ".class", ".exe", ".dll", ".xlsx", ".docx", ".pptx"]);
// 运行日志属于临时产物，已被 .gitignore 忽略，不作为交付文本检查。
const decoder = new TextDecoder("utf-8", { fatal: true });

const files = [];
function walk(p) {
  let st;
  try { st = fs.statSync(p); } catch { return; }
  if (st.isDirectory()) {
    if (SKIP_DIRS.has(path.basename(p))) return;
    for (const name of fs.readdirSync(p)) walk(path.join(p, name));
  } else if (st.isFile()) {
    if (BINARY_EXT.has(path.extname(p).toLowerCase()) || path.extname(p).toLowerCase() === ".log") return;
    files.push(p);
  }
}
walk(ROOT);

const problems = [];
for (const f of files) {
  const rel = path.relative(ROOT, f).split(path.sep).join("/");
  const buf = fs.readFileSync(f);
  if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
    problems.push(rel + "：UTF-16 编码（带 BOM）");
    continue;
  }
  if (buf.length >= 4 && ((buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0 && buf[3] === 0) || (buf[0] === 0 && buf[1] === 0 && buf[2] === 0xfe && buf[3] === 0xff))) {
    problems.push(rel + "：UTF-32 编码");
    continue;
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    problems.push(rel + "：UTF-8 带 BOM");
    continue;
  }
  const nul = buf.indexOf(0);
  if (nul !== -1) {
    problems.push(rel + "：含空字节（偏移 " + nul + "），可能是 UTF-16 或二进制文件");
    continue;
  }
  try {
    decoder.decode(buf);
  } catch {
    problems.push(rel + "：不是合法 UTF-8");
  }
}

if (problems.length) {
  console.error("[check:encoding] 不通过：" + problems.length + " 个文件编码异常");
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}
console.log("[check:encoding] 通过：检查 " + files.length + " 个文件，全部为 UTF-8 无 BOM、无空字节");
