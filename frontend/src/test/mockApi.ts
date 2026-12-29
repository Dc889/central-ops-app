// 测试用接口替身：按契约返回响应体，并记录请求，便于断言页面发出的入参。
import { vi } from "vitest";

export interface Call { method: string; path: string; query: URLSearchParams; body: unknown }
export const calls: Call[] = [];

type Handler = (c: Call) => { status: number; code: string; data?: unknown; message?: string };

export function envelope(status: number, code: string, data: unknown = null, message = "") {
  return { status, code, data, message };
}

export function installFetch(routes: Record<string, Handler>) {
  calls.length = 0;
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase();
    const call: Call = { method, path: url.pathname, query: url.searchParams, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const h = routes[method + " " + url.pathname] ?? Object.entries(routes).find(([k]) => {
      const [m, p] = k.split(" ");
      return m === method && p.endsWith("*") && url.pathname.startsWith(p.slice(0, -1));
    })?.[1];
    const r = h ? h(call) : { status: 404, code: "NOT_FOUND" };
    const body = { code: r.code, message: r.message ?? (r.code === "OK" ? "成功" : r.code), data: r.data ?? null, errors: [], request_id: "t", server_time: "2026-12-29T10:00:00.000+08:00" };
    return new Response(JSON.stringify(body), { status: r.status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
