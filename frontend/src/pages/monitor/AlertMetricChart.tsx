import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import MetricChart, { fetchSeries, seriesKey, isTemperature, type SeriesPoint, type SeriesFilter } from "./MetricChart";
import { useLiveTask } from "./LiveRefresh";

interface MetricInfo { metric_code: string; metric_name: string; unit: string | null }

const KNOWN: Record<string, { name: string; unit: string }> = {
  accel_temp: { name: "算力卡核心温度", unit: "℃" },
  gpu_temp: { name: "算力卡温度", unit: "℃" },
  device_temp: { name: "设备温度", unit: "℃" },
  cpu_util: { name: "CPU 使用率", unit: "%" },
  mem_util: { name: "内存使用率", unit: "%" },
  accel_util: { name: "算力卡利用率", unit: "%" },
  accel_mem: { name: "算力卡显存使用率", unit: "%" },
  accel_power: { name: "算力卡功耗", unit: "W" },
};

export default function AlertMetricChart({ ciId, metricCode, fallback = [], paused = false, slotNo, cardId }: {
  ciId?: string | null; metricCode?: string | null; fallback?: SeriesPoint[]; paused?: boolean;
} & SeriesFilter) {
  const key = seriesKey(metricCode ?? "", ciId ?? "", { slotNo, cardId });
  const [state, setState] = useState<{ key: string; points: SeriesPoint[]; info?: MetricInfo; failed?: boolean } | null>(null);
  const seq = useRef(0);
  const infoRef = useRef<MetricInfo[] | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const load = useCallback(async (silent = false) => {
    if (silent && pausedRef.current) return;
    const id = ++seq.current;
    if (!ciId || !metricCode) { setState({ key, points: [], failed: true }); return; }
    try {
      const points = await fetchSeries(metricCode, ciId, { slotNo, cardId });
      if (!KNOWN[metricCode] && !infoRef.current) {
        try { infoRef.current = (await api.get<{ items: MetricInfo[] }>("/mon/metrics", { page: 1, page_size: 100 })).items; }
        catch { infoRef.current = []; }
      }
      if (id === seq.current) setState({ key, points, info: infoRef.current?.find((m) => m.metric_code === metricCode) });
    } catch {
      if (id === seq.current) setState((prev) => prev?.key === key && !prev.failed ? prev : { key, points: [], failed: true });
    }
  }, [ciId, metricCode, key, slotNo, cardId]);

  useEffect(() => {
    void load();
    return () => { seq.current += 1; };
  }, [load]);
  useLiveTask(load, !!ciId && !!metricCode);

  const current = state?.key === key ? state : null;
  const known = metricCode ? KNOWN[metricCode] : undefined;
  const unit = known?.unit ?? current?.info?.unit ?? (isTemperature(metricCode) ? "℃" : "");
  const useFallback = !!current?.failed;
  return <>
    <MetricChart points={useFallback ? fallback : current?.points ?? []} metricCode={metricCode}
      metricName={known?.name ?? current?.info?.metric_name} unit={unit} height={220} />
  </>;
}
