import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import App from "../../App";
import { installFetch, calls, type Call } from "../../test/mockApi";

const ok = (data: unknown) => ({ status: 200, code: "OK", data });
const page = (items: unknown[]) => ok({ items, total: items.length, page: 1, page_size: 100 });

function setup(count: number) {
  const hosts = Array.from({ length: count }, (_, i) => ({
    ci_id: "HOST" + String(i + 1).padStart(6, "0"), ci_type: "HOST",
    ci_name: "gpu-b" + String(i + 1).padStart(2, "0"), ip: "10.10.8." + (11 + i),
    biz_id: "BIZ-002", biz_name: "文档处理", device_model: "N2", run_status: "ONLINE", primary_maintainer: null,
  }));
  const uncollected = { ...hosts[0], ci_id: "HOST000000", ci_name: "gpu-a00", ip: "10.10.8.1" };
  let cycle = 0;
  const routes: Parameters<typeof installFetch>[0] = {
    "GET /api/v1/auth/me": () => ok({ user_id: "admin01", person_id: "P1", name: "管理员", roles: ["R1"], can_handle_entry: false,
      menus: [{ key: "monitor", label: "监控告警", children: [{ key: "compute", label: "算力监控", path: "/monitor/compute" }] }], perms: [], env: "demo", reset_epoch: 1 }),
    "GET /api/v1/cmdb/cis": () => page(cycle % 2 ? [uncollected, ...hosts] : [...hosts].reverse().concat(uncollected)),
    "GET /api/v1/mon/tasks": () => page([{ task_id: "T1", task_name: "算力采集", targets: hosts.map((h) => h.ci_id), interval_sec: 2, deploy_status: "SUCCESS", plugin_disabled: false,
      target_states: hosts.map((h) => ({ ci_id: h.ci_id, dispatch_status: "SUCCESS", collect_state: "NORMAL" })) }]),
    "GET /api/v1/mon/hosts/*": (c: Call) => ok({ host: { ci_id: c.path.split("/").pop() }, targets: [] }),
    "GET /api/v1/mon/series": (c: Call) => {
      const id = c.query.get("ci_id");
      const code = c.query.get("metric_code");
      if (id === uncollected.ci_id) {
        const base = code?.includes("temp") ? 60 : 45;
        const start = Date.parse("2026-12-30T10:00:00Z");
        return ok({ points: Array.from({ length: 30 }, (_, i) => ({
          ts: new Date(start + i * 120000 + (cycle ? i % 3 : 0)).toISOString(),
          value: Math.round((base + Math.sin(i / 3) * 6 + (i % 5)) * 10) / 10,
        })) });
      }
      const n = Number(id?.slice(4));
      const value = code !== "accel_temp" ? 35 : cycle && n === 3 ? 93 : 55 + (n % 10);
      return ok({ points: [{ ts: new Date(Date.parse("2026-12-30T11:40:00Z") + cycle * 3000).toISOString(), value }] });
    },
    "GET /api/v1/alerts": () => page([
      { alert_id: "AL1", ci_id: hosts[1].ci_id, card_id: "2", title: "算力卡显存偏高", level: "MAJOR", metric_code: "accel_mem",
        recover_status: "FIRING", handle_status: "UNCLAIMED", shielded: false, last_value: 95 },
      ...(cycle ? [{ alert_id: "AL2", ci_id: hosts[2].ci_id, card_id: hosts[2].ci_id + "-3", title: "算力卡超温", level: "CRITICAL", metric_code: "accel_temp",
        recover_status: "FIRING", handle_status: "UNCLAIMED", shielded: false, last_value: 93 }] : []),
    ]),
    "GET /api/v1/alerts/stats": () => ok({ global: { active: 1, critical: 0, major: 1, unclaimed: 1, recovered_today: 0, noise_reduction: null } }),
  };
  for (const h of [...hosts, uncollected]) {
    routes["GET /api/v1/cmdb/cis/" + h.ci_id] = () => ok({
      ci: h, cards: [10, 3, 1, 2].map((slot) => ({ card_id: h.ci_id + "-" + slot, slot_no: slot, chip_model: "演示算力芯片", health_status: "HEALTHY" })),
    });
  }
  installFetch(routes);
  render(<MemoryRouter initialEntries={["/monitor/compute"]}><App /></MemoryRouter>);
  return { hosts, tick: () => { cycle++; } };
}

