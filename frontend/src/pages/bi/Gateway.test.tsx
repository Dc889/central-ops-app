import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { App } from "antd";
import { AuthProvider } from "../../auth/AuthContext";
import { installFetch } from "../../test/mockApi";
import Gateway from "./Gateway";
import GatewayUsage from "./GatewayUsage";

const ok = (data: unknown) => ({ status: 200, code: "OK", data });
const meta = { apps: [], components: [], businesses: [], users: [] };

function setup(Page: typeof Gateway, failure?: number, roles = ["R1"]) {
  installFetch({
    "GET /api/v1/auth/me": () => ok({ user_id: "demo-admin", roles, reset_epoch: 1 }),
    "GET /api/v1/gw/*": c => {
      if (failure) return { status: failure, code: failure === 404 ? "NOT_FOUND" : "INTERNAL_ERROR" };
      if (c.path.endsWith("/meta")) return ok(meta);
      if (c.path.endsWith("/apis")) return ok([{ api_id: "A1", api_name: "资产查询", method: "GET", path: "/demo/assets", perm_level: "PUBLIC" }]);
      if (c.path.endsWith("/summary")) return ok({ total: 27, errors: 3, availability: 24 / 27, latency_avg: 12, latency_p95: 18, trend: [] });
      if (c.path.endsWith("/ranking")) return ok([]);
      return ok({ items: [], total: 0, page: 1, page_size: 20 });
    },
  });
  return render(<App><AuthProvider><Page /></AuthProvider></App>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// API-M10-001、API-M10-016：验收 10-01、10-06 的页面读取及异常回归。
describe.each([Gateway, GatewayUsage])("网关页面读取", Page => {
  it.each([404, 500])("接口返回 %s 时展示中文且不泄露错误码", async status => {
    const { container } = setup(Page, status);
    expect(await screen.findByText("网关数据暂未接入")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/NOT_FOUND|INTERNAL_ERROR/);
    if (Page === GatewayUsage) {
      expect(Array.from(container.querySelectorAll(".p5-kpis dd")).map(el => el.textContent)).toEqual(Array(6).fill("—"));
    }
  });

  it("重新挂载后展示成功接口返回的数据", async () => {
    const first = setup(Page, 404);
    await screen.findByText("网关数据暂未接入");
    first.unmount();
    const { container } = setup(Page);
    await waitFor(() => {
      if (Page === Gateway) expect(screen.getByText("资产查询")).toBeInTheDocument();
      else expect(container.querySelector(".p5-kpis dd")).toHaveTextContent("27");
    });
    expect(screen.queryByText("网关数据暂未接入")).not.toBeInTheDocument();
  });

  it("无访问权限时显示中文权限提示", async () => {
    setup(Page, undefined, ["R8"]);
    expect(await screen.findByText("当前账号无网关访问权限")).toBeInTheDocument();
  });
});
