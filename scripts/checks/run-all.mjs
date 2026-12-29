#!/usr/bin/env node
// 依次运行全部机械化卡口，任一失败则整体以退出码 1 结束。
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const checks = [
  ["check:desensitize", "check-desensitize.mjs", []],
  ["check:encoding", "check-encoding.mjs", []],
  ["check:ui-unslop", "check-ui-unslop.mjs", ["--self-test"]],
  ["check:bastion-level", "check-bastion-level.mjs", []],
];

let failed = 0;
for (const [name, file, args] of checks) {
  const r = spawnSync(process.execPath, [path.join(dir, file), ...args], { stdio: "inherit" });
  if (r.status !== 0) failed++;
}
if (failed) {
  console.error("[check:all] 不通过：" + failed + " 项卡口未通过");
  process.exit(1);
}
console.log("[check:all] 全部通过：" + checks.length + " 项卡口绿灯");
