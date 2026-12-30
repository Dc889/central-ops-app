import { useEffect, useState } from "react";
import { Alert, Button, Descriptions, Drawer, Input, Select, Space, Spin, Table, Timeline } from "antd";
import { api } from "../../api/client";
import "./workbench.css";

type Row = Record<string, string | number>;
type Grid = { columns: string[]; rows: Row[] };
type Section = Grid & {title:string};
type Data = Grid & {details?:Record<string,Section>; related?:Section};

const format = (value:string|number) => typeof value === "number" ? value.toLocaleString("en-US") : value;
function GridTable({grid, action, onOpen}:{grid:Grid; action?:string; onOpen?:(row:Row)=>void}) {
  const columns = grid.columns.map(key => ({
    title:key, dataIndex:key, key,
    align: (grid.rows.some(row => typeof row[key] === "number" || /^\d+(\.\d+)?(%| ms| KB| 分钟| 小时| 秒| 天)$/.test(String(row[key]))) ? "right" : "left") as "right"|"left",
    render:(value:string|number) => <span className={/^(离线|严重|失败|超时|停用)$/.test(String(value))?"status-abnormal":undefined}>{format(value)}</span>
  }));
  return <Table<Row> size="middle" rowKey="id" dataSource={grid.rows} pagination={false} scroll={{x:"max-content"}}
    locale={{emptyText:"没有符合条件的数据"}} columns={onOpen ? [...columns,{title:"操作",key:"action",render:(_,row)=><Button type="link" onClick={()=>onOpen(row)}>{action ?? "查看"}</Button>}] : columns}/>;
}

