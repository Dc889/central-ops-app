import { act, render, screen } from "@testing-library/react";
import { vi } from "vitest";

type Client = typeof import("./client").api;
interface Sent { method: string; path: string; headers: Headers; credentials?: RequestCredentials }

let sent: Sent[];

function response(data: unknown, options: { status?: number; code?: string; header?: string; envelopeEpoch?: number } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.header !== undefined) headers["X-Reset-Epoch"] = options.header;
  return new Response(JSON.stringify({
    code: options.code ?? "OK", message: "", data, errors: [], request_id: "test",
    server_time: "2026-12-29T10:00:00.000+08:00",
    ...(options.envelopeEpoch !== undefined ? { reset_epoch: options.envelopeEpoch } : {}),
  }), { status: options.status ?? 200, headers });
}

function stub(handler: (method: string, path: string) => Response) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const path = new URL(String(input), "http://localhost").pathname;
    sent.push({ method, path, headers: new Headers(init?.headers), credentials: init?.credentials });
    return handler(method, path);
  }));
}

async function writeAll(api: Client, epoch: string) {
  const start = sent.length;
  await api.post("/cmdb/test", { value: 1 });
  await api.put("/cmdb/test", { value: 2 });
  await api.patch("/cmdb/test", { value: 3 });
  await api.delete("/cmdb/test", { row_version: 1 });
  await api.post("/auth/logout");
  const writes = sent.slice(start);
  expect(writes.map(w => w.method)).toEqual(["POST", "PUT", "PATCH", "DELETE", "POST"]);
  for (const w of writes) {
    expect(w.headers.get("X-Reset-Epoch")).toBe(epoch);
    expect(w.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(w.credentials).toBe("include");
  }
}

beforeEach(() => {
  sent = [];
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("X-Reset-Epoch", () => {
  it("尚无轮次信息时写请求使用默认轮次 1，读请求不携带该请求头", async () => {
    stub(() => response({ ok: true }));
    const { api } = await import("./client");
    await writeAll(api, "1");
    await api.get("/cmdb/cis");
    expect(sent[sent.length - 1].headers.has("X-Reset-Epoch")).toBe(false);
  });

  it("登录成功后记录轮次，退出登录发送当前轮次", async () => {
    let epoch = 4;
    stub((method, path) => {
      if (path === "/api/v1/auth/login") return response({ user_id: "admin01", roles: ["R1"], expire_at: "", reset_epoch: 3 });
      if (path === "/api/v1/auth/me") {
        const me = { user_id: "admin01", person_id: "P000001", name: "测试用户", roles: ["R1"], can_handle_entry: false, menus: [], perms: [], env: "demo", reset_epoch: epoch };
        return method === "GET" && sent.some(s => s.path === "/api/v1/auth/login")
          ? response(me)
          : response(null, { status: 401, code: "UNAUTHENTICATED" });
      }
      return response({ ok: true });
    });
    const { AuthProvider, useAuth } = await import("../auth/AuthContext");
    let auth: ReturnType<typeof useAuth> | undefined;
    function Probe() {
      auth = useAuth();
      return <span>{auth.state.kind}</span>;
    }
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText("anonymous");

    const { api } = await import("./client");
    await api.post("/auth/login", { username: "admin01", password: "example" });
    await api.post("/cmdb/test");
    expect(sent[sent.length - 1].headers.get("X-Reset-Epoch")).toBe("3");

    epoch = 5;
    await act(async () => { await auth!.login("admin01", "example"); });
    await screen.findByText("authenticated");
    await act(async () => { await auth!.logout(); });
    const logout = sent.filter(s => s.path === "/api/v1/auth/logout");
    expect(logout).toHaveLength(1);
    expect(logout[0].method).toBe("POST");
    expect(logout[0].headers.get("X-Reset-Epoch")).toBe("5");
    expect(logout[0].credentials).toBe("include");
  });

  it("从响应头、健康检查和会话响应更新全部写请求的轮次", async () => {
    stub((_method, path) => {
      if (path === "/api/v1/health") return response({ status: "UP", reset_epoch: 6 });
      if (path === "/api/v1/auth/me") return response({ reset_epoch: 7 });
      if (path === "/api/v1/envelope") return response({}, { envelopeEpoch: 8 });
      if (path === "/api/v1/header") return response({ ok: true }, { header: "9" });
      return response({ ok: true });
    });
    const { api } = await import("./client");
    await api.get("/health");
    await writeAll(api, "6");
    await api.get("/auth/me");
    await writeAll(api, "7");
    await api.get("/envelope");
    await writeAll(api, "8");
    await api.get("/header");
    await writeAll(api, "9");
    await writeAll(api, "9");
  });

  it("旧轮次写入返回 409 时不自动重试，并记录服务端返回的新轮次", async () => {
    stub((method) => method === "POST"
      ? response(null, { status: 409, code: "STATE_CONFLICT", header: "10" })
      : response({ reset_epoch: null }));
    const { api } = await import("./client");
    await expect(api.post("/cmdb/test")).rejects.toMatchObject({ status: 409, code: "STATE_CONFLICT" });
    expect(sent).toHaveLength(1);
    expect(sent[0].headers.get("X-Reset-Epoch")).toBe("1");
    await api.get("/health");
    stub(() => response({ ok: true }));
    await writeAll(api, "10");
  });
});
