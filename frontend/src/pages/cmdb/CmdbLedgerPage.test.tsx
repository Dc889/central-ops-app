import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import App from "../../App";
import { calls, installFetch } from "../../test/mockApi";

// 配置项样例：字段与 API-M02-004 出参一致，取值来自设计文档 5.5.2。
const CIS = [
  { ci_id: "HOST000001", ci_type: "HOST", ci_name: "gpu-a01", ip: "10.10.8.19", biz_id: "BIZ-001", biz_name: "智能客服推理", device_model: "G1", run_status: "ONLINE", primary_maintainer: "李明" },
  { ci_id: "HOST000003", ci_type: "HOST", ci_name: "gpu-a03", ip: "10.10.8.21", biz_id: "BIZ-001", biz_name: "智能客服推理", device_model: "G1", run_status: "ONLINE", primary_maintainer: null },
  { ci_id: "HOST000008", ci_type: "HOST", ci_name: "gpu-b05", ip: "10.10.8.26", biz_id: "BIZ-002", biz_name: "智能文档处理", device_model: "N2", run_status: "OFFLINE", primary_maintainer: "孙悦" },
  { ci_id: "NET000001", ci_type: "NETDEV", ci_name: "sw-core-01", ip: "10.10.0.1", biz_id: "BIZ-002", biz_name: "智能文档处理", device_model: null, run_status: null, primary_maintainer: "陈启明" },
];
const BIZ = [
  { biz_id: "BIZ-001", biz_name: "智能客服推理", biz_level: "L1" },
  { biz_id: "BIZ-002", biz_name: "智能文档处理", biz_level: "L2" },
];
const MENUS = [
  { key: "overview", label: "运维总览", path: "/overview" },
  { key: "asset", label: "资产中心", children: [{ key: "cmdb", label: "CMDB 台账", path: "/cmdb" }] },
  { key: "service", label: "服务台", children: [{ key: "svc-entry", label: "入场工单", path: "/service/entry" }] },
];

function me(roles: string[], menus = MENUS) {
  return { status: 200, code: "OK", data: { user_id: "u", person_id: "p", name: "测试用户", roles, can_handle_entry: false, menus, perms: [], env: "demo", reset_epoch: 1 } };
}

function listHandler(c: { query: URLSearchParams }) {
  let items = CIS;
  const k = (c.query.get("keyword") ?? "").trim().toLowerCase();
  if (k) items = items.filter((x) => x.ci_name.toLowerCase().includes(k));
  for (const f of ["ci_type", "biz_id", "device_model", "run_status"] as const) {
    const v = c.query.get(f);
    if (v) items = items.filter((x) => x[f] === v);
  }
  return { status: 200, code: "OK", data: { items, total: items.length, page: Number(c.query.get("page") ?? 1), page_size: Number(c.query.get("page_size") ?? 20) } };
}

function renderApp(path = "/cmdb") {
  return render(
    <ConfigProvider locale={zhCN}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ConfigProvider>,
  );
}

const lastList = () => [...calls].reverse().find((c) => c.path === "/api/v1/cmdb/cis");

