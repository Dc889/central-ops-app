import { createContext, useContext, useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { ApiError } from "../../api/client";
import { Chart, num, useAct } from "./common";
import type { Row } from "./common";

export const WIDGET_TYPES: Record<string, string> = { METRIC: "指标卡", LINE: "折线图", BAR: "柱状图", PIE: "饼图", RANK: "排行榜", TABLE: "表格", TEXT: "文本", IMAGE: "图片", TIME: "时间" };
export const DATA_WIDGETS = ["METRIC", "LINE", "BAR", "PIE", "RANK", "TABLE"];

export function biError(value: unknown, fallback: string): string {
  return typeof value === "string" && /[\u4e00-\u9fff]/.test(value) && !/[a-zA-Z]/.test(value) ? value : fallback;
}

export function useBiAct() {
  const action = useAct();
  return { ...action, run: <T,>(fn: () => Promise<T>, success?: string) => action.run(async () => {
    try { return await fn(); }
    catch (error) {
      if (error instanceof ApiError) {
        const detail = error.errors.map(item => item.msg).filter(Boolean).join("；") || error.message;
        throw new ApiError(error.status, error.code, biError(detail, "操作失败，请稍后重试"), []);
      }
      throw error;
    }
  }, success) };
}

const AssetContext = createContext<Record<string, string> | null>(null);
const cache = new Map<string, Promise<string>>();
export function useAssetUrl(hash?: string) {
  const provided = useContext(AssetContext);
  const [url, setUrl] = useState("");
  useEffect(() => {
    let live = true;
    if (!hash || provided) { setUrl(""); return; }
    if (!cache.has(hash)) {
      cache.set(hash, fetch("/api/v1/vis/asset-blobs/" + hash, { credentials: "include" }).then(async r => {
        if (!r.ok) throw new Error("素材读取失败");
        return URL.createObjectURL(await r.blob());
      }).catch(e => { cache.delete(hash); throw e; }));
    }
    cache.get(hash)!.then(u => { if (live) setUrl(u); }).catch(() => { if (live) setUrl(""); });
    return () => { live = false; };
  }, [hash, provided]);
  return provided ? (hash ? provided[hash] || "" : "") : url;
}
export function AssetImage({ hash, alt = "", style }: { hash?: string; alt?: string; style?: CSSProperties }) {
  const url = useAssetUrl(hash);
  return url ? <img src={url} alt={alt} draggable={false} style={{ objectFit: "contain", ...style }} /> : null;
}
export function AssetsProvider({ assets, children }: { assets: Record<string, string>; children: ReactNode }) {
  return <AssetContext.Provider value={assets}>{children}</AssetContext.Provider>;
}

function agg(rows: Row[], field: string, method: string): number | null {
  if (method === "COUNT") return field && field !== "*" ? rows.filter(r => r[field] != null).length : rows.length;
  const vs = rows.map(r => r[field]).filter(v => v != null && v !== "").map(Number).filter(Number.isFinite);
  if (!vs.length) return null;
  const sum = vs.reduce((a, b) => a + b, 0);
  if (method === "AVG") return Math.round(sum / vs.length * 100) / 100;
  if (method === "MIN") return Math.min(...vs);
  if (method === "MAX") return Math.max(...vs);
  return sum;
}
function seriesOf(data: Row) {
  const rows: Row[] = data.rows || [];
  const b = data.bindingCache || {};
  return { rows, b };
}
export function widgetSeries(w: Row, rows: Row[]) {
  const b = w.binding || {};
  const groups = new Map<string, Row[]>();
  for (const r of rows) { const k = String(r[b.dimension] ?? ""); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); }
  return [...groups.entries()].map(([label, g]) => ({ label, value: agg(g, b.measure, b.agg === "NONE" ? "SUM" : b.agg || "SUM") }));
}
void seriesOf;

