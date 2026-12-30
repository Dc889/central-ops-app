import {useEffect,useRef,useState} from "react";
import {Alert,Button} from "antd";
import {Bars,Trend} from "../overview/Charts";
import {useSnapshot} from "../overview/snapshot";
import "../overview/dashboard.css";

function Clock() {
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{const id=setInterval(()=>setNow(new Date()),1000);return ()=>clearInterval(id)},[]);
  return <time>{now.toLocaleString("sv-SE")}</time>;
}
export default function Cockpit() {
  const {data,error,loading,reload}=useSnapshot();
  const panel=useRef<HTMLElement>(null);
  const feed=useRef<HTMLUListElement>(null);
  const [full,setFull]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!data)return;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    const id=setInterval(()=>{
      const list=feed.current;
      if(!list || reduced.matches || document.hidden || list.matches(":hover, :focus-within"))return;
      const first=list.firstElementChild;
      if(first && list.scrollHeight>list.clientHeight){
        const end=list.scrollTop+list.clientHeight>=list.scrollHeight-1;
        list.scrollTo({top:end?0:list.scrollTop+first.clientHeight,behavior:"smooth"});
      }
    },3200);
    return ()=>clearInterval(id);
  },[data]);
  useEffect(()=>{
    const update=()=>setFull(document.fullscreenElement===panel.current);
    document.addEventListener("fullscreenchange",update);
    return ()=>document.removeEventListener("fullscreenchange",update);
  },[]);
  async function toggle(){
    try{if(full)await document.exitFullscreen();else await panel.current?.requestFullscreen();setFailed(false)}catch{setFailed(true)}
  }
  return <section className="cockpit" data-testid="cockpit" ref={panel}>
    <header><h2>算力运行态势</h2><Clock/><Button onClick={toggle}>{full?"退出全屏":"全屏演示"}</Button></header>
    {failed&&<Alert type="error" message="暂时无法进入全屏，请重试"/>}
    {!data ? <>
      <div className="cockpit-empty" role="status">{loading ? "正在加载运行数据" : <>{error || "运行数据暂未接入"}<Button onClick={reload}>重新加载</Button></>}</div>
      <div className="cockpit-empty-metrics" aria-label="指标区域">{["资产总量","在线节点","当前告警","待办工单"].map(label=><section key={label}><h3>{label}</h3><span>—</span></section>)}</div>
      <div className="cockpit-charts cockpit-empty-charts">{["告警趋势","告警级别分布","业务 GPU 负载"].map(label=><section key={label}><h3>{label}</h3></section>)}</div>
    </> : <>
    <dl className="ops-kpis">{data.metrics.map(m=><div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></div>)}</dl>
    <div className="cockpit-charts"><section><h3>告警趋势</h3><Trend values={data.trend}/></section><section><h3>告警级别分布</h3><Bars items={data.levels} max={Math.max(...data.levels.map(l=>l.value))}/></section><section><h3>业务 GPU 负载</h3><Bars items={data.load} max={100} unit="%"/></section></div>
    <div className="cockpit-bottom"><section><h3>算力节点状态</h3><div className="node-matrix">{data.nodes.map(n=><div key={n.name} className={n.online?"":"offline"}><strong>{n.name}</strong><span>{n.online?"GPU "+n.gpu+"%":"离线"}</span></div>)}</div></section>
    <section><h3>最新告警</h3><ul className="cockpit-feed" ref={feed} tabIndex={0}>{data.alerts.map(a=><li key={a.title}><span className={a.level==="严重"?"offline":""}>{a.level}</span><strong>{a.title}</strong><time>{a.time}</time></li>)}</ul></section></div>
    </>}
  </section>;
}
