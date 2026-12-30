import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "antd";
import { calls, installFetch } from "../../test/mockApi";
import Reports from "./Reports";
import Templates from "./Templates";
import Sources from "./Sources";
import Materials from "./Materials";
import Canvas from "./Canvas";

vi.mock("./common", async importOriginal => ({
  ...await importOriginal<typeof import("./common")>(),
  useUser: () => ({ admin: true, has: () => true, uid: "test" }),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("自助报表接口失败提示（9-03、9-06、9-E2）", () => {
  it.each([
    ["报表", <Reports />, "报表数据暂未接入"],
    ["模板", <Templates />, "模板数据暂未接入"],
    ["报表数据源", <Sources kind="rpt" />, "数据源暂未接入"],
    ["大屏数据源", <Sources kind="vis" />, "数据源暂未接入"],
    ["素材", <Materials />, "素材数据暂未接入"],
  ])("%s加载失败时显示中文，重新进入后可恢复", async (_, page, hint) => {
    installFetch({});
    const view = render(<App>{page}</App>);
    expect(await screen.findByText(hint)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("NOT_FOUND");
    view.unmount();
    installFetch({ "GET /api/v1/*": () => ({ status: 200, code: "OK", data: [] }) });
    render(<App>{page}</App>);
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    await waitFor(() => expect(document.querySelector(".ant-spin-spinning")).toBeNull());
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
  });

  it("数据源连接失败不回显未知错误码，预览失败显示中文", async () => {
    installFetch({
      "GET /api/v1/rpt/datasources": () => ({ status: 200, code: "OK", data: [{ source_id: "s1", conn_name: "测试数据源", source_type: "MYSQL", conn_status: "FAILED", conn_error: "UPSTREAM_NOT_FOUND", enabled: true }] }),
      "POST /api/v1/rpt/datasources/test": () => ({ status: 404, code: "NOT_FOUND" }),
    });
    render(<App><Sources kind="rpt" /></App>);
    expect(await screen.findByText("测试数据源")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("NOT_FOUND");
    fireEvent.click(screen.getByText("测试连接"));
    expect(await screen.findByText("操作失败，请稍后重试")).toBeInTheDocument();
    fireEvent.click(screen.getByText("预览数据"));
    expect(await screen.findByText("数据源暂未接入")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("NOT_FOUND");
  });

  it("组件取数失败不显示错误码，正常数据保持原值", () => {
    const doc = { widgets: [{ component_id: "w1", type: "METRIC", binding: { measure: "value", agg: "SUM" }, rect: { x: 0, y: 0, w: 200, h: 100 } }] };
    const view = render(<Canvas doc={doc} data={{ w1: { error: "NOT_FOUND" } }} />);
    expect(screen.getByText("组件数据暂未接入")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("NOT_FOUND");
    view.rerender(<Canvas doc={doc} data={{ w1: { rows: [{ value: 37 }] } }} />);
    expect(screen.getByText("37")).toBeInTheDocument();
    expect(screen.queryByText("组件数据暂未接入")).not.toBeInTheDocument();
  });
});
