import { useEffect, useState, type ReactNode } from "react";
import { Alert, Spin } from "antd";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import "./dashboard.css";

type Metric = { label: string; value: number | string };
type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; metrics: Metric[] };
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error();
  return value as Record<string, unknown>;
}
function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error();
  return value;
}
function percent(value: unknown): string {
  const ratio = number(value);
  if (ratio > 1) throw new Error();
  return `${Number((ratio * 100).toFixed(2))}%`;
}
const sources = [
  { title: "资产概况", path: "/cmdb/cis", to: "/cmdb", parse: (v: Record<string, unknown>) => [{ label: "配置项总数", value: number(v.total) }] },
  { title: "主机拓扑", path: "/cmdb/tree", to: "/cmdb", parse: (v: Record<string, unknown>) => {
    if (!Array.isArray(v.nodes)) throw new Error();
    const hosts = v.nodes.map(item => record(item).host_ci_id).filter(id => typeof id === "string" && id !== "");
    return [{ label: "拓扑主机数", value: new Set(hosts).size }];
  } },
  { title: "告警概况", path: "/alerts/stats", to: "/monitor/alerts", parse: (v: Record<string, unknown>) => {
    const g = record(v.global);
    return [{ label: "活动告警", value: number(g.active) }, { label: "严重告警", value: number(g.critical) }, { label: "重要告警", value: number(g.major) }, { label: "未认领告警", value: number(g.unclaimed) }, { label: "今日恢复", value: number(g.recovered_today) }];
  } },
  { title: "工单概况", path: "/tickets", to: "/service/entry", parse: (v: Record<string, unknown>) => [{ label: "工单总数", value: number(v.total) }] },
  { title: "采集覆盖", path: "/mon/task-stats", to: "/monitor/compute", parse: (v: Record<string, unknown>) => [
    { label: "采集任务", value: number(v.task_count) }, { label: "已覆盖主机", value: number(v.covered) }, { label: "采集覆盖率", value: percent(v.coverage) }, { label: "失败任务", value: number(v.failed) },
  ] },
  { title: "服务办理", path: "/catalog-stats", to: "/service/entry", parse: (v: Record<string, unknown>) => [{ label: "申请数量", value: number(v.apply_count) }, { label: "办结数量", value: number(v.finished_count) }] },
  { title: "资产质量", path: "/cmdb/quality", to: "/cmdb", parse: (v: Record<string, unknown>) => [{ label: "信息完整率", value: percent(v.completeness) }, { label: "匹配率", value: percent(v.match_rate) }, { label: "关系覆盖率", value: percent(v.coverage) }] },
];
function Panel({ source }: { source: typeof sources[number] }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    let active = true;
    api.get<unknown>(source.path).then(value => source.parse(record(value))).then(
      metrics => { if (active) setState({ kind: "ready", metrics }); },
      () => { if (active) setState({ kind: "failed" }); },
    );
    return () => { active = false; };
  }, [source]);
  let content: ReactNode;
  if (state.kind === "loading") content = <Spin aria-label="正在加载" />;
  else if (state.kind === "failed") content = <Alert type="error" message="数据加载失败，请稍后重试" />;
  else content = <table><thead><tr><th>指标</th><th className="n">数值</th></tr></thead><tbody>{state.metrics.map(metric => <tr key={metric.label}><td>{metric.label}</td><td className="n">{typeof metric.value === "number" ? metric.value.toLocaleString("zh-CN") : metric.value}</td></tr>)}</tbody></table>;
  return <section className="overview-panel" aria-label={source.title}><div className="ops-section-head"><h3>{source.title}</h3><Link to={source.to}>查看详情</Link></div>{content}</section>;
}
export default function OverviewPage() {
  return <div className="ops-overview"><div className="page-head"><h2 className="page-title">运维总览</h2></div><div className="overview-columns">{sources.map(source => <Panel key={source.path} source={source} />)}</div></div>;
}
