import { createContext, useContext, useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { App, Button, Popconfirm, Space, Table } from "antd";
import { api, ApiError, currentResetEpoch, describeError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";

// 各工作台共用的数据请求与展示组件。
export type Row = Record<string, any>;
export const ErrorFormatter = createContext(describeError);

export function useUser() {
  const { state } = useAuth();
  const me = state.kind === "authenticated" ? state.me : null;
  const has = (...roles: string[]) => !!me && me.roles.some((r: string) => roles.includes(r));
  return { me, uid: me?.user_id ?? "", has, admin: has("R1", "R6") };
}
export function time(v?: string | null) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return new Date(d.getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
}
export function num(v: unknown, digits = 2) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") return v.toLocaleString("zh-CN", { maximumFractionDigits: digits });
  return String(v);
}
export const opts = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));
export const TYPES: Record<string, string> = { API: "API", MYSQL: "MySQL", MARIADB: "MariaDB", INFLUXDB: "InfluxDB", EXCEL: "Excel", CSV: "CSV", DORIS: "Doris", ORACLE: "Oracle", HIVE: "Hive" };
export const CONN: Record<string, string> = { UNTESTED: "未检测", SUCCESS: "成功", FAILED: "失败" };
export const CONN_ERR: Record<string, string> = { DRIVER_MISSING: "缺少驱动", UNREACHABLE: "地址不可达", AUTH_FAILED: "认证失败", NOT_FOUND: "资源不存在", QUERY_FAILED: "查询失败", PARSE_FAILED: "文件解析失败" };
export function Status({ map, value, bad = [] }: { map: Record<string, string>; value: string; bad?: string[] }) {
  return <span className={bad.includes(value) ? "p5-bad" : undefined}>{map[value] ?? value ?? "—"}</span>;
}

export async function all(path: string, query: Record<string, string | number | boolean | undefined> = {}): Promise<Row[]> {
  const first: any = await api.get(path, { ...query, page: 1, page_size: 100 });
  if (Array.isArray(first)) return first;
  const rows: Row[] = [...(first.items || [])];
  for (let p = 2; rows.length < first.total; p++) {
    const next: any = await api.get(path, { ...query, page: p, page_size: 100 });
    rows.push(...next.items);
    if (!next.items.length) break;
  }
  return rows;
}

async function raw(method: string, path: string, body?: BodyInit, type?: string) {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    headers["X-Request-Id"] = crypto.randomUUID();
    headers["X-Reset-Epoch"] = currentResetEpoch();
  }
  if (type) headers["Content-Type"] = type;
  const r = await fetch("/api/v1" + path, { method, headers, body, credentials: "include" });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new ApiError(r.status, e.code || "ERROR", e.message || "请求失败", e.errors || []);
  }
  return r;
}
export async function download(method: "GET" | "POST", path: string, fallback: string, body?: unknown) {
  const r = await raw(method, path, method === "POST" ? JSON.stringify(body ?? {}) : undefined, method === "POST" ? "application/json" : undefined);
  saveBlob(await r.blob(), fallback);
  return r.headers.get("X-Truncated") === "true";
}
export async function upload(method: "POST", path: string, files: Record<string, File[] | File>, fields: Record<string, unknown> = {}): Promise<any> {
  const f = new FormData();
  for (const [k, v] of Object.entries(files)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x, x.name);
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null || v === "") continue;
    f.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  const r = await raw(method, path, f);
  return (await r.json()).data;
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], formatError?: (error: unknown) => string) {
  const contextFormatter = useContext(ErrorFormatter);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const ref = useRef(fn);
  ref.current = fn;
  const load = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    try {
      const d = await ref.current();
      if (n === seq.current) { setData(d); setError(""); }
    } catch (e) {
      if (n === seq.current) setError((formatError ?? contextFormatter)(e));
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); return () => { seq.current++; }; }, [load]);
  return { data, error, loading, reload: load };
}

export function useAct(formatError?: (error: unknown) => string) {
  const contextFormatter = useContext(ErrorFormatter);
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const r = await fn();
      if (success) message.success(success);
      return r;
    } catch (e) {
      if (e && typeof e === "object" && "errorFields" in e) return undefined;
      let text = e instanceof Error && !(e instanceof ApiError) ? e.message : describeError(e);
      if (e instanceof ApiError) {
        const refs = (e.data as any)?.references;
        if (Array.isArray(refs) && refs.length) text += "：" + refs.map((r: any) => r.name).join("、");
      }
      message.error(formatError ? formatError(e) : contextFormatter !== describeError ? contextFormatter(e) : text);
      return undefined;
    } finally { setBusy(false); }
  };
  return { run, busy, message };
}

