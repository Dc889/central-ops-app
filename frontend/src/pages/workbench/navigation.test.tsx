import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import App from "../../App";
import { installFetch } from "../../test/mockApi";

// 与 mock/server.mjs 的 MENUS_ALL 保持一致：7 大业务域、16 个侧边栏叶子入口。
const MENUS = [
  { key: "overview", label: "运维总览", path: "/overview" },
  { key: "asset", label: "资产中心", children: [{ key: "cmdb", label: "CMDB 台账", path: "/cmdb" }] },
  { key: "service", label: "服务台", children: [
    { key: "svc-entry", label: "入场工单", path: "/service/entry" },
    { key: "svc-settings", label: "服务台配置", path: "/service/settings" },
    { key: "svc-survey", label: "满意度回访", path: "/service/survey" },
  ] },
  { key: "monitor", label: "监控告警", children: [
    { key: "mon-alerts", label: "告警中心", path: "/monitor/alerts" },
    { key: "mon-compute", label: "算力监控", path: "/monitor/compute" },
  ] },
  { key: "logs", label: "日志中心", children: [
    { key: "log-explore", label: "日志检索与看板", path: "/logs/explore" },
    { key: "log-governance", label: "日志治理", path: "/logs/governance" },
  ] },
  { key: "ai", label: "AI 中心", children: [
    { key: "ai-models", label: "模型服务", path: "/ai/models" },
    { key: "ai-kb", label: "知识库", path: "/ai/kb" },
    { key: "ai-agents", label: "智能体", path: "/ai/agents" },
  ] },
  { key: "insight", label: "数据洞察", children: [
    { key: "bi-screens", label: "数据大屏", path: "/bi/screens" },
    { key: "bi-reports", label: "自助报表", path: "/bi/reports" },
  ] },
  { key: "platform", label: "平台管理", children: [
    { key: "gw-manage", label: "API 网关", path: "/gateway" },
    { key: "sys-access", label: "系统与权限", path: "/system" },
  ] },
];

function renderApp(path: string) {
  installFetch({
    "GET /api/v1/system/audit": () => ({ status: 200, code: "OK", data: [{ id: "AU1", address: "10.10.8.20" }] }),
    "GET /api/v1/system/users": () => ({ status: 200, code: "OK", data: [
      { user_id: "admin01", role: "R1", status: "ACTIVE" }, { user_id: "off01", role: "R7", status: "DISABLED" },
    ] }),
    "GET /api/v1/auth/me": () => ({ status: 200, code: "OK", data: { user_id: "admin01", person_id: "P000001", name: "陈启明", roles: ["R1"], can_handle_entry: false, menus: MENUS, perms: ["cmdb:read"], env: "demo", reset_epoch: 1 } }),
  });
  return render(
    <ConfigProvider locale={zhCN}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ConfigProvider>,
  );
}

describe("真实业务导航与页内 Tabs", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("侧边栏按 7 大业务域展示 16 个叶子入口", async () => {
    const { container } = renderApp("/overview");
    expect(await screen.findByRole("heading", { name: "运维总览" })).toBeInTheDocument();
    for (const d of ["资产中心", "服务台", "监控告警", "日志中心", "AI 中心", "数据洞察", "平台管理"]) {
      expect(screen.getByText(d)).toBeInTheDocument();
    }
    expect(container.querySelectorAll(".ant-menu-item").length).toBe(16);
  });

  it("告警中心以页内 Tabs 承载告警总览、告警分析、屏蔽规则、丰富规则，并可由 ?tab= 定位", async () => {
    renderApp("/monitor/alerts?tab=shield");
    expect(await screen.findByRole("heading", { name: "告警中心" })).toBeInTheDocument();
    for (const t of ["告警总览", "告警分析", "屏蔽规则", "丰富规则"]) {
      expect(screen.getByRole("tab", { name: t })).toBeInTheDocument();
    }
    expect(screen.getByRole("tab", { name: "屏蔽规则" })).toHaveAttribute("aria-selected", "true");
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "丰富规则" }));
    expect(screen.getByRole("tab", { name: "丰富规则" })).toHaveAttribute("aria-selected", "true");
  });

  it("操作审计按地址打开并显示记录来源", async () => {
    renderApp("/system?tab=audit");
    expect(await screen.findByRole("tab", { name: "操作审计" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("10.10.8.20")).toBeInTheDocument();
  });

  it("系统与权限展示虚构演示账号，停用账号单独标出", async () => {
    renderApp("/system");
    expect(await screen.findByRole("heading", { name: "系统与权限" })).toBeInTheDocument();
    expect(await screen.findByText("admin01")).toBeInTheDocument();
    expect(screen.getByText("停用")).toBeInTheDocument();
  });
});
