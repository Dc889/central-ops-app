import test from "node:test";
import assert from "node:assert/strict";
import { getTable } from "./tables.mjs";

test("F05 堡垒机预置规则保留级别映射", () => {
  const table = getTable("/logs/governance", "cleaning");
  assert.ok(table.rows.length >= 5);
  const rule = table.rows.find(row => row["规则名称"] === "堡垒机登录日志");
  assert.ok(table.details[rule.id].rows.some(row => row["源字段"] === "level" && row["目标字段"] === "level" && row["转换"] === "转大写，缺失留空"));
});

