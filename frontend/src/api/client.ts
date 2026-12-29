// 统一调用层：响应体按接口契约 1.3，{ code, message, data, errors, request_id, server_time }。
export interface ApiErrorItem { code: string; field: string; msg: string }
export interface Envelope<T> {
  code: string;
  message: string;
  data: T;
  errors: ApiErrorItem[];
  request_id: string;
  server_time: string;
}
export interface Page<T> { items: T[]; total: number; page: number; page_size: number }

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: ApiErrorItem[];
  constructor(status: number, code: string, message: string, errors: ApiErrorItem[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

type Query = Record<string, string | number | boolean | undefined>;

function toQuery(q?: Query): string {
  if (!q) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v !== undefined && v !== "") p.set(k, String(v));
  }
  const s = p.toString();
  return s ? "?" + s : "";
}

async function request<T>(method: "GET" | "POST" | "PATCH", path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-Request-Id"] = crypto.randomUUID();
  const res = await fetch("/api/v1" + path + toQuery(opts.query), {
    method,
    headers,
    credentials: "include",
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const env = (await res.json()) as Envelope<T>;
  if (!res.ok || env.code !== "OK") {
    throw new ApiError(res.status, env.code, env.message, env.errors ?? []);
  }
  return env.data;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>("GET", path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, { body: body ?? {} }),
};