export function Act({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <Button type="link" size="small" onClick={onClick}>{children}</Button>;
}
export function Confirm({ children = "删除", title, onConfirm, description }: { children?: ReactNode; title: string; onConfirm: () => void; description?: string }) {
  return <Popconfirm title={title} description={description} okText="确定" cancelText="取消" onConfirm={onConfirm}><Button type="link" size="small" danger>{children}</Button></Popconfirm>;
}
export function Actions({ children }: { children: ReactNode }) { return <Space size={0} wrap className="p5-actions">{children}</Space>; }

export function DataView({ data, loading = false, size = "small" }: { data: Row | null | undefined; loading?: boolean; size?: "small" | "middle" }) {
  const columns = (data?.columns || []).map((c: Row) => ({
    title: c.label && c.label !== c.name ? c.label : c.name,
    dataIndex: c.name, key: c.name,
    align: ["INTEGER", "DECIMAL"].includes(c.type) ? "right" as const : "left" as const,
    render: (v: unknown) => v === null || v === undefined ? "—" : typeof v === "number" ? num(v, 4) : String(v),
  }));
  return <Table<Row> size={size} rowKey="_k" loading={loading} dataSource={(data?.rows || []).map((r: Row, i: number) => ({ ...r, _k: i }))} columns={columns}
    scroll={{ x: "max-content" }} pagination={{ pageSize: 20, showSizeChanger: false, showTotal: t => "共 " + t.toLocaleString("zh-CN") + " 条", hideOnSinglePage: true }} />;
}

export const PALETTE = ["#1f62bb", "#3d8b8b", "#c48a2c", "#b5524a", "#5e7c3a", "#63758a", "#2f8fb3", "#a66b4e"];
export function Chart({ series, type = "BAR", height = 220, dark = false }: { series: { label: string; value: number | null }[]; type?: string; height?: number; dark?: boolean }) {
  const colors = dark ? ["#6aa8e8", "#62b3a5", "#d8b164", "#dc8178", "#9dba72", "#a0adbd", "#70bfd1"] : PALETTE;
  if (!series.length) return <div className="p5-empty">暂无数据</div>;
  const vals = series.map(s => Number(s.value) || 0);
  const max = Math.max(...vals, 0) || 1;
  if (type === "PIE") {
    const total = vals.reduce((a, b) => a + Math.max(0, b), 0);
    let acc = 0;
    return <div className="p5-pie">
      <svg viewBox="0 0 120 120" style={{ height, maxHeight: "100%", width: 220 }}>
        {series.map((s, i) => {
          const frac = total ? Math.max(0, vals[i]) / total : 0;
          const start = acc; acc += frac;
          if (frac >= 1) return <circle key={i} cx="60" cy="60" r="52" fill={colors[i % colors.length]} />;
          if (!frac) return null;
          const a = start * Math.PI * 2 - Math.PI / 2, b = acc * Math.PI * 2 - Math.PI / 2;
          return <path key={i} d={"M60 60 L" + (60 + 52 * Math.cos(a)) + " " + (60 + 52 * Math.sin(a)) + " A52 52 0 " + (frac > .5 ? 1 : 0) + " 1 " + (60 + 52 * Math.cos(b)) + " " + (60 + 52 * Math.sin(b)) + " Z"} fill={colors[i % colors.length]}><title>{s.label + "：" + num(s.value)}</title></path>;
        })}
      </svg>
      <div>{series.map((s, i) => <div key={i}><i style={{ background: colors[i % colors.length] }} />{labelOf(s.label)}　{num(s.value)}</div>)}</div>
    </div>;
  }
  if (type === "RANK") {
    const sorted = [...series].sort((a, b) => Number(b.value) - Number(a.value));
    return <div className="p5-rank">{sorted.map((s, i) => <div key={i}><span>{i + 1}. {labelOf(s.label)}</span><div><b style={{ width: (Math.max(0, Number(s.value) || 0) / max * 100) + "%", background: colors[0] }} /></div><em>{num(s.value)}</em></div>)}</div>;
  }
  const W = 600, H = height, left = 42, bottom = 30, top = 16;
  const step = (W - left - 10) / series.length;
  const y = (v: number) => top + (1 - Math.max(0, v) / max) * (H - top - bottom);
  return <svg className="p5-chart" viewBox={"0 0 " + W + " " + H} preserveAspectRatio="none" style={{ width: "100%", height: "100%", minHeight: Math.min(height, 120) } as CSSProperties}>
    {[0, .5, 1].map(t => <g key={t}><line x1={left} x2={W - 5} y1={y(max * t)} y2={y(max * t)} stroke={dark ? "#26374d" : "#e8e8e8"} /><text x={left - 6} y={y(max * t) + 4} textAnchor="end" fill={dark ? "#b8c5d6" : "#666"} fontSize="11">{num(max * t, 1)}</text></g>)}
    {type === "LINE"
      ? <><polyline fill="none" stroke={colors[0]} strokeWidth="2.5" points={vals.map((v, i) => (left + step * (i + .5)) + "," + y(v)).join(" ")} />
        {vals.map((v, i) => <circle key={i} cx={left + step * (i + .5)} cy={y(v)} r="3.5" fill={colors[0]}><title>{labelOf(series[i].label) + "：" + num(v)}</title></circle>)}</>
      : vals.map((v, i) => <rect key={i} x={left + step * i + step * .2} y={y(v)} width={Math.max(2, step * .6)} height={Math.max(0, H - bottom - y(v))} fill={colors[0]}><title>{labelOf(series[i].label) + "：" + num(v)}</title></rect>)}
    {series.map((s, i) => <text key={i} x={left + step * (i + .5)} y={H - 9} textAnchor="middle" fill={dark ? "#b8c5d6" : "#666"} fontSize="11">{labelOf(s.label)}</text>)}
  </svg>;
}
function labelOf(s: string) { return /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(11, 16) : s; }
export const BIZ_NAMES: Record<string, string> = {};

export function paginate(total?: number) {
  return { pageSize: 20, showSizeChanger: false, showTotal: (t: number) => "共 " + (total ?? t).toLocaleString("zh-CN") + " 条" };
}
