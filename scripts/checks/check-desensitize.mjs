#!/usr/bin/env node
// 脱敏红线卡口：扫描项目源码与定稿，命中禁用词立即以退出码 1 结束。
// 词表以编码形式保存，避免脚本自身触发检查；输出只显示词表序号，不回显词本身。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WORDS = Buffer.from("5bm/6KW/fOWFrOWuiXzorabliqF85rCR6K2mfOi+heitpnzmlL/liqF85Y2X5a6BfOaUv+azlXznp5Hkv6F85raJ5a+GfOitpueUqHzorablr5985pS/5bqcfOa0vuWHuuaJgA==", "base64").toString("utf8").split("|");

// 扫描范围：定稿文档、项目规矩、检查脚本、前后端源码、基础设施、配置与根目录文件。
const TARGETS = [
  "docs",
  "AGENTS.md",
  "scripts",
  "frontend",
  "backend",
  "infra",
  "config",
  "package.json",
  "docker-compose.yml",
  ".env.example",
];
// docs/codex-proposal 仅为双盲方案存档（不作实现依据），其中运行日志和提示词记录了检查词表本身，故不纳入扫描。
const SKIP_PATHS = new Set(["docs/codex-proposal"]);
const SKIP_DIRS = new Set([".git", "node_modules", "target", "dist", "build", "coverage", ".data", "volumes"]);
const SKIP_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".woff", ".woff2", ".ttf", ".eot", ".pdf", ".zip", ".gz", ".jar", ".class", ".exe", ".dll"]);

const files = [];
function walk(p) {
  let st;
  try { st = fs.statSync(p); } catch { return; }
  if (st.isDirectory()) {
    const relDir = path.relative(ROOT, p).split(path.sep).join("/");
    if (SKIP_DIRS.has(path.basename(p)) || SKIP_PATHS.has(relDir)) return;
    for (const name of fs.readdirSync(p)) walk(path.join(p, name));
  } else if (st.isFile()) {
    if (SKIP_EXT.has(path.extname(p).toLowerCase()) || path.extname(p).toLowerCase() === ".log") return;
    files.push(p);
  }
}
for (const t of TARGETS) walk(path.join(ROOT, t));

const hits = [];
for (const f of files) {
  const rel = path.relative(ROOT, f).split(path.sep).join("/");
  const buf = fs.readFileSync(f);
  const texts = [rel, buf.toString("utf8")];
  // UTF-16 文件也要能扫到禁用词
  if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
    texts.push(buf.toString("utf16le"));
  }
  for (const text of texts) {
    WORDS.forEach((w, i) => {
      let idx = text.indexOf(w);
      while (idx !== -1) {
        const line = text.slice(0, idx).split("\n").length;
        hits.push({ rel, line, word: i + 1 });
        idx = text.indexOf(w, idx + w.length);
      }
    });
  }
}

if (hits.length) {
  console.error("[check:desensitize] 不通过：发现 " + hits.length + " 处禁用词");
  for (const h of hits) console.error("  " + h.rel + ":" + h.line + "  命中禁用词 #" + h.word);
  process.exit(1);
}
console.log("[check:desensitize] 通过：扫描 " + files.length + " 个文件，0 敏感词");
