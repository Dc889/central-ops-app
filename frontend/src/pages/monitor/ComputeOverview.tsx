import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Descriptions, Drawer, Input, Pagination, Radio, Select, Spin, Switch, Table, Tag } from "antd";
import { Link } from "react-router-dom";
import { api, describeError, type Page } from "../../api/client";
import type { CiItem } from "../../api/types";
import { COLLECT_STATE, LEVEL, TARGET_DISPATCH, label } from "./dict";
import { LiveRefreshBar, useLiveMark, useLiveTask } from "./LiveRefresh";
import MetricChart, { fetchSeries, isGeneratedSeries, isGenerated as isGeneratedPoints, formatAxisTime, formatValue, latestValue, type SeriesPoint } from "./MetricChart";

interface OverviewTask {
  task_id: string; task_name: string; targets: string[]; interval_sec: number; deploy_status: string; plugin_disabled: boolean;
  target_states: { ci_id: string; dispatch_status: string; collect_state: string | null }[];
}
interface OverviewAlert {
  alert_id: string; ci_id: string | null; title: string; level: string; metric_code: string | null;
  recover_status: string; handle_status: string; shielded: boolean;
  card_id?: string | null; object_key?: string | null; last_value?: number | null;
}
interface TreeNode {
  id?: string; key?: string; name?: string; label?: string;
  cluster_id?: string; cluster_name?: string; module_id?: string; ci_id?: string; host_ci_id?: string; children?: TreeNode[];
}
function clusterIndex(nodes: TreeNode[]) {
  const index = new Map<string, Pick<CiItem,"cluster_id" | "cluster_name">>();
  function visit(node: TreeNode, depth: number, parent?: Pick<CiItem,"cluster_id" | "cluster_name">) {
    const id = node.id ?? node.key;
    const group = depth === 1 ? {cluster_id:node.cluster_id ?? id, cluster_name:node.cluster_name ?? node.name ?? node.label} : parent;
    const member = depth === 2 ? node.module_id ?? id : node.ci_id ?? id;
    if (group && member && depth >= 2) index.set(member,group);
    node.children?.forEach(child => visit(child,depth+1,group));
  }
  nodes.forEach(node => {
    if (node.host_ci_id && (node.cluster_id || node.cluster_name)) {
      const group = { cluster_id: node.cluster_id, cluster_name: node.cluster_name };
      index.set(node.host_ci_id, group);
      if (node.module_id) index.set(node.module_id, group);
    }
    visit(node, 0);
  });
  return index;
}
interface Reading { ci_id: string; slot_no: number; card_id: string; value: number }
const clusterKey = (h: CiItem) => h.cluster_id || h.cluster_name || "ungrouped";
const clusterName = (h: CiItem) => h.cluster_name || h.cluster_id || "未分组主机";
interface HostCard {
  value?: number;
  card_id: string; slot_no: number; chip_model: string | null; health_status: string;
}
type Scope = string;
type View = "cards" | "list";
interface Controls {
  scope: Scope; view: View; sort: "fixed" | "value"; abnormal: boolean; page: number;
}
interface Loaded {
  points: SeriesPoint[]; generated: boolean; actual: boolean;
}
interface OverviewCache {
  generated: Map<string, boolean>;
  known: Map<string, { actual: boolean; signature: string }>;
  latest: Map<string, number | null>;
  cards: Map<string, { at: number; cards: HostCard[]; cluster_id?: string; cluster_name?: string }>;
}
interface OverviewData {
  allHosts: CiItem[];
  hosts: CiItem[];
  visible: CiItem[];
  filteredCount: number;
  page: number;
  tasks: OverviewTask[];
  alerts: OverviewAlert[];
  critical: number;
  temps: Record<string, SeriesPoint[]>;
  series: Record<string, SeriesPoint[]>;
  latest: Map<string, number | null>;
  cards: Map<string, { at: number; cards: HostCard[]; cluster_id?: string; cluster_name?: string }>;
  metric: string;
  scope: Scope;
}

const METRICS = [
  { value: "accel_temp", label: "算力卡核心温度", unit: "℃", threshold: 80 },
  { value: "cpu_util", label: "CPU 使用率", unit: "%", threshold: 90 },
  { value: "mem_util", label: "内存使用率", unit: "%", threshold: 90 },
];
// 大规模集群按采集任务确定实时范围，避免打开页面时逐台探测全部主机。
const LARGE_CLUSTER_THRESHOLD = 20;
const DEFAULT_HOSTS = ["HOST000004", "HOST000005", "HOST000006", "HOST000007"];
const PAGE_SIZE: Record<View, number> = { cards: 8, list: 20 };
const collator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "variant" });

