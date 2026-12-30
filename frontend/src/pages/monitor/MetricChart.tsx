import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";

export interface SeriesPoint { ts: string | number; value: number }

export function isTemperature(code?: string | null, unit?: string | null, name?: string | null): boolean {
  return unit === "℃" || unit === "°C" || (!!code && /temp/i.test(code)) || (!!name && name.includes("温度"));
}

export function formatValue(v: number | null | undefined, unit = ""): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const n = Math.round(v * 100) / 100;
  return (Math.abs(n) >= 10000 ? n.toLocaleString("zh-CN", { maximumFractionDigits: 1 }) : String(n)) + unit;
}

export function aggregatePoints(points: SeriesPoint[]): SeriesPoint[] {
  const map = new Map<string | number, SeriesPoint>();
  for (const p of points ?? []) {
    if (p == null || p.value === null || p.value === undefined) continue;
    const value = Number(p.value);
    if (!Number.isFinite(value)) continue;
    const old = map.get(p.ts);
    if (!old || value > old.value) map.set(p.ts, { ts: p.ts, value });
  }
  return [...map.values()].sort((a, b) => timeOf(a.ts) - timeOf(b.ts));
}

function timeOf(ts: string | number): number {
  return typeof ts === "number" ? ts : Date.parse(ts);
}

// 后端每次仅返回最近 30 条原始采样；同一时刻多张算力卡取最高值，并在页面会话内保留已采集点。
const history = new Map<string, SeriesPoint[]>();
const generatedSeries = new Set<string>();

// 接口在主机没有采集记录时返回固定公式生成的演示曲线。
export function isGenerated(metric: string, points: SeriesPoint[]): boolean {
  if (points.length !== 30) return false;
  const base = metric.includes("temp") ? 60 : 45;
  return points.every((p, i) => {
    const expected = Math.round((base + Math.sin(i / 3.0) * 6 + (i % 5)) * 10.0) / 10.0;
    const delta = i === 0 ? 120000 : timeOf(p.ts) - timeOf(points[i - 1].ts);
    const spaced = Number.isFinite(delta) && Math.abs(delta - 120000) <= 1000;
    return spaced && Math.abs(Number(p.value) - expected) < 0.001;
  });
}

export interface SeriesFilter { slotNo?: number | null; cardId?: string | null }

export function seriesFilter({ slotNo, cardId }: SeriesFilter = {}) {
  const numericCard = cardId != null && /^\d+$/.test(cardId);
  return {
    slot_no: slotNo ?? (numericCard ? Number(cardId) : undefined),
    card_id: numericCard ? undefined : cardId ?? undefined,
  };
}

export function seriesKey(metric: string, ci: string, filter: SeriesFilter = {}): string {
  const { slot_no, card_id } = seriesFilter(filter);
  return JSON.stringify([metric, ci, slot_no ?? null, card_id ?? null]);
}

export function isGeneratedSeries(metric: string, ci: string, filter: SeriesFilter = {}): boolean {
  return generatedSeries.has(seriesKey(metric, ci, filter));
}

export async function fetchSeries(metric: string, ci: string, filter: SeriesFilter = {}): Promise<SeriesPoint[]> {
  const d = await api.get<{ points: SeriesPoint[] }>("/mon/series", { metric_code: metric, ci_id: ci, ...seriesFilter(filter) });
  const incoming = aggregatePoints(d.points ?? []);
  const key = seriesKey(metric, ci, filter);
  if (isGenerated(metric, d.points ?? [])) generatedSeries.add(key);
  else generatedSeries.delete(key);
  if (!incoming.length) { history.delete(key); return []; }
  const prev = history.get(key) ?? [];
  const first = timeOf(incoming[0].ts);
  const last = timeOf(incoming[incoming.length - 1].ts);
  let merged = incoming;
  if (prev.length) {
    const prevLast = timeOf(prev[prev.length - 1].ts);
    // 重置或采样间隔变化时，以本次接口返回为准。
    if (last >= prevLast && first <= prevLast) {
      const firstRawCount = (d.points ?? []).filter((p) => p.ts === incoming[0].ts).length;
      const map = new Map<string | number, SeriesPoint>();
      for (const p of prev) map.set(p.ts, p);
      for (const p of incoming) {
        const old = map.get(p.ts);
        if (old && p.ts === incoming[0].ts && firstRawCount > 0) map.set(p.ts, { ts: p.ts, value: Math.max(old.value, p.value) });
        else map.set(p.ts, p);
      }
      merged = [...map.values()].sort((a, b) => timeOf(a.ts) - timeOf(b.ts));
    }
  }
  merged = merged.slice(-60);
  history.set(key, merged);
  return merged;
}

