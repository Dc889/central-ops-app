import { useState, useEffect } from "react";
import { api } from "../../api/client";
export interface Measure {label:string;value:number}
export interface Activity {title:string;level:string;time:string}
export interface Snapshot {
  assets:Measure[]; metrics:{label:string;value:string}[]; nodes:{name:string;business:string;owner:string|null;online:boolean;cpu:number|null;memory:number|null;gpu:number|null}[];
  levels:Measure[];load:Measure[];alerts:Activity[];tickets:Activity[];sla:string;trend:Measure[];
}
export function useSnapshot() {
  const [data,setData]=useState<Snapshot>();
  const [error,setError]=useState("");
  useEffect(()=>{
    let mounted=true;
    api.get<Snapshot>("/workbench/overview").then(v=>{if(mounted)setData(v)},()=>{if(mounted)setError("运行数据加载失败")});
    return ()=>{mounted=false};
  },[]);
  return {data,error};
}
