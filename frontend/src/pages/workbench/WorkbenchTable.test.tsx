import { render, screen, within, fireEvent } from "@testing-library/react";
import { installFetch } from "../../test/mockApi";
import WorkbenchTable from "./WorkbenchTable";
// @ts-expect-error The development service publishes JavaScript fixtures.
import { getTable } from "../../../../mock/data/tables.mjs";

function open(page:string,tab="") {
  installFetch({"GET /api/v1/workbench/tables":call=>({
    status:200,code:"OK",data:getTable(call.query.get("page"),call.query.get("tab"))
  })});
  return render(<WorkbenchTable page={page} tab={tab}/>);
}
afterEach(()=>vi.unstubAllGlobals());

it("F09 按级别检索，再按时间范围缩小日志列表",async()=>{
  open("/logs/explore","dashboard");
  const query=await screen.findByRole("textbox",{name:"查询语句"});
  fireEvent.change(query,{target:{value:"level:ERROR"}});
  fireEvent.click(screen.getByRole("button",{name:"检索日志"}));
  expect(screen.getByText("共 2 条")).toBeVisible();
  fireEvent.mouseDown(screen.getByRole("combobox",{name:"时间范围"}));
  fireEvent.click(await screen.findByText("最近 1 小时"));
  expect(screen.getByText("共 1 条")).toBeVisible();
  expect(within(screen.getByRole("table")).getByText("模型加载超时")).toBeVisible();
});

it("F14 切换知识库后按问题返回命中分段",async()=>{
  open("/ai/kb");
  fireEvent.click((await screen.findAllByRole("button",{name:"查看分段"}))[1]);
  const question=screen.getByRole("searchbox",{name:"检索问题"});
  fireEvent.change(question,{target:{value:"服务健康检查"}});
  fireEvent.click(screen.getByRole("button",{name:"检索分段"}));
  const hits=screen.getAllByRole("table").slice(-1)[0];
  expect(within(hits).getByRole("columnheader",{name:"相似度"})).toBeVisible();
  expect(within(hits).getByText("核对服务健康检查，再查看发布工单。")).toBeVisible();
});

it.each([
  ["/service/entry","tickets","查看","流转记录","受理"],
  ["/service/entry","flows","查看","流程阶段","验收"],
  ["/ai/agents","","调试","调试对话","怎样记录处理结果？"],
  ["/bi/reports","datasets","预览数据","预览数据","智能客服推理"],
])("%s %s 通过列表操作查看关联记录",async(page,tab,action,title,value)=>{
  open(page,tab);
  fireEvent.click((await screen.findAllByRole("button",{name:action}))[0]);
  const drawer=within(await screen.findByRole("dialog"));
  expect(drawer.getByRole("heading",{name:title})).toBeVisible();
  expect(drawer.getAllByText(value).length).toBeGreaterThan(0);
});

it.each([1,5,6,7,12,24])("日志量趋势 %i 个时间点保留首尾刻度及完整数值",async count=>{
  const source=getTable("/logs/explore","dashboard");
  const rows=Array.from({length:count},(_,i)=>({
    ...source.rows[0],id:String(i+1), "时间":"2027-01-01 "+String(count-1-i).padStart(2,"0")+":15:00","同类日志数":100+i
  }));
  installFetch({"GET /api/v1/workbench/tables":()=>({status:200,code:"OK",data:{...source,rows,total:rows.length}})});
  render(<WorkbenchTable page="/logs/explore" tab="dashboard"/>);
  const chart=await screen.findByRole("img",{name:"日志量趋势"});
  const ticks=Array.from(chart.querySelectorAll("text[y='120']"),el=>el.textContent);
  if(count<=6) expect(ticks).toHaveLength(count);
  else expect([5,6]).toContain(ticks.length);
  expect(ticks[0]).toBe("00:15");
  expect(ticks[ticks.length-1]).toBe(String(count-1).padStart(2,"0")+":15");
  const values=Array.from(chart.querySelectorAll("text:not([y='120'])"),el=>el.textContent);
  expect(values).toEqual(rows.map(row=>String(row["同类日志数"])).reverse());
  expect(chart.querySelectorAll("circle")).toHaveLength(count);
  expect(Array.from(chart.querySelectorAll("title"),el=>el.textContent)).toEqual([...rows].reverse().map(row=>row["时间"]+" · "+row["同类日志数"]+" 条"));
});
