import { useState, useEffect } from "react";
import { runtimeError } from "../workbench/runtimeError";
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
  const [loading,setLoading]=useState(true);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let mounted=true;
    setError(""); setData(undefined); setLoading(true);
    api.get<Snapshot>("/workbench/overview").then(v=>{if(mounted)setData(v)},(e: unknown)=>{if(mounted)setError(runtimeError(e))}).finally(()=>{if(mounted)setLoading(false)});
    return ()=>{mounted=false};
  },[revision]);
  return {data,error,loading,reload:()=>setRevision(v=>v+1)};
}