function compareText(a: string | null | undefined, b: string | null | undefined): number {
  const x = a ?? "", y = b ?? "";
  return collator.compare(x, y) || (x < y ? -1 : x > y ? 1 : 0);
}
function compareHosts(a: CiItem, b: CiItem): number {
  return compareText(clusterName(a), clusterName(b)) || compareText(a.ci_name, b.ci_name) || compareText(a.ci_id, b.ci_id);
}
function latestKey(metric: string, ci: string): string {
  return metric + "|" + ci;
}

async function allPages<T>(path: string, query: Record<string, string>, idOf: (item: T) => string): Promise<T[]> {
  const first = await api.get<Page<T>>(path, { ...query, page: 1, page_size: 100 });
  const result = new Map<string, T>(first.items.map((item) => [idOf(item), item]));
  const total = first.total ?? first.items.length;
  let count = first.items.length;
  for (let page = 2; count < total; page++) {
    const next = await api.get<Page<T>>(path, { ...query, page, page_size: 100 });
    if (!next.items.length) break;
    const before = result.size;
    for (const item of next.items) result.set(idOf(item), item);
    if (result.size === before) break;
    count += next.items.length;
  }
  return [...result.values()];
}

async function runLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>, cancelled: () => boolean): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !cancelled()) {
      const item = items[next++];
      await fn(item);
    }
  }));
}

