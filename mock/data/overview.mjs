import { getTable } from "./tables.mjs";

export function getOverview(cis) {
  const nodes = cis.filter(ci => ci.ci_type === "HOST").map((ci,i) => {
    const online = ci.run_status === "ONLINE";
    return { name:ci.ci_name, business:ci.biz_name, owner:ci.primary_maintainer, online,
      cpu:online ? 28 + i * 11 % 55 : null, memory:online ? 42 + i * 9 % 41 : null, gpu:online ? 35 + i * 13 % 58 : null };
  });
  const online = nodes.filter(node => node.online);
  const businesses = [...new Set(nodes.map(node => node.business))];
  const assets = [["业务系统",businesses.length],["算力服务器",nodes.length],["在线服务器",online.length],["离线服务器",nodes.length-online.length],["网络设备",cis.filter(ci=>ci.ci_type==="NETDEV").length],["进程与服务",cis.filter(ci=>ci.ci_type==="SERVICE").length]].map(([label,value])=>({label,value}));
  const alertRows = getTable("/monitor/alerts","overview").rows;
  const ticketRows = getTable("/service/entry","tickets").rows;
  const alerts = alertRows.map(row => ({ title:row["告警名称"], level:row["级别"], time:row["发生时间"] }));
  const tickets = ticketRows.map(row => ({ title:row["服务项"], level:row["工单状态"], time:row["提交时间"] }));
  const active = alertRows.filter(row => row["状态"] !== "已恢复");
  const levels = ["严重","重要","次要"].map(label => ({label,value:active.filter(row => row["级别"] === label).length}));
  const now = new Date();
  const today = [String(now.getFullYear()).padStart(4,"0"),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
  const load = businesses.map(label=>{
    const subset = online.filter(n=>n.business===label);
    return {label,value:subset.length ? Math.round(subset.reduce((a,n)=>a+n.gpu,0)/subset.length) : 0};
  });
  const sla="97.5%";
  const metrics=[["资产总数",String(cis.length+businesses.length)],["节点在线率",nodes.length?(online.length/nodes.length*100).toFixed(1)+"%":"—"],["活动告警",String(active.length)],["今日工单",String(tickets.filter(t => t.time.startsWith(today)).length)],["SLA 达标率",sla]].map(([label,value])=>({label,value}));
  const trend=getTable("/monitor/alerts","analysis").rows.map(row=>({label:row["时间"].slice(11,16),value:row["告警数"]})).reverse();
  return {assets,nodes,alerts,tickets,levels,load,metrics,sla,trend};
}
