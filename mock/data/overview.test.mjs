import test from "node:test";
import assert from "node:assert/strict";
import { getOverview } from "./overview.mjs";
test("离线节点不产生利用率样本，并列入离线统计", () => {
  const data = getOverview([{ ci_type:"HOST", ci_name:"gpu-b05", biz_name:"智能文档处理", run_status:"OFFLINE" }]);
  assert.equal(data.nodes[0].gpu, null);
  assert.equal(data.assets.find(x => x.label === "离线服务器").value, 1);
});
