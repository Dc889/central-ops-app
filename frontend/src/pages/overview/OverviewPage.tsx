import {Alert,Spin} from "antd";
import {Link} from "react-router-dom";
import {Bars} from "./Charts";
import {useSnapshot,type Activity} from "./snapshot";
import "./dashboard.css";

function ActivityList({title,to,items}:{title:string;to:string;items:Activity[]}) {
  return <section className="overview-panel"><div className="ops-section-head"><h3>{title}</h3><Link to={to}>查看全部</Link></div>
    <table><thead><tr><th>名称</th><th>状态 / 级别</th><th>时间</th></tr></thead><tbody>{items.map(a=><tr key={a.title}><td>{a.title}</td><td className={a.level==="严重"?"status-abnormal":""}>{a.level}</td><td>{a.time}</td></tr>)}</tbody></table></section>;
}
function LoadCell({value}:{value:number|null}){
  return <td className="n">{value===null?"—":<span className="load-cell"><meter value={value} max={100}/>{value}%</span>}</td>;
}
export default function OverviewPage(){
  const {data,error}=useSnapshot();
  return <div className="ops-overview"><div className="page-head"><h2 className="page-title">运维总览</h2></div>
    {error?<Alert type="error" message={error}/>:!data?<Spin/>:<>
    <dl className="ops-kpis">{data.assets.map(m=><div key={m.label}><dt><Link to="/cmdb">{m.label}</Link></dt><dd>{m.value}</dd></div>)}</dl>
    <div className="overview-columns"><section className="overview-panel"><h3>算力节点负载</h3>
    <table><thead><tr><th>在线主机</th><th className="n">CPU</th><th className="n">内存</th><th className="n">GPU</th></tr></thead>
    <tbody>{data.nodes.filter(n=>n.online).map(n=><tr key={n.name}><td>{n.name}</td><LoadCell value={n.cpu}/><LoadCell value={n.memory}/><LoadCell value={n.gpu}/></tr>)}</tbody></table></section>
    <section className="overview-panel"><h3>实时告警分布</h3><Bars items={data.levels} max={Math.max(...data.levels.map(l=>l.value))}/>
    <h3>工单 SLA 达标率</h3><Bars items={[{label:"本月",value:parseFloat(data.sla)}]} max={100} unit="%"/>
    <h3>离线服务器</h3><table><thead><tr><th>主机</th><th>所属业务</th><th>主维护人</th><th>状态</th></tr></thead><tbody>{data.nodes.filter(n=>!n.online).map(n=><tr key={n.name}><td>{n.name}</td><td>{n.business}</td><td>{n.owner??"—"}</td><td className="status-abnormal">离线</td></tr>)}</tbody></table></section></div>
    <div className="overview-columns"><ActivityList title="最近告警" to="/monitor/alerts" items={data.alerts}/><ActivityList title="最近工单" to="/service/entry" items={data.tickets}/></div>
    </>}
  </div>;
}