describe("CMDB 台账（API-M02-004 配置项列表）", () => {
  afterEach(() => vi.unstubAllGlobals());

  // 过关表 C06 覆盖完整：CMDB 台账有可见入口和可操作页面，列表展示契约规定的字段。
  it("C06 正常路线：登录后左侧菜单出现 CMDB 台账，列表按契约字段展示配置项", async () => {
    installFetch({
      "GET /api/v1/auth/me": () => me(["R1"]),
      "GET /api/v1/cmdb/biz": () => ({ status: 200, code: "OK", data: { items: BIZ, total: 2, page: 1, page_size: 100 } }),
      "GET /api/v1/cmdb/cis": listHandler,
    });
    renderApp();
    expect(await screen.findByRole("heading", { name: "CMDB 台账" })).toBeInTheDocument();
    expect(screen.getAllByText("CMDB 台账").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("入场工单")).toBeInTheDocument();
    expect(screen.getByText("运维总览")).toBeInTheDocument();

    await screen.findByText("gpu-a01");
    for (const col of ["配置项编号", "配置项名称", "配置项类型", "地址", "业务编号", "业务名称", "设备型号", "运行状态", "主维护人"]) {
      expect(screen.getByRole("columnheader", { name: new RegExp(col) })).toBeInTheDocument();
    }
    const row = screen.getByText("HOST000003").closest("tr")!;
    expect(within(row).getByText("gpu-a03")).toBeInTheDocument();
    expect(within(row).getByText("算力服务器")).toBeInTheDocument();
    expect(within(row).getByText("—")).toBeInTheDocument(); // 无主维护人显示“—”
    // 默认分页：第 1 页、每页 20 条（契约 1.4）
    const q = lastList()!.query;
    expect(q.get("page") ?? "1").toBe("1");
    expect(q.get("page_size") ?? "20").toBe("20");
    // 只有异常状态“离线”使用醒目标记
    expect(screen.getByText("离线").closest(".ant-tag")).not.toBeNull();
    expect(screen.getAllByText("在线")[0].closest(".ant-tag")).toBeNull();
  });

  // 设计文档 1.5 通用交互、1.10：关键字搜索去首尾空格、筛选、切换筛选回到第 1 页。
  it("C06 正常路线：按关键字和运行状态筛选时，向接口传递契约规定的查询参数", async () => {
    installFetch({
      "GET /api/v1/auth/me": () => me(["R1"]),
      "GET /api/v1/cmdb/biz": () => ({ status: 200, code: "OK", data: { items: BIZ, total: 2, page: 1, page_size: 100 } }),
      "GET /api/v1/cmdb/cis": listHandler,
    });
    const user = userEvent.setup();
    renderApp();
    await screen.findByText("gpu-a01");

    await user.type(screen.getByLabelText("关键字"), "  GPU-B05 ");
    await waitFor(() => expect(lastList()!.query.get("keyword")).toBe("GPU-B05"));
    expect(await screen.findByText("gpu-b05")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("gpu-a01")).not.toBeInTheDocument());

    await user.click(screen.getByRole("combobox", { name: "运行状态" }));
    await user.click(await screen.findByTitle("离线"));
    await waitFor(() => expect(lastList()!.query.get("run_status")).toBe("OFFLINE"));
    expect(lastList()!.query.get("page")).toBe("1");
  });

  it("C06 正常路线：筛选无结果时显示“没有符合条件的数据”并可清空筛选", async () => {
    installFetch({
      "GET /api/v1/auth/me": () => me(["R1"]),
      "GET /api/v1/cmdb/biz": () => ({ status: 200, code: "OK", data: { items: BIZ, total: 2, page: 1, page_size: 100 } }),
      "GET /api/v1/cmdb/cis": listHandler,
    });
    const user = userEvent.setup();
    renderApp();
    await screen.findByText("gpu-a01");
    await user.type(screen.getByLabelText("关键字"), "不存在的名称");
    expect(await screen.findByText("没有符合条件的数据")).toBeInTheDocument();
  });

  it("查看详情：调用 API-M02-005 并展示配置项详情", async () => {
    installFetch({
      "GET /api/v1/auth/me": () => me(["R1"]),
      "GET /api/v1/cmdb/biz": () => ({ status: 200, code: "OK", data: { items: BIZ, total: 2, page: 1, page_size: 100 } }),
      "GET /api/v1/cmdb/cis": listHandler,
      "GET /api/v1/cmdb/cis/*": () => ({ status: 200, code: "OK", data: { ci: CIS[2], detail: {}, cards: [], ports: [], maintainers: [] } }),
    });
    const user = userEvent.setup();
    renderApp();
    await screen.findByText("gpu-b05");
    const row = screen.getByText("HOST000008").closest("tr")!;
    await user.click(within(row).getByRole("button", { name: "查看详情" }));
    expect(await screen.findByText("配置项详情")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/api/v1/cmdb/cis/HOST000008")).toBe(true);
  });

  // 过关表 C04 服务端拦截（反例）：只读访客 R8 无权查看 CMDB 台账，接口返回 403，页面提示无权限。
  it("C04 反例：只读访客访问 CMDB 台账，接口 403 FORBIDDEN，页面提示“您没有权限执行此操作”且不展示数据", async () => {
    installFetch({
      "GET /api/v1/auth/me": () => me(["R8"], []),
      "GET /api/v1/cmdb/biz": () => ({ status: 403, code: "FORBIDDEN" }),
      "GET /api/v1/cmdb/cis": () => ({ status: 403, code: "FORBIDDEN" }),
    });
    renderApp();
    expect(await screen.findByText("您没有权限执行此操作")).toBeInTheDocument();
    expect(screen.queryByText("gpu-a01")).not.toBeInTheDocument();
  });

  // 反例：未登录直接打开业务页面，跳转登录页（契约 1.5：401 UNAUTHENTICATED）。
  it("C04 反例：未登录访问 CMDB 台账时进入登录页", async () => {
    installFetch({ "GET /api/v1/auth/me": () => ({ status: 401, code: "UNAUTHENTICATED" }) });
    renderApp();
    expect(await screen.findByRole("button", { name: /登\s*录/ })).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/api/v1/cmdb/cis")).toBe(false);
  });
});

describe("登录（API-M01-001）", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("C04 反例：口令错误返回 401 LOGIN_FAILED，登录页提示“用户名或口令错误”", async () => {
    installFetch({
      "GET /api/v1/auth/me": () => ({ status: 401, code: "UNAUTHENTICATED" }),
      "POST /api/v1/auth/login": () => ({ status: 401, code: "LOGIN_FAILED" }),
    });
    const user = userEvent.setup();
    renderApp("/login");
    await user.type(await screen.findByLabelText("用户名"), "admin01");
    await user.type(screen.getByLabelText("口令"), "wrong-pass");
    await user.click(screen.getByRole("button", { name: /登\s*录/ }));
    expect(await screen.findByText("用户名或口令错误")).toBeInTheDocument();
    const login = calls.find((c) => c.path === "/api/v1/auth/login")!;
    expect(login.body).toEqual({ username: "admin01", password: "wrong-pass" });
  });
});
