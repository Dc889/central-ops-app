import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { Button, Select } from "antd";
import { ReloadOutlined } from "@ant-design/icons";

type RefreshFn = (silent: boolean) => Promise<unknown> | unknown;

interface LiveContextValue {
  interval: number;
  setIntervalSec: (v: number) => void;
  updated: Date | null;
  failed: boolean;
  refreshing: boolean;
  refresh: () => Promise<void>;
  mark: (ok: boolean) => void;
  register: (entry: MutableRefObject<RefreshFn>) => () => void;
}

const LiveContext = createContext<LiveContextValue | null>(null);
let preferredInterval = 3;

export const clock = (d: Date) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");

export function LiveRefreshProvider({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const [interval, setIntervalState] = useState(preferredInterval);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const entries = useRef(new Set<MutableRefObject<RefreshFn>>());
  const busy = useRef<Promise<void> | null>(null);
  const alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const register = useCallback((entry: MutableRefObject<RefreshFn>) => {
    entries.current.add(entry);
    return () => { entries.current.delete(entry); };
  }, []);
  const mark = useCallback((ok: boolean) => {
    if (!alive.current) return;
    if (ok) { setUpdated(new Date()); setFailed(false); }
    else setFailed(true);
  }, []);

  const run = useCallback((manual: boolean) => {
    if (busy.current) return busy.current;
    if (manual) setRefreshing(true);
    const p = (async () => {
      await Promise.allSettled([...entries.current].map(async (e) => e.current(true)));
    })().finally(() => {
      busy.current = null;
      if (alive.current) setRefreshing(false);
    });
    busy.current = p;
    return p;
  }, []);

  useEffect(() => {
    if (!enabled || interval <= 0) return;
    const timer = window.setInterval(() => { void run(false); }, interval * 1000);
    return () => window.clearInterval(timer);
  }, [enabled, interval, run]);

  const setIntervalSec = useCallback((v: number) => { preferredInterval = v; setIntervalState(v); }, []);
  const refresh = useCallback(() => run(true), [run]);
  const value = useMemo(() => ({ interval, setIntervalSec, updated, failed, refreshing, refresh, mark, register }),
    [interval, setIntervalSec, updated, failed, refreshing, refresh, mark, register]);

  return <LiveContext.Provider value={value}>
    {enabled && <LiveRefreshBar />}
    {children}
  </LiveContext.Provider>;
}

export function LiveRefreshBar() {
  const ctx = useContext(LiveContext);
  if (!ctx) return null;
  return <div className="mon-refresh" role="group" aria-label="实时刷新设置">
    <span className={"mon-refresh-status" + (ctx.interval ? " active" : "")}>
      <i aria-hidden="true" />
      {ctx.interval ? "实时刷新：每 " + ctx.interval + " 秒" : "实时刷新：已暂停"}
    </span>
    <Select size="small" aria-label="刷新频率" value={ctx.interval} onChange={ctx.setIntervalSec} style={{ width: 92 }}
      options={[{ value: 3, label: "3秒" }, { value: 5, label: "5秒" }, { value: 10, label: "10秒" }, { value: 0, label: "暂停" }]} />
    <Button size="small" icon={<ReloadOutlined />} loading={ctx.refreshing} onClick={() => void ctx.refresh()}>手动刷新</Button>
    <span className="mon-refresh-time">上次更新 {ctx.updated ? clock(ctx.updated) : "—"}</span>
    {ctx.failed && <span className="mon-refresh-failed" role="status">部分数据刷新失败</span>}
  </div>;
}

export function useLiveTask(fn: RefreshFn, enabled = true) {
  const ctx = useContext(LiveContext);
  const ref = useRef(fn);
  ref.current = fn;
  const register = ctx?.register;
  useEffect(() => {
    if (!register || !enabled) return;
    return register(ref);
  }, [register, enabled]);
}

export function useLiveMark() {
  const ctx = useContext(LiveContext);
  return ctx?.mark ?? noop;
}
function noop() {}
