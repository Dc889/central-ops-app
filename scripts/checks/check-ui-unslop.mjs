#!/usr/bin/env node
// 前端“去 AI 味”静态卡口：检查 frontend/src 下的源码是否触犯 6 条商务硬约束中可静态识别的红线。
// 用法：node scripts/checks/check-ui-unslop.mjs [--self-test]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SRC = path.join(ROOT, "frontend", "src");
const EXT = new Set([".tsx", ".jsx", ".ts", ".js", ".css", ".less", ".scss", ".html"]);

const PURPLE_BLUE = "(?:purple|violet|indigo|blueviolet|mediumpurple|rebeccapurple|blue|royalblue|dodgerblue|cornflowerblue|#(?:6366f1|4f46e5|4338ca|818cf8|a5b4fc|8b5cf6|7c3aed|6d28d9|a78bfa|c4b5fd|9333ea|a855f7|3b82f6|2563eb|1d4ed8|60a5fa|0ea5e9|667eea|764ba2)\\b)";

const RULES = [
  {
    id: "UI-01",
    name: "禁止紫蓝渐变",
    test(text) {
      const out = [];
      const re = /(?:linear|radial|conic)-gradient\(([^;{}]*?)\)/gi;
      let m;
      while ((m = re.exec(text))) {
        if (new RegExp(PURPLE_BLUE, "i").test(m[1])) out.push(m.index);
      }
      const tw = /\b(?:from|via|to)-(?:purple|violet|indigo|blue|sky)-\d{2,3}\b/g;
      while ((m = tw.exec(text))) out.push(m.index);
      return out;
    },
  },
  {
    id: "UI-02",
    name: "禁止发光阴影",
    test(text) {
      const out = [];
      const re = /(?:box-shadow|boxShadow|text-shadow|textShadow|filter)\s*[:=]\s*([^;{}\n]*)/gi;
      let m;
      while ((m = re.exec(text))) {
        const v = m[1];
        const glowColor = /rgba?\(|hsla?\(|#[0-9a-f]{3,8}\b|purple|violet|indigo|blue|cyan/i.test(v);
        const blur = /\b(\d{2,})px\b/.exec(v);
        if (/glow/i.test(v) || (glowColor && blur && Number(blur[1]) >= 12 && !/rgba\(\s*0\s*,\s*0\s*,\s*0/.test(v))) out.push(m.index);
      }
      const drop = /drop-shadow\(([^)]*)\)/gi;
      while ((m = drop.exec(text))) {
        if (/rgba?\(|#[0-9a-f]{3,8}\b|purple|blue|violet/i.test(m[1])) out.push(m.index);
      }
      return out;
    },
  },
  {
    id: "UI-03",
    name: "禁止装饰性星星图标",
    test(text) {
      const out = [];
      const re = /\b(?:Sparkles?|Sparkle|Wand2|WandSparkles)\b|✨|🌟/g;
      let m;
      while ((m = re.exec(text))) out.push(m.index);
      return out;
    },
  },
  {
    id: "UI-04",
    name: "禁止广告口号式文案",
    test(text) {
      const out = [];
      const re = /轻松管理|智能洞察|一键开启|轻松开启|智能赋能|开启智能|让管理更简单|一站式智能|极致体验|焕新升级/g;
      let m;
      while ((m = re.exec(text))) out.push(m.index);
      return out;
    },
  },
  {
    id: "UI-05",
    name: "禁止彩色左边框装饰",
    test(text) {
      const out = [];
      const re = /border-left\s*:\s*\d+px\s+solid\s+(#[0-9a-f]{3,8}|(?:red|orange|purple|blue|green)\b)/gi;
      let m;
      while ((m = re.exec(text))) {
        if (!/^#(?:ccc|ddd|eee|f0f0f0|d9d9d9|f5f5f5)$/i.test(m[1])) out.push(m.index);
      }
      return out;
    },
  },
  {
    id: "UI-06",
    name: "禁止卡片套卡片",
    test(text) {
      return nestedJsx(text, "Card").concat(nestedClass(text, /\bclass(?:Name)?=["'][^"']*\b(?:card|ant-card)\b/));
    },
  },
  {
    id: "UI-07",
    name: "禁止弹窗套弹窗",
    test(text) {
      return nestedJsx(text, "(?:Modal|Drawer)");
    },
  },
];

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

// 在同一文件内查找 <Tag ...> ... <Tag 的嵌套（按开闭标签配对计数）
function nestedJsx(text, tag) {
  const out = [];
  const re = new RegExp("<\\/?(" + tag + ")\\b([^>]*?)(\\/?)>", "g");
  let depth = 0;
  let m;
  while ((m = re.exec(text))) {
    const closing = m[0].startsWith("</");
    const selfClosing = m[3] === "/";
    if (closing) {
      depth = Math.max(0, depth - 1);
    } else if (!selfClosing) {
      if (depth >= 1) out.push(m.index);
      depth += 1;
    }
  }
  return out;
}

// 粗略检测 class 含 card 的元素嵌套：用标签栈
function nestedClass(text, classRe) {
  const out = [];
  const re = /<(\/?)([a-zA-Z][\w.-]*)\b([^>]*?)(\/?)>/g;
  const stack = [];
  let m;
  while ((m = re.exec(text))) {
    const closing = m[1] === "/";
    const selfClosing = m[4] === "/";
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === m[2]) { stack.length = i; break; }
      }
      continue;
    }
    const isCard = classRe.test(m[3]) && !/^Card$/.test(m[2]);
    if (isCard && stack.some((s) => s.card)) out.push(m.index);
    if (!selfClosing && !/^(?:input|img|br|hr|meta|link)$/i.test(m[2])) stack.push({ tag: m[2], card: isCard });
  }
  return out;
}

function scanText(text) {
  const found = [];
  for (const rule of RULES) {
    for (const idx of rule.test(text)) found.push({ rule: rule.id, name: rule.name, line: lineOf(text, idx) });
  }
  return found;
}

function walk(dir, acc) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (name === "node_modules") continue;
      walk(p, acc);
    } else if (EXT.has(path.extname(name).toLowerCase())) acc.push(p);
  }
  return acc;
}

// 自测：每条规则给一个应当被拦截的坏样例，再给一个应当放行的正常商务样例。
function selfTest() {
  const bad = [
    ["UI-01", "const s = { background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' };"],
    ["UI-01", "<div className=\"bg-gradient-to-r from-indigo-500 to-purple-600\" />"],
    ["UI-02", ".hero { box-shadow: 0 0 24px rgba(99, 102, 241, 0.6); }"],
    ["UI-03", "import { Sparkles } from 'lucide-react';"],
    ["UI-04", "<h1>轻松管理全部资产</h1>"],
    ["UI-04", "<p>智能洞察运维趋势</p>"],
    ["UI-04", "<Button>一键开启</Button>"],
    ["UI-05", ".item { border-left: 4px solid #722ed1; }"],
    ["UI-06", "<Card title=\"外层\"><Card title=\"内层\">内容</Card></Card>"],
    ["UI-06", "<div className=\"card\"><section className=\"card\">内容</section></div>"],
    ["UI-07", "<Modal open={a}><Modal open={b}>内容</Modal></Modal>"],
  ];
  const good = [
    "<PageHeader title=\"资产台账\" extra={<Button type=\"primary\">新建资产</Button>} />",
    "<Card title=\"基本信息\"><Descriptions items={items} /></Card>",
    "<Modal open={open} title=\"新建规则\"><Form /></Modal>",
    ".panel { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06); border: 1px solid #f0f0f0; }",
    ".muted { color: #8c8c8c; background: #fafafa; }",
    "<Table columns={columns} dataSource={rows} />",
    "<span>在线</span>",
  ];
  let fail = 0;
  for (const [rule, sample] of bad) {
    const hits = scanText(sample).filter((h) => h.rule === rule);
    if (!hits.length) { fail++; console.error("  自测失败：坏样例未被 " + rule + " 拦截 -> " + sample); }
  }
  for (const sample of good) {
    const hits = scanText(sample);
    if (hits.length) { fail++; console.error("  自测失败：正常样例被误拦 " + hits.map((h) => h.rule).join(",") + " -> " + sample); }
  }
  if (fail) {
    console.error("[check:ui-unslop] 自测不通过：" + fail + " 项");
    return false;
  }
  console.log("[check:ui-unslop] 自测通过：" + bad.length + " 个违规样例全部被拦截，" + good.length + " 个正常商务样例全部放行");
  return true;
}

const wantSelfTest = process.argv.includes("--self-test");
let ok = true;
if (wantSelfTest) ok = selfTest();

if (!fs.existsSync(SRC)) {
  console.log("[check:ui-unslop] frontend/src 尚未建立，0 违规通过");
  if (!wantSelfTest) ok = selfTest() && ok;
} else {
  const files = walk(SRC, []);
  const problems = [];
  for (const f of files) {
    const rel = path.relative(ROOT, f).split(path.sep).join("/");
    for (const h of scanText(fs.readFileSync(f, "utf8"))) problems.push(rel + ":" + h.line + "  " + h.rule + " " + h.name);
  }
  if (problems.length) {
    ok = false;
    console.error("[check:ui-unslop] 不通过：" + problems.length + " 处违规");
    for (const p of problems) console.error("  " + p);
  } else {
    console.log("[check:ui-unslop] 通过：检查 frontend/src 下 " + files.length + " 个文件，0 违规");
  }
}

process.exit(ok ? 0 : 1);