function selectHosts(all: CiItem[], tasks: OverviewTask[], scope: Scope, known: OverviewCache["known"], taskScope: Set<string> | null = null): CiItem[] {
  const sorted = [...all].sort(compareHosts);
  if (scope.startsWith("cluster:")) return sorted.filter(h => clusterKey(h) === scope.slice(8));
  if (scope === "all") return sorted;
  if (scope.startsWith("biz:")) return sorted.filter((h) => h.biz_id === scope.slice(4));
  const actual = taskScope ? sorted.filter((h) => taskScope.has(h.ci_id)) : sorted.filter((h) => known.get(h.ci_id)?.actual);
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

function over(value: number | null | undefined, threshold: number): boolean {
  return value !== null && value !== undefined && value > threshold;
}

function cardAlerts(h: CiItem, card: HostCard, alerts: OverviewAlert[]): OverviewAlert[] {
  return alerts.filter((a) => {
    if (a.ci_id !== h.ci_id) return false;
    const ref = a.card_id == null ? "" : String(a.card_id);
    if (ref) return ref === card.card_id || ref === String(card.slot_no);
    return a.object_key === h.ci_id + ":" + card.slot_no;
  });
}

function CardSlots({ host, cards, alerts, noData, expanded = false, onSelect, selected }: {
  host: CiItem; cards?: HostCard[]; alerts: OverviewAlert[]; noData: boolean; expanded?: boolean; onSelect: (slot: number) => void; selected?: number;
}) {
  if (!cards) return <span className="mon-slot-empty">—</span>;
  if (!cards.length) return <span className="mon-slot-empty">未登记算力卡</span>;
  const sorted = [...cards].sort((a, b) => Number(a.slot_no) - Number(b.slot_no) || compareText(a.card_id, b.card_id));
  return <div className={"mon-slots" + (expanded ? " expanded" : "")} aria-label={host.ci_name + " 算力卡槽"}>
    {sorted.map((card) => {
      const related = cardAlerts(host, card, alerts);
      const severe = card.health_status === "FAULT" || related.some((a) => a.level === "CRITICAL" || a.level === "MAJOR");
      const state = card.value !== undefined ? (card.value > 80 ? "error" : card.value >= 75 ? "warning" : "normal") : severe ? "error" : related.length ? "warning" : (noData && card.health_status !== "HEALTHY") || host.run_status === "OFFLINE" ? "unknown" : card.health_status === "HEALTHY" ? "normal" : "unknown";
      const text = card.value !== undefined ? formatValue(card.value, "℃") : card.health_status === "FAULT" ? "故障" : related.length
        ? related.map((a) => {
          const unit = METRICS.find((m) => m.value === a.metric_code)?.unit ?? "";
          return a.title + (a.last_value != null ? " " + formatValue(Number(a.last_value), unit) : "");
        }).join("；")
        : state === "unknown" ? "暂无实时数据" : "正常";
      return <button type="button" aria-pressed={expanded ? selected === card.slot_no : undefined} onClick={e => { e.stopPropagation(); onSelect(card.slot_no); }} key={card.card_id} data-slot={card.slot_no} className={"mon-slot " + state}
        title={"卡槽 " + card.slot_no + (card.chip_model ? " · " + card.chip_model : "") + " · " + text}>
        {"卡" + card.slot_no}{card.value !== undefined && <small>{formatValue(card.value, "℃")}</small>}
      </button>;
    })}
  </div>;
}

export default function ComputeOverview() {
  const [metric, setMetric] = useState("accel_temp");
  const [controls, setControls] = useState<Controls>({ scope: "live", view: "cards", sort: "fixed", abnormal: false, page: 1 });
  const [keyword, setKeyword] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState("");
  const [hostId, setHostId] = useState<string | null>(null);
  const [slot, setSlot] = useState(1);
  const seq = useRef(0);
  const inFlight = useRef(0);
  const cache = useRef<OverviewCache>({ known: new Map(), latest: new Map(), cards: new Map(), generated: new Map() });
  const selectedRef = useRef<string | null>(null);
  const mark = useLiveMark();
  const { scope, view, sort, abnormal, page } = controls;

  const change = (patch: Partial<Controls>) => setControls((c) => ({ ...c, page: 1, ...patch }));

  useEffect(() => {
    selectedRef.current = hostId;
  }, [hostId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = keyword.trim().toLowerCase();
      if (next !== search) {
        setSearch(next);
        setControls((c) => c.page === 1 ? c : { ...c, page: 1 });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [keyword, search]);

  const load = useCallback(async (silent = false) => {
    if (silent && inFlight.current === seq.current) return;
    const id = ++seq.current;
    inFlight.current = id;
    const cancelled = () => id !== seq.current;
    try {
      const [allHosts, tasks, allAlerts, stats, tree] = await Promise.all([
        allPages<CiItem>("/cmdb/cis", { ci_type: "HOST", sort: "ci_id:asc" }, (h) => h.ci_id),
        allPages<OverviewTask>("/mon/tasks", {}, (t) => t.task_id),
        allPages<OverviewAlert>("/alerts", { scope: "ALL", view: "ACTIVE" }, (a) => a.alert_id),
        api.get<{ global: { critical: number } }>("/alerts/stats"),
        api.get<{nodes:TreeNode[]}>("/cmdb/tree").then(d => clusterIndex(d.nodes)).catch(() => new Map()),
      ]);
      if (cancelled()) return;
      const alerts = allAlerts.filter((a) => a.recover_status === "FIRING" && a.handle_status !== "CLOSED" && !a.shielded);
      const byHost = new Map<string, OverviewAlert[]>();
      for (const a of alerts) {
        if (!a.ci_id) continue;
        const list = byHost.get(a.ci_id);
        if (list) list.push(a); else byHost.set(a.ci_id, [a]);
      }
      const signatures = new Map<string, string[]>();
      for (const t of tasks) for (const ci of t.targets ?? []) {
        const list = signatures.get(ci) ?? [];
        list.push(t.task_id + ":" + t.deploy_status + ":" + t.plugin_disabled);
        signatures.set(ci, list);
      }
      const signature = (ci: string) => (signatures.get(ci) ?? []).sort().join(",");
      const existing = new Set(allHosts.map((h) => h.ci_id));
      const known = new Map([...cache.current.known].filter(([ci]) => existing.has(ci)));
      const latest = new Map([...cache.current.latest].filter(([key]) => existing.has(key.split("|")[1])));
      const cards = new Map(cache.current.cards);
      const generated = new Map(cache.current.generated);
      await runLimited(allHosts, 8, async (h) => {
        const group = tree.get(h.ci_id) ?? tree.get(h.module_id ?? "");
        h.cluster_id ??= group?.cluster_id;
        h.cluster_name ??= group?.cluster_name;
        const cached = cards.get(h.ci_id);
        if (cached && Date.now() - cached.at < 30000) {
          h.cluster_id ??= cached.cluster_id;
          h.cluster_name ??= cached.cluster_name;
          return;
        }
        try {
          const d = await api.get<{ cards?: HostCard[]; detail?: Partial<CiItem>; ci?: Partial<CiItem> }>("/cmdb/cis/" + encodeURIComponent(h.ci_id));
          const module = tree.get(d.detail?.module_id ?? d.ci?.module_id ?? "");
          h.cluster_id ??= d.detail?.cluster_id ?? d.ci?.cluster_id ?? module?.cluster_id;
          h.cluster_name ??= d.detail?.cluster_name ?? d.ci?.cluster_name ?? module?.cluster_name;
          cards.set(h.ci_id, { at: Date.now(), cluster_id:h.cluster_id, cluster_name:h.cluster_name, cards: d.cards ?? [] });
        } catch { /* 卡槽资料读取失败不影响主机监控 */ }
      }, cancelled);
      if (cancelled()) return;

      const requests = new Map<string, Promise<Loaded>>();

      const getSeries = (code: string, ci: string): Promise<Loaded> => {
        const key = latestKey(code, ci);
        const previous = requests.get(key);
        if (previous) return previous;
        const request = fetchSeries(code, ci).then((points) => {
          const isFake = isGeneratedSeries(code, ci);
          generated.set(key, isFake);
          return { points, generated: isFake, actual: points.length > 0 && !isFake };
        });
        requests.set(key, request);
        return request;
      };

      // 仅首次进入、新增主机或采集任务配置变化时识别实时采集范围。
      // 常规刷新沿用已确定的主机集合，只更新当前页数据。
      const large = allHosts.length > LARGE_CLUSTER_THRESHOLD;
      const taskScope = large ? new Set(tasks.filter((t) => t.deploy_status !== "NOT_DISPATCHED").flatMap((t) => t.targets ?? [])) : null;
      const discover = large ? [] : allHosts.filter((h) => {
        const k = known.get(h.ci_id);
        return !k || (!k.actual && k.signature !== signature(h.ci_id));
      }).sort(compareHosts);
      if (discover.length) {
        await runLimited(discover, 8, async (h) => {
          const d = await getSeries("accel_temp", h.ci_id);
          known.set(h.ci_id, { actual: d.actual, signature: signature(h.ci_id) });
          latest.set(latestKey("accel_temp", h.ci_id), d.generated ? null : latestValue(d.points));
        }, cancelled);
      }
      if (cancelled()) return;

      const def = METRICS.find((m) => m.value === metric) ?? METRICS[0];
      const valueOf = (code: string, ci: string) => latest.get(latestKey(code, ci)) ?? null;
      const isAbnormal = (h: CiItem) => cards.get(h.ci_id)?.cards.some(c => c.health_status === "FAULT" || (c.value ?? 0) >= 75) || (byHost.get(h.ci_id)?.length ?? 0) > 0
        || over(valueOf("accel_temp", h.ci_id), 80)
        || (metric !== "accel_temp" && over(valueOf(metric, h.ci_id), def.threshold));

      const temps: Record<string, SeriesPoint[]> = {};
      const series: Record<string, SeriesPoint[]> = {};
      const loaded = new Map<string, { temp: Loaded; selected: Loaded }>();

      const fetchHost = async (h: CiItem) => {
        if (loaded.has(h.ci_id)) return;
        const ci = h.ci_id;
        const temp = await getSeries("accel_temp", ci);
        const selected = metric === "accel_temp" ? temp : await getSeries(metric, ci);
        loaded.set(ci, { temp, selected });
        const previous = known.get(ci);
        // 已纳入实时范围的主机保持原位置；新出现真实数据的主机再加入。
        known.set(ci, { actual: !!previous?.actual || temp.actual, signature: signature(ci) });
        latest.set(latestKey("accel_temp", ci), temp.generated ? null : latestValue(temp.points));
        latest.set(latestKey(metric, ci), selected.generated ? null : latestValue(selected.points));
      };

      const size = PAGE_SIZE[view];
      const computePage = () => {
        const hosts = selectHosts(allHosts, tasks, scope, known, taskScope);
        const filtered = hosts.filter((h) => {
          if (search && ![h.ci_name, h.ci_id, h.ip].some((v) => (v ?? "").toLowerCase().includes(search))) return false;
          return !abnormal || isAbnormal(h);
        });
        if (sort === "value") {
          filtered.sort((a, b) => {
            const x = valueOf(metric, a.ci_id), y = valueOf(metric, b.ci_id);
            if (x === null && y === null) return compareHosts(a, b);
            if (x === null) return 1;
            if (y === null) return -1;
            return y - x || compareHosts(a, b);
          });
        }
        const currentPage = Math.min(Math.max(1, page), Math.max(1, Math.ceil(filtered.length / size)));
        return { hosts, filteredCount: filtered.length, page: currentPage, visible: filtered.slice((currentPage - 1) * size, currentPage * size) };
      };

      let result = computePage();
      for (let pass = 0; pass < 2; pass++) {
        await runLimited(result.visible, 8, fetchHost, cancelled);
        if (cancelled()) return;

        const next = computePage();
        result = next;
        if (next.visible.every((h) => loaded.has(h.ci_id))) break;
      }

      const drawerId = selectedRef.current;
      if (drawerId && !loaded.has(drawerId)) {
        const drawerHost = allHosts.find((h) => h.ci_id === drawerId);
        if (drawerHost) await fetchHost(drawerHost);
      }
      // 极端情况下第二轮仍有未加载主机，补齐当前页。
      await runLimited(result.visible.filter((h) => !loaded.has(h.ci_id)), 8, fetchHost, cancelled);
      if (cancelled()) return;

      for (const [ci, d] of loaded) {
        temps[ci] = d.temp.generated ? [] : d.temp.points;
        series[ci] = d.selected.generated ? [] : d.selected.points;
      }

      const readings = result.visible.length ? await api.get<{items: Reading[]}>("/mon/cards/latest", {
        metric_code: "accel_temp", ci_ids: result.visible.map(h => h.ci_id).join(",")
      }).then(d => d.items ?? []).catch(() => []) : [];
      if (cancelled()) return;
      const valuesByCard = new Map(readings.filter(r => Number.isFinite(r.value)).map(r => [JSON.stringify([r.ci_id,r.card_id,r.slot_no]), r.value]));
      const currentCards = new Map([...cards].map(([id, row]) => [id, { ...row, cards: row.cards.map(card => ({
        ...card, value: valuesByCard.get(JSON.stringify([id,card.card_id,card.slot_no]))
      })) }]));
      for (const [key, fake] of generated) if (fake) latest.set(key, null);
      cache.current = { known, latest, cards: currentCards, generated };
      setData({
        allHosts: [...allHosts].sort(compareHosts), ...result,
        tasks, alerts, critical: stats.global.critical, temps, series, latest, cards: currentCards, metric, scope,
      });
      setError("");
      mark(true);
    } catch (e) {
      if (id !== seq.current) return;
      mark(false);
      setError(describeError(e));
    } finally {
      if (inFlight.current === id) inFlight.current = 0;
    }
  }, [metric, scope, view, sort, abnormal, page, search, mark]);

  useEffect(() => {
    void load();
    return () => { seq.current += 1; inFlight.current = 0; };
  }, [load]);
  useLiveTask(load);

  const def = METRICS.find((m) => m.value === metric) ?? METRICS[0];
  const hosts = data?.hosts ?? [];
  const visible = (data?.visible ?? []).slice(0, PAGE_SIZE[view]);
  const online = hosts.filter((h) => h.run_status !== "OFFLINE").length;
  const valueOf = (code: string, ci: string): number | null => {
    const v = data?.latest.get(latestKey(code, ci));
    if (v !== null && v !== undefined) return v;
    if (code === "accel_temp") return latestValue(data?.temps[ci]);
    if (code === metric) return latestValue(data?.series[ci]);
    return null;
  };
  let hottest: { host: CiItem; value: number } | null = null;
  for (const h of hosts) {
    const v = valueOf("accel_temp", h.ci_id);
    if (v !== null && (!hottest || v > hottest.value)) hottest = { host: h, value: v };
  }
  const normalCount = hosts.filter((h) => collection(h, data?.tasks ?? []).normal).length;
  const selected = data?.allHosts.find((h) => h.ci_id === hostId) ?? null;
  const ready = !!data && data.metric === metric;
  const businesses = [...new Map((data?.allHosts ?? []).filter((h) => h.biz_id).map((h) => [h.biz_id!, { value: "biz:" + h.biz_id, label: h.biz_name ?? h.biz_id! }])).values()];
  const alertsOf = (h: CiItem) => (data?.alerts ?? []).filter((a) => a.ci_id === h.ci_id);
  const statusOf = (h: CiItem): { color: string; text: string } => {
    const temp = valueOf("accel_temp", h.ci_id);
    if (over(temp, 80)) return { color: "error", text: "超温" };
    if (h.run_status === "OFFLINE") return { color: "default", text: "离线" };
    if (metric !== "accel_temp" && over(valueOf(metric, h.ci_id), def.threshold)) return { color: "error", text: "超阈值" };
    if (alertsOf(h).length) return { color: "warning", text: "有告警" };
    if (temp === null) return { color: "default", text: "无数据" };
    return { color: "default", text: "正常" };
  };

  const openHost = (id: string, clicked?: number) => {
    const host = data?.allHosts.find(h => h.ci_id === id);
    const cards = [...(data?.cards.get(id)?.cards ?? [])].sort((a,b) => a.slot_no - b.slot_no);
    setSlot(clicked ?? cards.find(c => (c.value ?? 0) >= 75 || c.health_status === "FAULT" || (host && cardAlerts(host,c,alertsOf(host)).length))?.slot_no ?? cards[0]?.slot_no ?? 1);
    selectedRef.current = id;
    setHostId(id);
  };

  useEffect(() => {
    if (hostId && data && !(hostId in data.series)) void load(false);
    // 仅在打开不在当前页的主机详情时补取数据。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId]);

  return <div className="mon-overview">
    {error && <Alert type="error" showIcon style={{ marginBottom: 12 }} message={error + (data ? "，当前保留上次获取的数据" : "")} />}
    <dl className="mon-kpis">
      <div><dt>在线算力主机</dt><dd>{data ? <>{online}<small> / {hosts.length} 台</small></> : "—"}</dd><dd className="mon-kpi-note">{scope === "live" ? "实时采集主机范围" : scope === "all" ? "全部登记主机" : "所选业务系统主机"}</dd></div>
      <div><dt>当前最高温度</dt><dd className={hottest && hottest.value > 80 ? "status-abnormal" : undefined}>{formatValue(hottest?.value, "℃")}</dd><dd className="mon-kpi-note">{hottest ? hottest.host.ci_name + " · 告警阈值 80℃" : "告警阈值 80℃"}</dd></div>
      <div><dt>活跃紧急告警</dt><dd className={data?.critical ? "status-abnormal" : undefined}>{data ? <>{data.critical}<small> 条</small></> : "—"}</dd><dd className="mon-kpi-note"><Link to="/monitor/alerts?tab=overview">查看告警中心</Link></dd></div>
      <div><dt>采集状态</dt><dd className={data ? (normalCount === hosts.length ? undefined : "status-abnormal") : undefined}>{data ? (hosts.length === 0 ? "无采集主机" : normalCount === hosts.length ? "正常" : "异常") : "—"}</dd><dd className="mon-kpi-note">{data ? normalCount + " / " + hosts.length + " 台主机采集正常" : "—"}</dd></div>
    </dl>

    <div className="mon-clusters">{data && [["all", "全部集群"], ...new Map(data.allHosts.map(h => ["cluster:" + clusterKey(h), clusterName(h)])).entries()].map(([key, name]) => {
      const members = data.allHosts.filter(h => key === "all" || "cluster:" + clusterKey(h) === key);
      const cards = members.flatMap(h => (data.cards.get(h.ci_id)?.cards ?? []).map(c => ({ h, c })));
      const values = cards.flatMap(({c}) => c.value === undefined ? [] : [c.value]);
      const faults = cards.filter(({h,c}) => (c.value ?? 0) >= 75 || c.health_status === "FAULT" || cardAlerts(h,c,data.alerts).length).length;
      return <button type="button" key={key} aria-pressed={scope === key} onClick={() => change({scope:key})}><strong>{name}</strong><span>{members.length} 台主机 · {cards.length} 张卡 · 异常 {faults} 张</span><span>当前页最高温 {values.length ? formatValue(Math.max(...values), "℃") : "—"}</span></button>;
    })}</div>
    <div className="mon-overview-toolbar">
      <div className="mon-overview-tools">
        <h3>主机实时监控</h3>
        <Select aria-label="监控主机范围" value={scope} onChange={(v) => change({ scope: v })} style={{ width: 160 }}
          options={[{ value: "live", label: "实时采集主机" }, { value: "all", label: "全部算力主机" }, ...businesses, ...new Map((data?.allHosts ?? []).map(h => [clusterKey(h), {value:"cluster:" + clusterKey(h), label:clusterName(h)}])).values()]} />
        <Radio.Group aria-label="监控指标切换" value={metric} onChange={(e) => { setMetric(e.target.value); change({}); }} optionType="button"
          options={METRICS.map(({ value, label: text }) => ({ value, label: text }))} />
        <Radio.Group aria-label="监控视图切换" value={view} onChange={(e) => change({ view: e.target.value as View })} optionType="button"
          options={[{ value: "cards", label: "卡片墙" }, { value: "list", label: "高密度列表" }]} />
      </div>
      <div className="mon-overview-filters">
        <Input allowClear aria-label="搜索监控主机" placeholder="搜索主机名、编号或 IP" value={keyword}
          onChange={(e) => setKeyword(e.target.value)} style={{ width: 260 }} />
        <label className="mon-abnormal-switch">
          <Switch size="small" aria-label="仅看异常" checked={abnormal} onChange={(v) => change({ abnormal: v })} />
          <span>仅看异常</span>
        </label>
        <div className="mon-sort">
          <Select aria-label="主机排序" value={sort} onChange={(v) => change({ sort: v })} style={{ width: 160 }}
            options={[{ value: "fixed", label: "按集群和主机名" }, { value: "value", label: "按数值从高到低" }]} />
        </div>
      </div>
    </div>

    {!data && !error ? <div className="mon-overview-loading"><Spin /></div> : null}
    {data && !visible.length ? <div className="wb-surface mon-overview-empty">
      <span>{hosts.length ? "没有符合条件的主机" : "暂无算力主机"}</span>
      {(keyword || abnormal) && <Button type="link" onClick={() => { setKeyword(""); setSearch(""); change({ abnormal: false }); }}>清除筛选</Button>}
      {search && scope !== "all" && <Button type="link" onClick={() => change({ scope: "all" })}>在全部算力主机中搜索</Button>}
    </div> : null}

    {view === "cards" ? <div className="mon-host-grid">
      {visible.map((h) => {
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
          openHost(h.ci_id);
        }}>
          <div className="mon-host-head">
            <div>
              <div className="mon-host-title">
                <button type="button" className="mon-host-name" onClick={() => openHost(h.ci_id)}>{h.ci_name}</button>
                <Tag color={statusOf(h).color}>{statusOf(h).text}</Tag>
              </div>
              <div className="mon-host-meta">{h.ci_id}{h.ip ? " · " + h.ip : ""}{" · " + clusterName(h)}</div>
            </div>
            <div className="mon-host-value">
              <strong className={metric === "accel_temp" && hot ? "status-abnormal" : undefined}>{current === null ? "—" : <>{formatValue(current)}<small>{def.unit}</small></>}</strong>
              <span>{metric === "accel_temp" ? "当前最高卡温" : def.label}</span>
            </div>
          </div>
          <CardSlots host={h} cards={data?.cards.get(h.ci_id)?.cards} alerts={alerts} noData={!points.length} onSelect={s => openHost(h.ci_id,s)} />
          {ready ? <MetricChart points={points} metricCode={metric} metricName={def.label} unit={def.unit} height={174} compact ariaLabel={h.ci_name + " " + def.label} />
            : <div className="metric-chart-empty" style={{ height: 198 }}><Spin size="small" /></div>}
          <div className="mon-host-foot">
            <span><span className={coll.normal ? undefined : "status-abnormal"}>{coll.text}</span>{last ? " · 采集时间 " + formatAxisTime(last.ts) : ""}</span>
            <span className="mon-host-actions">
              {primaryAlert
                ? <Link className="mon-alert-link" to={"/monitor/alerts?tab=overview&alert=" + encodeURIComponent(primaryAlert.alert_id)}>查看告警（{alerts.length}）</Link>
                : <span>无活动告警</span>}
              <Button type="link" size="small" className="mon-link" onClick={() => openHost(h.ci_id)}>主机详情</Button>
            </span>
          </div>
        </article>;
      })}
    </div> : visible.length > 0 ? <div className="mon-dense-wrap">
      <div className="mon-dense-head">
        <span>本页 {visible.length} 台主机 · {visible.reduce((n, h) => n + (data?.cards.get(h.ci_id)?.cards.length ?? 0), 0)} 张算力卡</span>
        <span className="mon-slot-legend">
          <span><i className="normal" />正常</span><span><i className="error" />故障 / 严重告警</span>
          <span><i className="warning" />其他告警</span><span><i className="unknown" />无实时数据</span>
        </span>
      </div>
      <Table<CiItem> className="mon-dense" size="small" rowKey="ci_id" pagination={false} dataSource={visible} scroll={{ x: 860 }}
        onRow={(h) => ({
          onClick: () => void openHost(h.ci_id),
          tabIndex: 0,
          onKeyDown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) void openHost(h.ci_id); },
          "aria-label": "查看 " + h.ci_name + " 实时曲线",
        })}
        columns={[
          { title: "主机名", dataIndex: "ci_name", width: "17%", render: (_: unknown, h: CiItem) => <span className="mon-dense-host"><strong>{h.ci_name}</strong><small>{clusterName(h)} · {h.ci_id}</small></span> },
          { title: "IP 地址", dataIndex: "ip", width: "13%", render: (v: string | null) => v ?? "—" },
          { title: "状态", key: "status", width: "10%", render: (_: unknown, h: CiItem) => { const s = statusOf(h); return <Tag color={s.color}>{s.text}</Tag>; } },
          { title: "最高温", key: "temp", width: "10%", align: "right", render: (_: unknown, h: CiItem) => {
            const v = valueOf("accel_temp", h.ci_id);
            return <span className={"mon-number" + (over(v, 80) ? " status-abnormal" : "")}>{formatValue(v, "℃")}</span>;
          } },
          ...(metric === "accel_temp" ? [] : [{ title: def.label, key: "current", width: 115, align: "right" as const, render: (_: unknown, h: CiItem) => {
            const v = ready ? latestValue(data!.series[h.ci_id]) : null;
            return <span className={"mon-number" + (over(v, def.threshold) ? " status-abnormal" : "")}>{formatValue(v, def.unit)}</span>;
          } }]),
          { title: "活跃告警", key: "alerts", width: "10%", align: "center", render: (_: unknown, h: CiItem) => {
            const n = alertsOf(h).length;
            return <span className={"mon-number" + (n ? " status-abnormal" : "")}>{n}</span>;
          } },
          { title: "算力卡槽", key: "cards", render: (_: unknown, h: CiItem) => <CardSlots host={h} cards={data?.cards.get(h.ci_id)?.cards}
            onSelect={s => openHost(h.ci_id,s)} alerts={alertsOf(h)} noData={valueOf("accel_temp", h.ci_id) === null} /> },
        ]} />
    </div> : null}

    {data && data.filteredCount > 0 ? <div className="mon-overview-pagination">
      <span>共 {data.filteredCount} 台主机，每页 {PAGE_SIZE[view]} 台</span>
      <Pagination size="small" current={data.page} pageSize={PAGE_SIZE[view]} total={data.filteredCount}
        showSizeChanger={false} hideOnSinglePage onChange={(p) => setControls((c) => ({ ...c, page: p }))} />
    </div> : null}

    <OverviewHostDrawer slot={slot} onSlot={setSlot} host={selected} metric={metric} points={selected && ready ? data!.series[selected.ci_id] ?? [] : []}
      alerts={(data?.alerts ?? []).filter((a) => a.ci_id === hostId)} cards={selected ? data?.cards.get(selected.ci_id)?.cards : undefined}
      onClose={() => { selectedRef.current = null; setHostId(null); }} />
  </div>;
}


function OverviewHostDrawer({ host, points, alerts, cards, onClose, slot, onSlot }: {
  host: CiItem | null; metric: string; points: SeriesPoint[]; alerts: OverviewAlert[]; cards?: HostCard[]; onClose: () => void; slot: number; onSlot: (n: number) => void;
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
  const [ownCards, setOwnCards] = useState<{ id: string; cards: HostCard[] } | null>(null);
  const hasCards = cards !== undefined;
  useEffect(() => {
    if (!id || hasCards) return;
    let active = true;
    api.get<{ cards?: HostCard[] }>("/cmdb/cis/" + encodeURIComponent(id))
      .then((d) => { if (active) setOwnCards({ id, cards: d.cards ?? [] }); })
      .catch(() => {});
    return () => { active = false; };
  }, [id, hasCards]);

  const [cardMetric, setCardMetric] = useState("accel_temp");
  const [curve, setCurve] = useState<{key:string; points:SeriesPoint[]; fallback:boolean}>();
  const key = JSON.stringify([id,slot,cardMetric]);
  const request = useRef(0);
  const refreshCurve = useCallback(async () => {
    if (!id) return;
    const generation = ++request.current;
    let samples: SeriesPoint[] = [];
    let fallback = false;
    try {
      const d = await api.get<{ slot_no?:number; points:SeriesPoint[] }>("/mon/series",{metric_code:cardMetric, ci_id:id, slot_no:slot});
      if (Number(d.slot_no) !== slot) throw new Error();
      samples = d.points;
    } catch {
      fallback = true;
      samples = await fetchSeries(cardMetric,id).catch(() => []);
    }
    if (generation === request.current) setCurve({key,points:isGeneratedPoints(cardMetric,samples) ? [] : samples,fallback});
  },[key,id,slot,cardMetric]);
  useEffect(() => { void refreshCurve(); return () => {request.current++;}; },[refreshCurve]);
  useLiveTask(refreshCurve,!!id);
  const current = detail?.host.ci_id === id ? detail : null;

  return <Drawer width={680} title={host ? "主机监控详情 · " + host.ci_name : "主机监控详情"} open={!!host} onClose={onClose}>
    {host && <>
      <LiveRefreshBar />
      <p>{clusterName(host)} / {host.ip ?? "—"}</p>
      <Descriptions column={2} size="small" items={[
        { key: "id", label: "主机编号", children: host.ci_id },
        { key: "model", label: "型号", children: host.device_model ?? "—" },
        { key: "owner", label: "责任人", children: host.primary_maintainer ?? "—" },
      ]} />
      <h3 className="mon-subtitle">算力卡槽</h3>
      <CardSlots host={host} cards={cards ?? (ownCards?.id === host.ci_id ? ownCards.cards : undefined)} alerts={alerts}
        noData={points.length === 0 && host.run_status === "OFFLINE"} expanded selected={slot} onSelect={onSlot} />
      <Radio.Group value={cardMetric} onChange={e => setCardMetric(e.target.value)} options={[{value:"accel_temp",label:"核心温度"},{value:"accel_util",label:"算力利用率"},{value:"accel_mem",label:"显存利用率"}]} />
      {curve?.key === key && curve.fallback && <p>当前展示主机汇总曲线</p>}
      <MetricChart points={curve?.key === key ? curve.points : []} metricCode={cardMetric} unit={cardMetric === "accel_temp" ? "℃" : "%"} />
      <h3 className="mon-subtitle">活动告警</h3>
      {alerts.length ? <Table size="small" rowKey="alert_id" pagination={false} dataSource={[...alerts].sort((a, b) => compareText(a.alert_id, b.alert_id))} columns={[
        { title: "告警名称", dataIndex: "title", render: (v: string, a: OverviewAlert) => <Link to={"/monitor/alerts?tab=overview&alert=" + encodeURIComponent(a.alert_id)}>{v}</Link> },
        { title: "级别", dataIndex: "level", width: 80, render: (v: string) => label(LEVEL, v) },
      ]} /> : <span>无活动告警</span>}
      <h3 className="mon-subtitle">关联采集任务</h3>
      <Table size="small" rowKey="task_id" pagination={false} dataSource={[...(current?.targets ?? [])].sort((a, b) => compareText(a.task_id, b.task_id))} locale={{ emptyText: "暂无采集任务" }} columns={[
        { title: "任务名称", dataIndex: "task_name" },
        { title: "下发结果", dataIndex: "dispatch_status", render: (v: string) => label(TARGET_DISPATCH, v) },
        { title: "采集状态", dataIndex: "collect_state", render: (v: string | null) => label(COLLECT_STATE, v) },
      ]} />
    </>}
  </Drawer>;
}
