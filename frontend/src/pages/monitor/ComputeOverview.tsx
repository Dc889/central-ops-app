import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Descriptions, Drawer, Radio, Select, Spin, Table, Tag } from "antd";
import { Link } from "react-router-dom";
import { api, describeError, type Page } from "../../api/client";
import type { CiItem } from "../../api/types";
import { COLLECT_STATE, LEVEL, TARGET_DISPATCH, label } from "./dict";
import { LiveRefreshBar, useLiveMark, useLiveTask } from "./LiveRefresh";
import MetricChart, { fetchSeries, isGeneratedSeries, formatAxisTime, formatValue, latestValue, type SeriesPoint } from "./MetricChart";

interface OverviewTask {
  task_id: string; task_name: string; targets: string[]; interval_sec: number; deploy_status: string; plugin_disabled: boolean;
  target_states: { ci_id: string; dispatch_status: string; collect_state: string | null }[];
}
interface OverviewAlert {
  alert_id: string; ci_id: string | null; title: string; level: string; metric_code: string | null;
  recover_status: string; handle_status: string; shielded: boolean;
}
interface OverviewData {
  allHosts: CiItem[];
  hosts: CiItem[];
  tasks: OverviewTask[];
  alerts: OverviewAlert[];
  critical: number;
  temps: Record<string, SeriesPoint[]>;
  series: Record<string, SeriesPoint[]>;
  metric: string;
  scope: Scope;
}
type Scope = string;

const METRICS = [
  { value: "accel_temp", label: "算力卡核心温度", unit: "℃" },
  { value: "cpu_util", label: "CPU 使用率", unit: "%" },
  { value: "mem_util", label: "内存使用率", unit: "%" },
];
const DEFAULT_HOSTS = ["HOST000004", "HOST000005", "HOST000006", "HOST000007"];

function selectHosts(all: CiItem[], tasks: OverviewTask[], scope: Scope, temps: Record<string, SeriesPoint[]>): CiItem[] {
  const sorted = [...all].sort((a, b) => a.ci_id.localeCompare(b.ci_id));
  if (scope === "all") return sorted;
  if (scope.startsWith("biz:")) return sorted.filter((h) => h.biz_id === scope.slice(4));
  const actual = sorted.filter((h) => (temps[h.ci_id] ?? []).length > 0 && !isGeneratedSeries("accel_temp", h.ci_id));
  if (actual.length) return actual;
  const defaults = sorted.filter((h) => DEFAULT_HOSTS.includes(h.ci_id));
  if (defaults.length) return defaults;
  const ids = new Set(tasks.flatMap((t) => t.targets ?? []));
  const covered = sorted.filter((h) => ids.has(h.ci_id));
  return (covered.length ? covered : sorted).slice(0, 4);
}

function collection(h: CiItem, tasks: OverviewTask[]): { normal: boolean; text: string } {
  const related = tasks.filter((t) => t.targets?.includes(h.ci_id));
  if (!related.length) return { normal: false, text: "未配置采集" };
  const fast = related.filter((t) => t.interval_sec > 0 && t.interval_sec <= 10);
  const considered = fast.length ? fast : related;
  let normal = true;
  let text = "采集正常";
  for (const t of considered) {
    const s = t.target_states?.find((x) => x.ci_id === h.ci_id);
    if (t.deploy_status === "STOPPED" || s?.collect_state === "STOPPED") { normal = false; text = "采集已停止"; }
    else if (t.plugin_disabled || s?.collect_state !== "NORMAL") {
      normal = false;
      if (text === "采集正常") text = s?.collect_state ? label(COLLECT_STATE, s.collect_state) : "未开始采集";
    }
  }
  if (h.run_status === "OFFLINE") return { normal: false, text: "主机离线" };
  return { normal, text };
}

