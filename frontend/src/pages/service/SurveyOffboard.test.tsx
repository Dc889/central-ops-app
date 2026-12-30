import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { message } from "antd";
import { AuthProvider } from "../../auth/AuthContext";
import { calls, installFetch } from "../../test/mockApi";
import SurveyPage from "./SurveyPage";
import EntryPage from "./EntryPage";

const ok = (data: unknown) => ({ status: 200, code: "OK", data });
const pending = {
  answer_id: "ANS000004",
  survey_name: "服务满意度回访",
  ticket_no: "T-DEMO",
  dimensions: [
    { dim_id: "D1", sort_no: 1, dim_name: "响应及时性", required: true },
    { dim_id: "D2", sort_no: 2, dim_name: "处理专业度", required: true },
    { dim_id: "D3", sort_no: 3, dim_name: "服务态度", required: true },
  ],
};
const offboarding = {
  offboard_id: "OFF000001",
  person_id: "P000017",
  person_name: "王磊",
  reason: "项目周期结束",
  status: "DONE",
  items: [
    { item_type: "ACCOUNT", status: "DONE", result_msg: "账号已停用" },
    { item_type: "MAINTAIN", status: "PENDING", result_msg: "待移交" },
    { item_type: "TOKEN", status: "FAILED", result_msg: "吊销重试中" },
    { item_type: "GW_GRANT", status: "DONE", result_msg: "网关授权已吊销" },
  ],
  handovers: [{ ci_id: "HOST000003", target_person_id: "P000010", result: "DONE" }],
};

function setup(kind: "survey" | "entry", data: unknown, status = 200, postStatus = 200) {
  const path = kind === "survey" ? "/api/v1/surveys/pending" : "/api/v1/entry/offboarding";
  installFetch({
    "GET /api/v1/auth/me": () => ok({ user_id: "demo", roles: ["R1"] }),
    "GET /api/v1/surveys": () => ok({ items: [] }),
    "GET /api/v1/tickets": () => ok({ items: [], total: 0 }),
    ["GET " + path]: () => (status === 200 ? ok(data) : { status, code: "NOT_FOUND" }),
    ["POST " + (kind === "survey" ? "/api/v1/surveys/ANS000004/submit" : path)]: () =>
      postStatus === 200 ? ok({}) : { status: postStatus, code: "METHOD_NOT_ALLOWED" },
  });
  return render(
    <AuthProvider>{kind === "survey" ? <SurveyPage tab="design" /> : <EntryPage tab="tickets" />}</AuthProvider>,
  );
}

function activate(kind: "survey" | "entry") {
  fireEvent.click(screen.getByRole("tab", { name: kind === "survey" ? "待填问卷" : "离场与交接" }));
}

afterEach(() => {
  cleanup();
  message.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("待填问卷与离场交接", () => {
  it.each(["array", "items", "records", "list"])("待填问卷兼容 %s 结构并按切页加载", async (shape) => {
    const data = shape === "array" ? [pending] : { [shape]: [pending] };
    setup("survey", data);
    expect(calls.some((c) => c.path.endsWith("/pending"))).toBe(false);
    activate("survey");
    expect(await screen.findByText("服务满意度回访")).toBeInTheDocument();
  });

  it("填写问卷按维度提交 scores 与 suggestion 并刷新列表", async () => {
    setup("survey", { items: [pending] });
    activate("survey");
    fireEvent.click(await screen.findByRole("button", { name: "填写问卷" }));
    const dialog = within(await screen.findByRole("dialog"));
    for (const [label, value] of [
      ["响应及时性", "5"],
      ["处理专业度", "4"],
      ["服务态度", "3"],
    ]) {
      fireEvent.change(dialog.getByLabelText(label), { target: { value } });
    }
    fireEvent.change(dialog.getByLabelText("评价建议"), { target: { value: "响应及时" } });
    fireEvent.click(dialog.getByRole("button", { name: "提交问卷" }));
    expect(await screen.findByText("问卷提交成功")).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST");
    expect(post?.path).toBe("/api/v1/surveys/ANS000004/submit");
    expect(post?.body).toEqual({
      scores: { D1: 5, D2: 4, D3: 3 },
      suggestion: "响应及时",
    });
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith("/pending"))).toHaveLength(2));
  });

  it.each(["array", "items", "records", "list"])("离场交接兼容 %s 结构并映射 items 回收状态", async (shape) => {
    setup("entry", shape === "array" ? [offboarding] : { [shape]: [offboarding] });
    activate("entry");
    expect(await screen.findByText("王磊（P000017）")).toBeInTheDocument();
    for (const text of ["P000010（1 台主机）", "项目周期结束", "已完成", "待完成", "失败", "账号停用", "维护关系交接", "授权与令牌失效"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it("发起离场交接提交 successor_user_id 并刷新列表", async () => {
    setup("entry", { items: [] });
    activate("entry");
    fireEvent.click(await screen.findByRole("button", { name: "发起离场交接" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("离场人员"), { target: { value: "P000017" } });
    fireEvent.change(dialog.getByLabelText("接手维护人账号（如 ops01）"), { target: { value: "ops01" } });
    fireEvent.change(dialog.getByLabelText("离场原因"), { target: { value: "岗位调整" } });
    fireEvent.click(dialog.getByRole("button", { name: "提交离场交接" }));
    expect(await screen.findByText("离场交接发起成功")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      person_id: "P000017",
      successor_user_id: "ops01",
      reason: "岗位调整",
    });
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith("/offboarding") && c.method === "GET")).toHaveLength(2));
  });

  it.each([404, 405])("待填问卷接口返回 %s 时展示友好中文提示", async (status) => {
    setup("survey", [], status);
    activate("survey");
    expect(await screen.findByText("待填问卷接口尚未上线，后端就绪后即可在线填答")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/NOT_FOUND|METHOD_NOT_ALLOWED/);
  });

  it.each([404, 405])("离场交接接口返回 %s 时展示友好中文提示", async (status) => {
    setup("entry", [], status);
    activate("entry");
    expect(await screen.findByText("离场交接接口尚未上线，后端就绪后即可发起")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/NOT_FOUND|METHOD_NOT_ALLOWED/);
  });
});
