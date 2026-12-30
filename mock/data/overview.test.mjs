import test from "node:test";
import assert from "node:assert/strict";
import { getOverview } from "./overview.mjs";
import { getTable } from "./tables.mjs";
test("离线节点不产生利用率样本，并列入离线统计", () => {
  const data = getOverview([{ ci_type:"HOST", ci_name:"gpu-b05", biz_name:"智能文档处理", run_status:"OFFLINE" }]);
  assert.equal(data.nodes[0].gpu, null);
  assert.equal(data.assets.find(x => x.label === "离线服务器").value, 1);
});

test("工单时间与今日工单统计随运行当天本地日期更新", t => {
  t.after(() => t.mock.timers.reset());
  t.mock.timers.enable({apis:["Date"],now:new Date(2026,11,31,23,59,0)});
  const dates = [[new Date(2026,11,31,23,59,0),"2026-12-31"],[new Date(2027,0,1,0,1,0),"2027-01-01"],[new Date(2028,1,29,12,0,0),"2028-02-29"]];
  for (const [now,date] of dates) {
    t.mock.timers.setTime(now.getTime());
    const overview = getOverview([]);
    const table = getTable("/service/entry","tickets");
    assert.equal(overview.metrics.find(m=>m.label==="今日工单").value,String(table.rows.length));
    assert.ok(table.rows.length>0);
    for (const row of table.rows) {
      assert.equal(row["提交时间"],date+" "+String(13-Number(row.id)+1).padStart(2,"0")+":15:00");
      assert.equal(row["更新时间"],date+" "+String(15-Number(row.id)).padStart(2,"0")+":15:00");
      const history=table.details[row.id].rows;
      assert.equal(history[0]["时间"],row["提交时间"]);
      for(const item of history.slice(1)) assert.equal(item["时间"],row["更新时间"]);
    }
    assert.deepEqual(overview.tickets.map(t=>t.time),table.rows.map(row=>row["提交时间"]));
  }
});