const cardNames = () => Array.from(document.querySelectorAll(".mon-host-name")).map((e) => e.textContent);
const rowNames = () => Array.from(document.querySelectorAll(".mon-dense .mon-dense-host strong")).map((e) => e.textContent);
const seriesIds = () => Array.from(new Set(calls.filter((c) => c.path === "/api/v1/mon/series").map((c) => c.query.get("ci_id")))).sort();

afterEach(() => { vi.unstubAllGlobals(); });

describe("实时监控总览固定排序与集群筛选", () => {
  it("刷新时保持主机和卡槽顺序，并支持关键字及异常筛选", async () => {
      const { hosts, tick } = setup(4);
    await waitFor(() => expect(cardNames()).toEqual(hosts.map((h) => h.ci_name)));

    tick();
    fireEvent.click(screen.getByRole("button", { name: /手动刷新/ }));
    await waitFor(() => expect(within(document.querySelectorAll(".mon-host")[2] as HTMLElement).getByText("超温")).toBeInTheDocument());
    expect(cardNames()).toEqual(["gpu-b01", "gpu-b02", "gpu-b03", "gpu-b04"]);

    const search = screen.getByRole("textbox", { name: "搜索监控主机" });
    for (const [query, expected] of [["GPU-B04", "gpu-b04"], ["HOST000003", "gpu-b03"], ["10.10.8.12", "gpu-b02"]]) {
      fireEvent.change(search, { target: { value: query } });
      await waitFor(() => expect(cardNames()).toEqual([expected]));
    }
    fireEvent.change(search, { target: { value: "" } });
    await waitFor(() => expect(cardNames()).toHaveLength(4));

    fireEvent.click(screen.getByRole("switch", { name: "仅看异常" }));
    await waitFor(() => expect(cardNames()).toEqual(["gpu-b02", "gpu-b03"]));
    fireEvent.click(screen.getByRole("switch", { name: "仅看异常" }));
    await waitFor(() => expect(cardNames()).toHaveLength(4));

    fireEvent.click(screen.getByText("高密度列表", { exact: true }));
    await waitFor(() => expect(rowNames()).toEqual(hosts.map((h) => h.ci_name)));
    expect(document.querySelector(".mon-host-grid")).not.toBeInTheDocument();
    const slots = screen.getByLabelText("gpu-b02 算力卡槽");
    expect(Array.from(slots.querySelectorAll("[data-slot]")).map((e) => e.getAttribute("data-slot"))).toEqual(["1", "2", "3", "10"]);
    expect(slots.querySelector('[data-slot="2"]')).toHaveClass("error");

    fireEvent.click(screen.getByText("10.10.8.12"));
    const drawer = await screen.findByRole("dialog", { name: /主机监控详情 · gpu-b02/ });
    expect(within(drawer).getByRole("img", { name: "指标曲线" })).toBeInTheDocument();
  }, 40000);

  it("卡片墙每页 8 台、高密度列表每页 20 台，翻页和刷新只拉取当前页曲线", async () => {
    const user = userEvent.setup();
    const { hosts } = setup(24);
    await waitFor(() => expect(cardNames()).toEqual(hosts.slice(0, 8).map((h) => h.ci_name)));

    calls.length = 0;
    await user.click(screen.getByTitle("2"));
    await waitFor(() => expect(cardNames()).toEqual(hosts.slice(8, 16).map((h) => h.ci_name)));
    expect(seriesIds()).toEqual(hosts.slice(8, 16).map((h) => h.ci_id));

    calls.length = 0;
    await user.click(screen.getByText("高密度列表", { exact: true }));
    await waitFor(() => expect(rowNames()).toEqual(hosts.slice(0, 20).map((h) => h.ci_name)));
    expect(seriesIds()).toEqual(hosts.slice(0, 20).map((h) => h.ci_id));

    calls.length = 0;
    await user.click(screen.getByTitle("2"));
    await waitFor(() => expect(rowNames()).toEqual(hosts.slice(20).map((h) => h.ci_name)));
    expect(seriesIds()).toEqual(hosts.slice(20).map((h) => h.ci_id));

    calls.length = 0;
    await user.click(screen.getByRole("button", { name: /手动刷新/ }));
    await waitFor(() => expect(seriesIds()).toEqual(hosts.slice(20).map((h) => h.ci_id)));
    expect(rowNames()).toEqual(hosts.slice(20).map((h) => h.ci_name));

    await user.click(screen.getByText("卡片墙", { exact: true }));
    await waitFor(() => expect(cardNames()).toEqual(hosts.slice(0, 8).map((h) => h.ci_name)));
  }, 40000);
});
