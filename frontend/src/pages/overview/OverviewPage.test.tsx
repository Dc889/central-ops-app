import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import OverviewPage from "./OverviewPage";

const data: Record<string, unknown> = {
  "/cmdb/cis": { total: 1234, items: [] },
  "/cmdb/tree": { nodes: [{ host_ci_id: "h1" }, { host_ci_id: "h1" }, { host_ci_id: "h2" }] },
  "/tickets": { total: 28, items: [] },
  "/alerts/stats": { global: { active: 8, critical: 0, major: 4, unclaimed: 5, recovered_today: 4 }, by_level: [{ key: "MAJOR", count: 4 }] },
  "/mon/task-stats": { task_count: 7, covered: 23, coverage: 0.958, failed: 0 },
  "/catalog-stats": { apply_count: 10, finished_count: 3 },
  "/cmdb/quality": { completeness: 0.5882, match_rate: 0.2941, coverage: 0.2941 },
};
function mock(fail = "") {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = url.replace("/api/v1", "");
    if (path === fail) return Response.json({ code: "NOT_FOUND", message: "Internal Server Error" }, { status: 404 });
    return Response.json({ code: "OK", data: data[path] });
  }));
}
function open() { return render(<MemoryRouter><OverviewPage /></MemoryRouter>); }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("展示接口总量、去重主机数和真实采集覆盖率", async () => {
  mock(); open();
  expect(await screen.findByText("1,234")).toBeInTheDocument();
  expect(await screen.findByText("95.8%")).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "主机拓扑" })).getByText("2")).toBeInTheDocument();
  expect(screen.getByText("28")).toBeInTheDocument();
  expect(screen.getByText("58.82%")).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalledWith("/api/v1/workbench/overview", expect.anything());
});
it.each(["/alerts/stats", "/tickets", "/cmdb/cis", "/mon/task-stats"])("%s失败时只显示中文提示且其他区域可用", async path => {
  mock(path); const view = open();
  expect(await screen.findByRole("alert")).toHaveTextContent("数据加载失败，请稍后重试");
  expect(view.container.textContent).not.toMatch(/NOT_FOUND|VALIDATION_FAILED|Internal Server Error|Failed to fetch/);
  expect(await screen.findByText("58.82%")).toBeInTheDocument();
});
it("网络失败后重新进入可恢复真实数据", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  const first = open(); await screen.findAllByRole("alert"); first.unmount();
  mock(); open(); expect(await screen.findByText("1,234")).toBeInTheDocument();
});