export default function ComputeOverview() {
  const [metric, setMetric] = useState("accel_temp");
  const [scope, setScope] = useState<Scope>("live");
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState("");
  const [hostId, setHostId] = useState<string | null>(null);
  const seq = useRef(0);
  const mark = useLiveMark();

  const load = useCallback(async () => {
    const id = ++seq.current;
    try {
      const [cis, tasks, alerts, stats] = await Promise.all([
        api.get<Page<CiItem>>("/cmdb/cis", { ci_type: "HOST", page: 1, page_size: 100 }),
        api.get<Page<OverviewTask>>("/mon/tasks", { page: 1, page_size: 100 }),
        api.get<Page<OverviewAlert>>("/alerts", { scope: "ALL", view: "ACTIVE", page: 1, page_size: 100 }),
        api.get<{ global: { critical: number } }>("/alerts/stats"),
      ]);
      const temps: Record<string, SeriesPoint[]> = {};
      const series: Record<string, SeriesPoint[]> = {};
      await Promise.all(cis.items.map(async (h) => {
        temps[h.ci_id] = await fetchSeries("accel_temp", h.ci_id);
      }));
      const hosts = selectHosts(cis.items, tasks.items, scope, temps);
      const hasActual = cis.items.some((h) => (temps[h.ci_id] ?? []).length > 0 && !isGeneratedSeries("accel_temp", h.ci_id));
      await Promise.all(hosts.map(async (h) => {
        series[h.ci_id] = metric === "accel_temp" ? temps[h.ci_id] : await fetchSeries(metric, h.ci_id);
        // 真实采集环境中，不将缺少采集记录的主机所返回的演示曲线当作实时数据。
        if (hasActual) {
          if (isGeneratedSeries("accel_temp", h.ci_id)) temps[h.ci_id] = [];
          if (isGeneratedSeries(metric, h.ci_id)) series[h.ci_id] = [];
        }
      }));
      if (id !== seq.current) return;
      setData({
        allHosts: cis.items, hosts, tasks: tasks.items,
        alerts: alerts.items.filter((a) => a.recover_status === "FIRING" && a.handle_status !== "CLOSED" && !a.shielded),
        critical: stats.global.critical, temps, series, metric, scope,
      });
      setError("");
      mark(true);
    } catch (e) {
      if (id !== seq.current) return;
      mark(false);
      setError(describeError(e));
    }
  }, [metric, scope, mark]);

  useEffect(() => {
    void load();
    return () => { seq.current += 1; };
  }, [load]);
  useLiveTask(load);

  const def = METRICS.find((m) => m.value === metric) ?? METRICS[0];
  const hosts = data?.hosts ?? [];
  const online = hosts.filter((h) => h.run_status !== "OFFLINE").length;
  let hottest: { host: CiItem; value: number } | null = null;
  for (const h of hosts) {
    const v = latestValue(data?.temps[h.ci_id]);
    if (v !== null && (!hottest || v > hottest.value)) hottest = { host: h, value: v };
  }
  const normalCount = hosts.filter((h) => collection(h, data?.tasks ?? []).normal).length;
  const selected = hosts.find((h) => h.ci_id === hostId) ?? null;
  const ready = !!data && data.metric === metric;
  const businesses = [...new Map((data?.allHosts ?? []).filter((h) => h.biz_id).map((h) => [h.biz_id!, { value: "biz:" + h.biz_id, label: h.biz_name ?? h.biz_id! }])).values()];

  return <div className="mon-overview">
    {error && <Alert type="error" showIcon style={{ marginBottom: 12 }} message={error + (data ? "，当前保留上次获取的数据" : "")} />}
    <dl className="mon-kpis">
      <div><dt>在线算力主机</dt><dd>{data ? <>{online}<small> / {hosts.length} 台</small></> : "—"}</dd><dd className="mon-kpi-note">{scope === "live" ? "实时采集主机范围" : scope === "all" ? "全部登记主机" : "所选业务系统主机"}</dd></div>
      <div><dt>当前最高温度</dt><dd className={hottest && hottest.value > 80 ? "status-abnormal" : undefined}>{formatValue(hottest?.value, "℃")}</dd><dd className="mon-kpi-note">{hottest ? hottest.host.ci_name + " · 告警阈值 80℃" : "告警阈值 80℃"}</dd></div>
      <div><dt>活跃紧急告警</dt><dd className={data?.critical ? "status-abnormal" : undefined}>{data ? <>{data.critical}<small> 条</small></> : "—"}</dd><dd className="mon-kpi-note"><Link to="/monitor/alerts?tab=overview">查看告警中心</Link></dd></div>
      <div><dt>采集状态</dt><dd className={data ? (normalCount === hosts.length && hosts.length > 0 ? "mon-ok-text" : "status-abnormal") : undefined}>{data ? (hosts.length === 0 ? "无采集主机" : normalCount === hosts.length ? "正常" : "异常") : "—"}</dd><dd className="mon-kpi-note">{data ? normalCount + " / " + hosts.length + " 台主机采集正常" : "—"}</dd></div>
    </dl>

    <div className="mon-overview-tools">
      <h3>主机实时监控</h3>
      <Select aria-label="监控主机范围" value={scope} onChange={setScope} style={{ width: 160 }}
        options={[{ value: "live", label: "实时采集主机" }, { value: "all", label: "全部算力主机" }, ...businesses]} />
      <Radio.Group aria-label="监控指标切换" value={metric} onChange={(e) => setMetric(e.target.value)} optionType="button"
        options={METRICS.map(({ value, label: text }) => ({ value, label: text }))} />
    </div>

    {!data && !error ? <div className="mon-overview-loading"><Spin /></div> : null}
    {data && !hosts.length ? <div className="wb-surface">暂无算力主机</div> : null}
    <div className="mon-host-grid">
      {hosts.map((h) => {
        const temp = latestValue(data?.temps[h.ci_id]);
        const hot = temp !== null && temp > 80;
        const points = ready ? data!.series[h.ci_id] ?? [] : [];
        const current = latestValue(points);
        const alerts = (data?.alerts ?? []).filter((a) => a.ci_id === h.ci_id);
        const primaryAlert = alerts.find((a) => a.metric_code === "accel_temp") ?? alerts[0];
        const coll = collection(h, data?.tasks ?? []);
        const last = points[points.length - 1];
        return <article key={h.ci_id} className={"mon-host" + (hot ? " overheat" : "")} onClick={(e) => {
          if ((e.target as HTMLElement).closest("a,button")) return;
          setHostId(h.ci_id);
        }}>
          <div className="mon-host-head">
            <div>
              <div className="mon-host-title">
                <button type="button" className="mon-host-name" onClick={() => setHostId(h.ci_id)}>{h.ci_name}</button>
                <Tag color={hot ? "error" : temp === null ? "default" : h.run_status === "OFFLINE" ? "default" : "success"}>
                  {hot ? "超温" : temp === null ? "无数据" : h.run_status === "OFFLINE" ? "离线" : "正常"}
                </Tag>
              </div>
              <div className="mon-host-meta">{h.ci_id}{h.ip ? " · " + h.ip : ""}{h.biz_name ? " · " + h.biz_name : ""}</div>
            </div>
            <div className="mon-host-value">
              <strong className={metric === "accel_temp" && hot ? "status-abnormal" : undefined}>{current === null ? "—" : <>{formatValue(current)}<small>{def.unit}</small></>}</strong>
              <span>{metric === "accel_temp" ? "当前最高卡温" : def.label}</span>
            </div>
          </div>
          {ready ? <MetricChart points={points} metricCode={metric} metricName={def.label} unit={def.unit} height={174} compact ariaLabel={h.ci_name + " " + def.label} />
            : <div className="metric-chart-empty" style={{ height: 198 }}><Spin size="small" /></div>}
          <div className="mon-host-foot">
            <span><span className={coll.normal ? "mon-ok-text" : "status-abnormal"}>{coll.text}</span>{last ? " · 采集时间 " + formatAxisTime(last.ts) : ""}</span>
            <span className="mon-host-actions">
              {primaryAlert
                ? <Link className="mon-alert-link" to={"/monitor/alerts?tab=overview&alert=" + encodeURIComponent(primaryAlert.alert_id)}>查看告警（{alerts.length}）</Link>
                : <span>无活动告警</span>}
              <Button type="link" size="small" className="mon-link" onClick={() => setHostId(h.ci_id)}>主机详情</Button>
            </span>
          </div>
        </article>;
      })}
    </div>
    <OverviewHostDrawer host={selected} metric={metric} points={selected && ready ? data!.series[selected.ci_id] ?? [] : []}
      alerts={(data?.alerts ?? []).filter((a) => a.ci_id === hostId)} onClose={() => setHostId(null)} />
  </div>;
}