export function latestValue(points?: SeriesPoint[]): number | null {
  return points && points.length ? points[points.length - 1].value : null;
}

function niceStep(raw: number): number {
  if (raw <= 0 || !Number.isFinite(raw)) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}

export function formatAxisTime(ts: string | number): string {
  if (typeof ts === "number") return "采样 " + (ts + 1);
  const m = /T(\d{2}:\d{2}:\d{2})/.exec(ts);
  if (m) return m[1];
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts) : [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

interface Props {
  points: SeriesPoint[];
  metricCode?: string | null;
  metricName?: string | null;
  unit?: string | null;
  height?: number;
  compact?: boolean;
  ariaLabel?: string;
}

export default function MetricChart({ points, metricCode, metricName, unit, height = 230, compact = false, ariaLabel = "指标曲线" }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth(Math.max(260, w));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const data = aggregatePoints(points);
  const temp = isTemperature(metricCode, unit, metricName);
  const u = unit ?? (temp ? "℃" : metricCode && (metricCode.endsWith("_util") || metricCode === "accel_mem") ? "%" : "");
  const threshold = temp ? 80 : null;
  const values = data.map((p) => p.value);
  const current = data.length ? data[data.length - 1].value : null;
  const high = data.length ? Math.max(...values) : null;
  const low = data.length ? Math.min(...values) : null;
  const hot = threshold !== null && current !== null && current > threshold;
  const color = hot ? "#cf1322" : "#1f62bb";

  let ticks: number[];
  const bounds = threshold === null ? values : [...values, threshold];
  const minV = bounds.length ? Math.min(0, ...bounds) : 0;
  const maxV = bounds.length ? Math.max(0, ...bounds) : 1;
  if ((temp || u === "%") && minV >= 0 && maxV <= 100) {
    ticks = [0, 20, 40, 60, 80, 100];
  } else {
    const step = niceStep((maxV - minV || 1) / 5);
    const start = Math.floor(minV / step) * step;
    const end = Math.max(start + step, Math.ceil(maxV / step) * step);
    ticks = [];
    for (let v = start; v <= end + step / 1000; v += step) ticks.push(Number(v.toFixed(6)));
  }
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];

  const longest = Math.max(...ticks.map((t) => formatValue(t, u).length));
  const left = Math.max(48, longest * 7 + 12);
  const right = 18;
  const top = 24;
  const bottom = 28;
  const plotW = Math.max(1, width - left - right);
  const plotH = Math.max(1, height - top - bottom);
  const y = (v: number) => top + (yMax - v) / (yMax - yMin || 1) * plotH;

  const times = data.map((p) => timeOf(p.ts));
  const validTimes = times.length > 0 && times.every(Number.isFinite);
  const t0 = validTimes ? times[0] : 0;
  const t1 = validTimes ? times[times.length - 1] : Math.max(1, data.length - 1);
  const startT = validTimes ? t0 : 0;
  const endT = t1;
  const span = endT - startT;
  const xAt = (t: number) => span > 0 ? left + (t - startT) / span * plotW : left + plotW / 2;
  const xs = data.map((_, i) => xAt(validTimes ? times[i] : i));

  const tickCount = width < 430 ? 3 : 5;
  const xTicks: { x: number; label: string; anchor: "start" | "middle" | "end" }[] = [];
  if (data.length === 1) {
    xTicks.push({ x: xs[0], label: formatAxisTime(data[0].ts), anchor: "middle" });
  } else if (data.length > 1) {
    const n = Math.min(tickCount, data.length);
    for (let i = 0; i < n; i++) {
      const ratio = i / (n - 1);
      let label: string;
      if (validTimes && typeof data[0].ts === "string") {
        if (i === 0) label = formatAxisTime(data[0].ts);
        else if (i === n - 1) label = formatAxisTime(data[data.length - 1].ts);
        else {
          // 使用接口返回时间的时区偏移，避免浏览器时区改变显示。
          const src = data[0].ts;
          const offset = /([+-])(\d{2}):(\d{2})$/.exec(src);
          const offMin = offset ? (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) : new Date(startT).getTimezoneOffset() * -1;
          const useOff = src.endsWith("Z") ? 0 : offMin;
          const t = startT + ratio * span;
          label = new Date(t + useOff * 60000).toISOString().slice(11, 19);
        }
      } else {
        label = formatAxisTime(data[Math.round(ratio * (data.length - 1))].ts);
      }
      xTicks.push({ x: left + ratio * plotW, label, anchor: i === 0 ? "start" : i === n - 1 ? "end" : "middle" });
    }
  }

  const line = data.map((p, i) => xs[i].toFixed(1) + "," + y(p.value).toFixed(1)).join(" ");
  const hovered = hover !== null && hover < data.length ? hover : null;
  const area = data.length > 1 ? left + "," + y(yMin) + " " + line + " " + xs[xs.length - 1].toFixed(1) + "," + y(yMin) : "";

  return <div className={"metric-chart" + (compact ? " compact" : "")} ref={box}>
    <div className="metric-chart-readout">
      {!compact && <span>当前值 <strong className={hot ? "status-abnormal" : "metric-current"}>{formatValue(current, u)}</strong></span>}
      <span>区间最高 <b>{formatValue(high, u)}</b></span>
      <span>区间最低 <b>{formatValue(low, u)}</b></span>
    </div>
    {data.length === 0 ? <div className="metric-chart-empty" style={{ height }}>暂无曲线数据</div> :
      <svg role="img" aria-label={ariaLabel} width="100%" height={height} viewBox={"0 0 " + width + " " + height}
        onMouseMove={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          if (!rect.width) return;
          const mx = (e.clientX - rect.left) / rect.width * width;
          let best = 0;
          for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - mx) < Math.abs(xs[best] - mx)) best = i;
          setHover(best);
        }}
        onMouseLeave={() => setHover(null)}>
        <text x={left} y={11} className="metric-axis-title">{temp ? "温度" : u === "%" ? "使用率" : "数值"}{u ? "（" + u + "）" : ""}</text>
        {ticks.map((t) => <g key={t}>
          <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} stroke="#dfe5ec" strokeDasharray={t === yMin ? undefined : "4 4"} />
          <text x={left - 8} y={y(t)} dy="0.35em" textAnchor="end" className="metric-axis">{formatValue(t, u)}</text>
        </g>)}
        <line x1={left} x2={left} y1={top} y2={top + plotH} stroke="#b8c3d0" />
        {area && <polygon points={area} fill={color} fillOpacity={0.07} />}
        {threshold !== null && <g>
          <line x1={left} x2={width - right} y1={y(threshold)} y2={y(threshold)} stroke="#cf1322" strokeWidth={1.4} strokeDasharray="6 4" />
          <text x={left + 8} y={y(threshold) - 5} className="metric-threshold">80℃ 告警阈值</text>
        </g>}
        <polyline fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={line} />
        <circle cx={xs[xs.length - 1]} cy={y(data[data.length - 1].value)} r={3.5} fill={color} stroke="#fff" strokeWidth={1.5} />
        {xTicks.map((t, i) => <text key={i} x={t.x} y={height - 7} textAnchor={t.anchor} className="metric-axis">{t.label}</text>)}
        {hovered !== null && <g pointerEvents="none">
          <line x1={xs[hovered]} x2={xs[hovered]} y1={top} y2={top + plotH} stroke="#8c9bab" />
          <circle cx={xs[hovered]} cy={y(data[hovered].value)} r={4} fill={color} stroke="#fff" strokeWidth={1.5} />
          {(() => {
            const text = formatAxisTime(data[hovered].ts) + "　" + formatValue(data[hovered].value, u);
            const bw = text.length * 7.4 + 16;
            const bx = Math.min(width - right - bw, Math.max(left, xs[hovered] + 8));
            return <g>
              <rect x={bx} y={top + 2} width={bw} height={24} rx={3} fill="#1f2a37" />
              <text x={bx + 8} y={top + 18} fill="#fff" fontSize={12}>{text}</text>
            </g>;
          })()}
        </g>}
      </svg>}
  </div>;
}