type Point = {label:string; value:number};
function chartData(rows:Row[],group:string,field:string) {
  const totals = new Map<string,number>();
  for(const row of rows) totals.set(String(row[group]),(totals.get(String(row[group])) ?? 0)+Number(row[field]));
  return Array.from(totals,([label,value])=>({label,value}));
}
function timeTicks(count:number) {
  const all=Array.from({length:count},(_,i)=>i);
  if(count<=6) return new Set(all);
  const candidates=[5,6].map(size=>Array.from({length:size},(_,k)=>Math.round(k*(count-1)/(size-1))));
  const unevenness=(ticks:number[])=>{
    const gaps=ticks.slice(1).map((v,i)=>v-ticks[i]);
    return (Math.max(...gaps)-Math.min(...gaps))/((count-1)/(ticks.length-1));
  };
  candidates.sort((a,b)=>unevenness(a)-unevenness(b));
  return new Set(candidates[0]);
}
function Chart({title,points,line=false,timeAxis=false}:{title:string;points:Point[];line?:boolean;timeAxis?:boolean}) {
  const ticks=timeAxis ? timeTicks(points.length) : null;
  const max=Math.max(1,...points.map(p=>p.value));
  const x=(i:number)=>(i+0.5)*390/points.length+32;
  const y=(n:number)=>100-n/max*72;
  return <figure className="wb-chart"><figcaption>{title}</figcaption><svg role="img" aria-label={title} viewBox="0 0 450 130">
    {[28,64,100].map(y=><line key={y} x1="28" y1={y} x2="428" y2={y} stroke="#e1e6ed"/>)}
    {line && <polyline fill="none" stroke="#24649b" strokeWidth="2.5" points={points.map((p,i)=>x(i)+","+y(p.value)).join(" ")}/>}
    {points.map((p,i)=><g key={p.label}>
      {timeAxis && <title>{p.label} · {format(p.value)} 条</title>}
      {line?<circle cx={x(i)} cy={y(p.value)} r="3" fill="#24649b"/>:<rect x={x(i)-12} y={y(p.value)} width="24" height={100-y(p.value)} fill="#507da0"/>}
      <text x={x(i)} y={y(p.value)-8}>{format(p.value)}</text>{(!ticks || ticks.has(i)) && <text x={x(i)} y="120">{p.label.includes(" ")?p.label.slice(11,16):p.label}</text>}
    </g>)}</svg></figure>;
}
function Knowledge({section}:{section:Section}) {
  const [question,setQuestion]=useState("");
  const [query,setQuery]=useState("");
  const tokens=(s:string)=>new Set(Array.from(s.toLowerCase().replace(/[\s，。？]/g,"")));
  const asked=tokens(query);
  const hits=section.rows.map(row=>{
    const terms=tokens(String(row["文档"])+String(row["内容"]));
    const overlap=[...asked].filter(term=>terms.has(term)).length;
    return {...row,"相似度":Math.round(100*overlap/Math.sqrt(terms.size*asked.size))};
  }).filter(row=>row["相似度"]>0).sort((a,b)=>b["相似度"]-a["相似度"]);
  return <><h3>{section.title}</h3><GridTable grid={section}/><h3>检索测试</h3>
    <Input.Search aria-label="检索问题" placeholder="输入问题" value={question} enterButton="检索分段" onChange={e=>setQuestion(e.target.value)} onSearch={q=>setQuery(q.trim())}/>
    {query && <GridTable grid={{columns:["分段编号","内容","相似度"],rows:hits.map(row=>({...row,"相似度":row["相似度"]+"%"}))}}/>}</>;
}
function Content({data,page,tab}:{data:Data;page:string;tab:string}) {
  const [keyword,setKeyword]=useState("");
  const [query,setQuery]=useState("");
  const [state,setState]=useState<string>();
  const [range,setRange]=useState(24);
  const [opened,setOpened]=useState<Row>();
  const [kb,setKb]=useState(data.rows[0]);
  const log=tab==="dashboard";
  const stateKey=data.columns.find(c=>/状态$|^级别$/.test(c));
  const states=stateKey ? [...new Set(data.rows.map(row=>String(row[stateKey])))] : [];
  const cutoff = log ? Math.max(...data.rows.map(row=>Date.parse(String(row["时间"]).replace(" ","T"))))-range*3600000 : 0;
  const needle=(log?query:keyword).toLowerCase().trim();
  const rows=data.rows.filter(row=>{
    const level=log && /^level\s*[:=]\s*(info|warn|error|debug)$/i.exec(needle);
    const matches=level ? String(row["级别"]).toLowerCase()===level[1] : Object.values(row).some(v=>String(v).toLowerCase().includes(needle));
    return matches && (!state || !stateKey || row[stateKey]===state) && (!log || Date.parse(String(row["时间"]).replace(" ","T"))>=cutoff);
  });
  const section=opened && data.details?.[opened.id];
  const knowledge=page==="/ai/kb";
  const debug=page==="/ai/agents";
  const alert=page==="/monitor/alerts" && tab==="overview";
  const timeline=tab==="tickets" || debug;
  return <div className="wb-surface">
    {alert && <dl className="wb-counts">{["严重","重要","次要","待处理","处理中","已恢复"].map(label=><div key={label}><dt>{label}</dt><dd className={label==="严重"?"status-abnormal":""}>{data.rows.filter(row=>row["级别"]===label||row["状态"]===label).length}</dd></div>)}</dl>}
    <div className="wb-tools"><Input allowClear aria-label={log?"查询语句":"关键字"} placeholder={log?"查询语句":"搜索关键字"} value={keyword} onChange={e=>setKeyword(e.target.value)} onPressEnter={()=>setQuery(keyword)}/>
      {stateKey && <Select aria-label={stateKey} placeholder={stateKey} allowClear value={state} onChange={setState} options={states.map(value=>({value,label:value}))}/>}
      {log && <><Select aria-label="时间范围" value={range} onChange={setRange} options={[1,4,24].map(value=>({value,label:"最近 "+value+" 小时"}))}/><Button type="primary" onClick={()=>setQuery(keyword)}>检索日志</Button></>}
      <span className="wb-total">共 {rows.length} 条</span></div>
    <GridTable grid={{columns:data.columns,rows}} action={debug?"调试":knowledge?"查看分段":tab==="datasets"?"预览数据":"查看"} onOpen={knowledge?setKb:setOpened}/>
    {data.related && <><h3>{data.related.title}</h3><GridTable grid={data.related}/></>}
    {knowledge && kb && data.details?.[kb.id] && <Knowledge key={kb.id} section={data.details[kb.id]}/>}
    {(log || tab==="analysis" || tab==="usage") && <div className="wb-charts">
      {log && <><Chart title="日志量趋势" line timeAxis points={chartData(rows,"时间","同类日志数").reverse()}/><Chart title="级别分布" points={chartData(rows,"级别","同类日志数")}/><Chart title="ERROR 排行" points={chartData(rows.filter(row=>row["级别"]==="ERROR"),"主机","同类日志数").sort((a,b)=>b.value-a.value)}/></>}
      {tab==="analysis" && <><Chart title="告警趋势" line points={chartData(rows,"时间","告警数").reverse()}/><Chart title="业务分布" points={chartData(rows,"业务","告警数")}/><Chart title="级别分布" points={chartData(rows,"级别","告警数")}/></>}
      {tab==="usage" && <Chart title="调用量趋势" line points={chartData(rows,"时间","请求总次数").reverse()}/>}
    </div>}
    <Drawer width={580} title={debug?"对话调试":tab==="tickets"?"工单详情":"记录详情"} open={!!opened} onClose={()=>setOpened(undefined)}>
      {opened && <Descriptions column={1} size="small" items={data.columns.map(c=>({key:c,label:c,children:format(opened[c])}))}/>}
      {section && <><h3>{section.title}</h3>{timeline?<Timeline items={section.rows.map(r=>({children:<Space wrap>{section.columns.map(c=><span key={c}>{format(r[c])}</span>)}</Space>}))}/>:<GridTable grid={section}/>}</>}
    </Drawer>
  </div>;
}
export default function WorkbenchTable({page,tab}:{page:string;tab:string}) {
  const [data,setData]=useState<Data>();
  const [error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    api.get<Data>("/workbench/tables",{page,tab}).then(v=>{if(live)setData(v)}).catch((e:Error)=>{if(live)setError(e.message || "加载失败")});
    return ()=>{live=false};
  },[page,tab]);
  if(error) return <Alert type="error" message={error}/>;
  if(!data) return <Spin/>;
  return <Content data={data} page={page} tab={tab}/>;
}