function OverviewHostDrawer({ host, metric, points, alerts, onClose }: {
  host: CiItem | null; metric: string; points: SeriesPoint[]; alerts: OverviewAlert[]; onClose: () => void;
}) {
  const [detail, setDetail] = useState<{ host: { ci_id: string; device_model: string; run_status: string }; targets: { task_id: string; task_name: string; plugin_version: string; dispatch_status: string; collect_state: string | null }[] } | null>(null);
  const id = host?.ci_id;
  const load = useCallback(async () => {
    if (!id) return;
    try {
      const d = await api.get<NonNullable<typeof detail>>("/mon/hosts/" + id);
      setDetail(d);
    } catch { /* 保留已显示的主机信息 */ }
  }, [id]);
  useEffect(() => {
    if (!id) { setDetail(null); return; }
    let active = true;
    api.get<NonNullable<typeof detail>>("/mon/hosts/" + id).then((d) => { if (active) setDetail(d); }).catch(() => {});
    return () => { active = false; };
  }, [id]);
  useLiveTask(load, !!id);
  const def = METRICS.find((m) => m.value === metric) ?? METRICS[0];
  const current = detail?.host.ci_id === id ? detail : null;

  return <Drawer width={680} title={host ? "主机监控详情 · " + host.ci_name : "主机监控详情"} open={!!host} onClose={onClose}>
    {host && <>
      <LiveRefreshBar />
      <Descriptions column={2} size="small" items={[
        { key: "id", label: "主机编号", children: host.ci_id },
        { key: "ip", label: "IP 地址", children: host.ip ?? "—" },
        { key: "model", label: "型号", children: host.device_model ?? "—" },
        { key: "owner", label: "责任人", children: host.primary_maintainer ?? "—" },
      ]} />
      <h3 className="mon-subtitle">{def.label}</h3>
      <MetricChart points={points} metricCode={metric} metricName={def.label} unit={def.unit} />
      <h3 className="mon-subtitle">活动告警</h3>
      {alerts.length ? <Table size="small" rowKey="alert_id" pagination={false} dataSource={alerts} columns={[
        { title: "告警名称", dataIndex: "title", render: (v: string, a: OverviewAlert) => <Link to={"/monitor/alerts?tab=overview&alert=" + encodeURIComponent(a.alert_id)}>{v}</Link> },
        { title: "级别", dataIndex: "level", width: 80, render: (v: string) => label(LEVEL, v) },
      ]} /> : <span>无活动告警</span>}
      <h3 className="mon-subtitle">关联采集任务</h3>
      <Table size="small" rowKey="task_id" pagination={false} dataSource={current?.targets ?? []} locale={{ emptyText: "暂无采集任务" }} columns={[
        { title: "任务名称", dataIndex: "task_name" },
        { title: "下发结果", dataIndex: "dispatch_status", render: (v: string) => label(TARGET_DISPATCH, v) },
        { title: "采集状态", dataIndex: "collect_state", render: (v: string | null) => label(COLLECT_STATE, v) },
      ]} />
    </>}
  </Drawer>;
}
