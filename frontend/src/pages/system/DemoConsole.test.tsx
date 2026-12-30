import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { calls, installFetch } from "../../test/mockApi";
import SystemPage from "./SystemPage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(status = 200, statusCheck = 200) {
  installFetch({
    "GET /api/v1/demo/reset/status": () => ({
      status: statusCheck,
      code: statusCheck === 200 ? "OK" : "FORBIDDEN",
      data: { reset_epoch: 8, paused: false, status: "SUCCESS" },
    }),
    "POST /api/v1/demo/login": () => ({
      status,
      code: status === 200 ? "OK" : "LOGIN_FAILED",
      data: { ok: true },
    }),
    "POST /api/v1/demo/*": () => ({
      status,
      code: status === 200 ? "OK" : "NOT_FOUND",
      data: {
        reset_epoch: 8,
        duration_ms: 1200,
        status: "SUCCESS",
        accepted: 5,
        snapshot_id: "SN001",
        recon_id: "SN001",
        host_count: 19,
        card_count: 144,
        onsite_count: 12,
        active_alert_count: 3,
        satisfaction: 0.8,
        created_at: "2026-12-30T10:00:00+08:00",
      },
    }),
  });
  return render(<MemoryRouter initialEntries={["/?tab=demo-console"]}><SystemPage /></MemoryRouter>);
}

describe("演示控制台", () => {
  it("支持顶部控制台解锁登录并显示已解锁状态", async () => {
    setup(200, 403);
    expect(await screen.findByText("未解锁")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "解锁控制台" }));
    expect(await screen.findByText("演示控制台已解锁，可执行复位、升温与对账快照")).toBeInTheDocument();
    expect(await screen.findByText("已解锁")).toBeInTheDocument();
    const loginCall = calls.find(c => c.path === "/api/v1/demo/login");
    expect(loginCall).toMatchObject({ method: "POST", body: { username: "admin01", password: "Mock@2026demo" } });
  });

  it("通过页内入口访问并确认复位，取消不发送请求", async () => {
    setup();
    expect(screen.getByRole("tab", { name: "演示控制台" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "一键 30 秒复位" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /取\s*消/ }));
    expect(calls.filter(c => c.method === "POST")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "一键 30 秒复位" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "确认复位" }));
    expect(await screen.findByText(/复位完成.*8.*1,200/)).toBeInTheDocument();
    expect(calls.find(c => c.method === "POST")).toMatchObject({ method: "POST", path: "/api/v1/demo/reset", body: {} });
  });

  it.each([
    ["注入升温", "temp/inject", { ci_id: "HOST000003", slot_no: 1, value: 92 }, "升温注入成功"],
    ["恢复正常温度", "temp/recover", { ci_id: "HOST000003", slot_no: 1, value: 60 }, "温度恢复成功"],
    ["生成对账快照", "reconcile-snapshots", {}, /SN001.*19 台.*144 张.*12 人.*3 条.*80.0%/],
  ])("%s发送正确参数并展示结果", async (label, path, body, feedback) => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(await screen.findByText(feedback)).toBeInTheDocument();
    expect(calls.find(c => c.method === "POST")).toMatchObject({ method: "POST", path: `/api/v1/demo/${path}`, body });
  });

  it("注入样例日志调用 /api/v1/demo/inject/logs 并展示接收条数", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "注入样例日志" }));
    expect(await screen.findByText("样例日志注入成功，共 5 条")).toBeInTheDocument();
    const post = calls.find(c => c.method === "POST");
    expect(post?.path).toBe("/api/v1/demo/inject/logs");
    expect(post?.body).toMatchObject({ log_type: "BASTION", ci_id: "HOST000003" });
  });

  it.each([404, 405].flatMap(status => ["一键 30 秒复位", "注入升温", "恢复正常温度", "注入样例日志", "生成对账快照"].map(label => ({ status, label }))))("$label 返回 $status 时只展示中文提示", async ({ status, label }) => {
    setup(status);
    fireEvent.click(screen.getByRole("button", { name: label }));
    if (label === "一键 30 秒复位") fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "确认复位" }));
    expect(await screen.findByText("后端该演示接口尚未上线，请联系后端联调后重试")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/NOT_FOUND|Error|stack/);
  });

  it("使用输入的主机和目标温度，空温度禁止提交", async () => {
    setup();
    fireEvent.change(screen.getByRole("combobox", { name: "主机" }), { target: { value: "HOST000007" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "目标温度" }), { target: { value: "110" } });
    fireEvent.click(screen.getByRole("button", { name: "注入升温" }));
    await screen.findByText("升温注入成功");
    expect(calls.find(c => c.method === "POST")?.body).toEqual({ ci_id: "HOST000007", slot_no: 1, value: 110 });
    fireEvent.change(screen.getByRole("spinbutton", { name: "目标温度" }), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "注入升温" })).toBeDisabled();
  });

  it("重新进入页面后可以从接口失败恢复", async () => {
    const first = setup(405);
    fireEvent.click(screen.getByRole("button", { name: "注入样例日志" }));
    await screen.findByText("后端该演示接口尚未上线，请联系后端联调后重试");
    first.unmount();
    setup();
    fireEvent.click(screen.getByRole("button", { name: "注入样例日志" }));
    expect(await screen.findByText("样例日志注入成功，共 5 条")).toBeInTheDocument();
  });
});
