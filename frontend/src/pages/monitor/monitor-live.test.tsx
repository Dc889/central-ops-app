import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import App from "../../App";
import { installFetch, calls, type Call } from "../../test/mockApi";
import MetricChart, { aggregatePoints } from "./MetricChart";

const ok = (data: unknown) => ({ status: 200, code: "OK", data });
const page = (items: unknown[]) => ok({ items, total: items.length, page: 1, page_size: 100 });
const hosts = [1, 2, 3, 4].map((i) => ({
  ci_id: "HOST00000" + (i + 3), ci_type: "HOST", ci_name: "gpu-b0" + i, ip: "10.10.8." + (21 + i),
  biz_id: "BIZ-002", biz_name: "文档处理", device_model: "N2", run_status: "ONLINE", primary_maintainer: null,
}));
let temperature = 60;
let second = 0;

function setup(path: string) {
  temperature = 60; second = 0;
  installFetch({
    "GET /api/v1/auth/me": () => ok({ user_id: "admin01", person_id: "P1", name: "管理员", roles: ["R1"], can_handle_entry: false,
      menus: [{ key: "monitor", label: "监控告警", children: [{ key: "compute", label: "算力监控", path: "/monitor/compute" }] }], perms: [], env: "demo", reset_epoch: 1 }),
    "GET /api/v1/cmdb/cis": () => page(hosts),
    "GET /api/v1/mon/tasks": () => page([{ task_id: "T1", task_name: "算力采集", targets: hosts.map((h) => h.ci_id), interval_sec: 2, deploy_status: "SUCCESS", plugin_disabled: false,
      target_states: hosts.map((h) => ({ ci_id: h.ci_id, dispatch_status: "SUCCESS", collect_state: "NORMAL" })) }]),
    "GET /api/v1/mon/task-stats": () => ok({ task_count: 1, covered: 4, coverage: 1, failed: 0 }),
    "GET /api/v1/mon/plugins": () => page([]),
    "GET /api/v1/mon/policies": () => page([]),
    "GET /api/v1/mon/metrics": () => page([]),
    "GET /api/v1/mon/series": (c: Call) => {
      const code = c.query.get("metric_code");
      const id = c.query.get("ci_id");
      const ts = "2026-12-30T11:40:" + String(10 + second).padStart(2, "0") + ".000+08:00";
      const value = code === "accel_temp" ? (id === "HOST000004" ? temperature : 60) : 35;
      return ok({ points: [{ ts: "2026-12-30T11:40:00.000+08:00", value: code === "accel_temp" ? 60 : 30 }, { ts, value }, { ts, value: code === "accel_temp" ? 60 : 35 }].slice(0, code === "accel_temp" ? 3 : 2) });
    },
    "GET /api/v1/alerts": () => page(temperature > 80 ? [{ alert_id: "AL1", ci_id: "HOST000004", ci_name: "gpu-b01", title: "算力卡超温", level: "CRITICAL", metric_code: "accel_temp", recover_status: "FIRING", handle_status: "UNCLAIMED", shielded: false }] : []),
    "GET /api/v1/alerts/stats": () => ok({ global: { active: temperature > 80 ? 1 : 0, critical: temperature > 80 ? 1 : 0, major: 0, unclaimed: 0, recovered_today: 0, noise_reduction: null }, mine: { pending: 0 } }),
    "GET /api/v1/alerts/AL1": () => ok({ alert_id: "AL1", title: "算力卡超温", allowed_actions: [] }),
    "GET /api/v1/alerts/AL1/actions": () => ok([]),
  });
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("算力监控实时总览", () => {
  it("默认展示四台主机，曲线包含单位、时间与告警阈值，并支持切换指标", async () => {
    setup("/monitor/compute");
    const chart = (await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[role="img"][aria-label="gpu-b01 算力卡核心温度"]');
      expect(el).not.toBeNull();
      return el!;
    }, { timeout: 15000 }));
    expect(screen.getByRole("tab", { name: "实时监控总览" })).toHaveAttribute("aria-selected", "true");
    for (const i of [1, 2, 3, 4]) expect(screen.getByRole("img", { name: "gpu-b0" + i + " 算力卡核心温度" })).toBeInTheDocument();
    expect(within(chart).getByText("80℃ 告警阈值")).toBeInTheDocument();
    expect(within(chart).getByText("100℃")).toBeInTheDocument();
    expect(within(chart).getByText("11:40:00")).toBeInTheDocument();
    expect(screen.getByText("实时刷新：每 3 秒")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByText("CPU 使用率", { selector: "label span, span" }));
    const cpu = await screen.findByRole("img", { name: "gpu-b01 CPU 使用率" });
    expect(within(cpu).queryByText("80℃ 告警阈值")).not.toBeInTheDocument();
    expect(within(cpu).getByText("100%")).toBeInTheDocument();
  });

  it.each([
    ["tasks", "采集任务"], ["policies", "监控策略"], ["metrics", "监控指标"], ["plugins", "采集插件"],
  ])("保留原有 ?tab=%s 路由", async (key, name) => {
    setup("/monitor/compute?tab=" + key);
    expect(await screen.findByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(document.querySelector(".ant-table")).toBeInTheDocument());
    expect(document.querySelector(".mon-overview")).not.toBeInTheDocument();
  });

  it("每 3 秒刷新告警列表且不清空已有内容", async () => {
    // 使用真实计时验证默认轮询周期。
    setup("/monitor/alerts?tab=overview");
    await screen.findByText("实时刷新：每 3 秒");
    await waitFor(() => expect(calls.some((c) => c.path === "/api/v1/alerts/stats")).toBe(true));
    temperature = 92;
    expect(await screen.findByText("算力卡超温", {}, { timeout: 6000 })).toBeInTheDocument();
    expect(document.querySelector(".ant-spin-spinning")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("combobox", { name: "刷新频率" }));
    await userEvent.setup().click(await screen.findByText("暂停", { selector: ".ant-select-item-option-content" }));
    expect(await screen.findByText("实时刷新：已暂停")).toBeInTheDocument();
    const before = calls.filter((c) => c.path === "/api/v1/alerts").length;
    await userEvent.setup().click(screen.getByRole("button", { name: /手动刷新/ }));
    await waitFor(() => expect(calls.filter((c) => c.path === "/api/v1/alerts").length).toBeGreaterThan(before));
  });

  it("同一时刻的多张算力卡取最高温度", async () => {
    const pts = aggregatePoints([
      { ts: "2026-12-30T11:40:00+08:00", value: 92 },
      { ts: "2026-12-30T11:40:00+08:00", value: 60 },
    ]);
    expect(pts).toEqual([{ ts: "2026-12-30T11:40:00+08:00", value: 92 }]);
    render(<MetricChart points={pts} metricCode="accel_temp" unit="℃" />);
    await act(async () => {});
    expect(screen.getByText("当前值").querySelector("strong")).toHaveClass("status-abnormal");
  });
});