function Content({ w, data, filter, now }: { w: Row; data?: Row; filter: string; now: Date }) {
  const s = w.style || {};
  if (w.type === "TEXT") return <div style={{ fontSize: s.fontSize || 28, fontWeight: 500, color: s.color || "#fff", overflow: "hidden" }}>{s.text || ""}</div>;
  if (w.type === "IMAGE") return <AssetImage hash={s.sha256} alt={s.title || ""} style={{ width: "100%", height: "100%" }} />;
  if (w.type === "TIME") return <div className="p5-clock">{new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ")}</div>;
  if (!w.binding) return <div className="p5-screen-empty">待绑定数据源</div>;
  if (!data) return <div className="p5-screen-empty">加载中</div>;
  if (data.error) return <div className="p5-screen-empty p5-screen-error">{biError(data.error, "组件数据暂未接入")}</div>;
  let rows: Row[] = data.rows || [];
  if (filter) {
    const [field, value] = JSON.parse(filter) as [string, string];
    if (rows.some(r => field in r)) rows = rows.filter(r => String(r[field] ?? "") === value);
  }
  const b = w.binding;
  if (w.type === "METRIC") {
    const first = b.measure === "*" || !b.measure ? b.measure : b.measure;
    return <div className="p5-metric">{num(agg(rows, first || "*", b.agg || "COUNT"))}</div>;
  }
  if (w.type === "TABLE") return <div className="p5-screen-table"><table>
    <thead><tr>{(data.columns || []).map((c: Row) => <th key={c.name}>{c.label || c.name}</th>)}</tr></thead>
    <tbody>{rows.slice(0, 100).map((r, i) => <tr key={i}>{(data.columns || []).map((c: Row) => <td key={c.name} style={{ textAlign: typeof r[c.name] === "number" ? "right" : "left" }}>{typeof r[c.name] === "number" ? num(r[c.name]) : String(r[c.name] ?? "—")}</td>)}</tr>)}</tbody>
  </table></div>;
  if (!b.dimension) return <div className="p5-screen-empty">未选择维度字段</div>;
  return <Chart series={widgetSeries(w, rows)} type={w.type} height={Math.max(120, Math.min(360, w.rect.h - 70))} dark />;
}

export default function Canvas({ doc, data, selected, onSelect, onMove, filter = "", onFilter }: {
  doc: Row; data: Row; selected?: string | null; onSelect?: (id: string) => void;
  onMove?: (id: string, rect: Row) => void; filter?: string; onFilter?: (field: string, value: string) => void;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 450 });
  const [now, setNow] = useState(() => new Date());
  const width = doc.width || 1920, height = doc.height || 1080;
  const bg = useAssetUrl(doc.background?.sha256);
  useEffect(() => {
    if (!host) return;
    const ob = new ResizeObserver(() => setSize({ w: host.clientWidth, h: host.clientHeight }));
    ob.observe(host);
    return () => ob.disconnect();
  }, [host]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const scale = Math.min(size.w / width, size.h / height);
  return <div className="p5-canvas-host" ref={setHost}>
    <div className="p5-canvas" style={{ width, height, transform: "translate(-50%, -50%) scale(" + Math.max(scale, .01) + ")", background: doc.background?.color || "#0b1728", backgroundImage: bg ? "url(" + bg + ")" : undefined }}>
      {(doc.widgets || []).map((w: Row) => {
        const plain = ["TEXT", "IMAGE", "TIME"].includes(w.type);
        return <div key={w.component_id} className={"p5-widget" + (plain ? " p5-widget-plain" : "") + (selected === w.component_id ? " p5-widget-selected" : "")}
          style={{ left: w.rect.x, top: w.rect.y, width: w.rect.w, height: w.rect.h, cursor: onMove ? "move" : undefined }}
          onPointerDown={e => {
            onSelect?.(w.component_id);
            if (!onMove) return;
            const sx = e.clientX, sy = e.clientY, origin = { ...w.rect };
            const target = e.currentTarget;
            target.setPointerCapture(e.pointerId);
            const move = (ev: PointerEvent) => {
              const x = Math.min(width - origin.w, Math.max(0, Math.round((origin.x + (ev.clientX - sx) / scale) / 10) * 10));
              const y = Math.min(height - origin.h, Math.max(0, Math.round((origin.y + (ev.clientY - sy) / scale) / 10) * 10));
              onMove(w.component_id, { ...origin, x, y });
            };
            const up = () => { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up); };
            target.addEventListener("pointermove", move); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
          }}>
          {!plain && <div className="p5-widget-title">{w.style?.title || WIDGET_TYPES[w.type]}</div>}
          <div className="p5-widget-body"><Content w={w} data={filter && onFilter && DATA_WIDGETS.includes(w.type) ? expandFilter(w, data[w.component_id], filter) : data[w.component_id]} filter="" now={now} /></div>
          {onFilter && DATA_WIDGETS.includes(w.type) && w.type !== "METRIC" && w.binding?.dimension && data[w.component_id]?.rows && !data[w.component_id]?.error &&
            <div className="p5-widget-links">{Array.from(new Set<string>(data[w.component_id].rows.map((r: Row) => String(r[w.binding.dimension] ?? "")))).slice(0, 8).map(v =>
              <button key={v} type="button" title={v} onClick={() => onFilter(w.binding.dimension, v)}>{/^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(11, 16) : v}</button>)}</div>}
        </div>;
      })}
    </div>
  </div>;
}
function expandFilter(w: Row, d: Row | undefined, filter: string) {
  void w;
  if (!d || d.error || !d.rows) return d;
  const [field, value] = JSON.parse(filter) as [string, string];
  const hasField = (d.columns || []).some((c: Row) => c.name === field);
  if (hasField) return { ...d, rows: d.rows.filter((r: Row) => String(r[field] ?? "") === value) };
  // 业务编号与业务名称互相关联，按同一业务联动筛选。
  if (field === "biz_id" && w.binding?.dimension === "biz_name") {
    const names: Record<string, string> = LINK_NAMES;
    if (names[value]) return { ...d, rows: d.rows.filter((r: Row) => r.biz_name === names[value]) };
  }
  if (field === "biz_name" && (d.columns || []).some((c: Row) => c.name === "biz_id")) {
    const id = Object.keys(LINK_NAMES).find(k => LINK_NAMES[k] === value);
    return { ...d, rows: d.rows.filter((r: Row) => r.biz_id === id) };
  }
  return d;
}
const LINK_NAMES: Record<string, string> = { "BIZ-001": "智能客服推理", "BIZ-002": "智能文档处理", "BIZ-003": "模型训练平台", "BIZ-004": "内部测试环境" };
