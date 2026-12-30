// 统一调用层：响应体按接口契约 1.3，{ code, message, data, errors, request_id, server_time }。
export interface ApiErrorItem { code: string; field: string; msg: string }
export interface Envelope<T> {
  code: string | 0;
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
  data?: unknown;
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

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const WRITE_METHODS = new Set<Method>(["POST", "PUT", "PATCH", "DELETE"]);
let resetEpoch = "1";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function normalizeEpoch(v: unknown): string | null {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return String(v);
  if (typeof v === "string" && /^\d+$/.test(v.trim())) return String(Number(v.trim()));
  return null;
}

function recordEpoch(res: Response, env?: unknown): boolean {
  let found: string | null = null;
  if (isRecord(env)) {
    if (isRecord(env.data)) found = normalizeEpoch(env.data.reset_epoch);
    if (found === null) found = normalizeEpoch(env.reset_epoch);
  }
  if (found === null) found = normalizeEpoch(res.headers?.get("X-Reset-Epoch"));
  if (found !== null) resetEpoch = found;
  return found !== null;
}

function newRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function request<T>(method: Method, path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (WRITE_METHODS.has(method)) {
    headers["X-Request-Id"] = newRequestId();
    headers["X-Reset-Epoch"] = resetEpoch;
  }
  const res = await fetch("/api/v1" + path + toQuery(opts.query), {
    method,
    headers,
    credentials: "include",
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  recordEpoch(res);
  const env = (await res.json()) as Envelope<T>;
  recordEpoch(res, env);
  if (!res.ok || (env.code !== "OK" && env.code !== 0)) {
    const error = new ApiError(res.status, String(env.code), env.message, env.errors ?? []);
    error.data = env.data;
    throw error;
  }
  return env.data;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>("GET", path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, { body: body ?? {} }),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, { body: body ?? {} }),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, { body: body ?? {} }),
  delete: <T>(path: string, body?: unknown) => request<T>("DELETE", path, { body }),
  del: <T>(path: string, query?: Query) => request<T>("DELETE", path, { query }),
};

export function currentResetEpoch(): string { return resetEpoch; }

// 将接口错误整理为可直接展示的文字：优先使用字段明细。
export function describeError(e: unknown): string {
  if (e instanceof ApiError) {
    const detail = e.errors.map((x) => x.msg).filter(Boolean);
    return detail.length ? detail.join("；") : e.message;
  }
  return "请求失败，请重试";
}
