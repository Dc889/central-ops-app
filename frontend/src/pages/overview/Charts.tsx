import type { Measure } from "./snapshot";
export function Bars({items,max,unit=""}:{items:Measure[];max:number;unit?:string}) {
  return <div className="ops-bars">{items.map(item=><div key={item.label}><span>{item.label}</span><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="8" fill="currentColor" opacity=".12"/><rect width={100*item.value/Math.max(1,max)} height="8" fill="currentColor"/></svg><b>{item.value}{unit}</b></div>)}</div>;
}
export function Trend({values}:{values:Measure[]}) {
  const max=Math.max(10,Math.ceil(Math.max(...values.map(v=>v.value))/10)*10);
  const y=(v:number)=>104-v/max*90;
  const points=values.map((v,i)=>[22+i*248/Math.max(1,values.length-1),y(v.value)]);
  return <svg role="img" aria-label="告警数趋势" className="ops-trend" viewBox="0 0 280 130">
    {[0,max/2,max].map(v=><g key={v}><text x="0" y={y(v)+4}>{v}</text><path d={"M22 "+y(v)+"h248"} stroke="currentColor" opacity=".18"/></g>)}
    <polyline points={points.map(p=>p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5"/>
    {points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r="2.6" fill="currentColor"><title>{values[i].label} · {values[i].value} 条</title></circle>)}
    <text x="22" y="126">{values[0]?.label}</text><text x="269" y="126" textAnchor="end">{values[values.length-1]?.label}</text>
  </svg>;
}
