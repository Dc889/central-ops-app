// P5 内嵌运行时：忠实执行 p5.mjs 契约逻辑，供 Java 侧车调用。
import http from "node:http";
import crypto from "node:crypto";
import { createP5Store, createP5Handler } from "./p5.mjs";

const PORT = Number(process.env.P5_PORT || 18082);
const TOKEN = process.env.P5_INTERNAL_TOKEN || "";
let epoch = Number(process.env.P5_EPOCH || 1);
let users = {};
let biz = [];
let cis = [];
let store = createP5Store();
let handler = createP5Handler({
  store,
  users,
  biz,
  cis,
  epoch: () => epoch,
});

function envelope(code, message, data, errors, requestId) {
  const time = new Date(Date.now() + 8 * 3600e3).toISOString().replace("Z", "+08:00");
  return JSON.stringify({
    code,
    message,
    data: data ?? null,
    errors: errors || [],
    request_id: requestId || cryptoRandom(),
    server_time: time,
  });
}

function cryptoRandom() {
  return crypto.randomUUID();
}

function auth(req) {
  if (!TOKEN) return true;
  return req.headers["x-p5-internal-token"] === TOKEN;
}

function rebuild() {
  store = createP5Store();
  handler = createP5Handler({
    store,
    users,
    biz,
    cis,
    epoch: () => epoch,
  });
}

async function readRaw(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const requestId = req.headers["x-request-id"] || cryptoRandom();
  const url = new URL(req.url, "http://127.0.0.1");
  const send = (code, data, errors, headers = {}, message) => {
    if (code === "__BINARY__") {
      const h = {
        "Content-Type": data.type,
        "Content-Length": data.buf.length,
        "X-Request-Id": requestId,
        "X-Reset-Epoch": String(epoch),
        "X-Content-Type-Options": "nosniff",
      };
      if (data.filename) {
        h["Content-Disposition"] =
          "attachment; filename*=UTF-8''" + encodeURIComponent(data.filename);
      }
      if (data.truncated) h["X-Truncated"] = "true";
      if (data.type === "image/svg+xml") h["Content-Security-Policy"] = "sandbox";
      res.writeHead(200, { ...h, ...headers });
      res.end(data.buf);
      return;
    }
    if (code === "__GATEWAY_ERROR__") {
      res.writeHead(data.status, {
        "Content-Type": "application/json; charset=utf-8",
        "X-Request-Id": data.request_id || requestId,
      });
      res.end(
        envelope(
          data.body?.code || "ERROR",
          data.body?.message || data.body?.code || "请求失败",
          null,
          [],
          data.request_id || requestId
        )
      );
      return;
    }
    const status =
      {
        OK: 200,
        BAD_REQUEST: 400,
        UNAUTHENTICATED: 401,
        LOGIN_FAILED: 401,
        FORBIDDEN: 403,
        COCKPIT_DENIED: 403,
        APP_DISABLED: 403,
        NOT_FOUND: 404,
        METHOD_NOT_ALLOWED: 405,
        VERSION_CONFLICT: 409,
        STATE_CONFLICT: 409,
        DUPLICATE_NAME: 409,
        IN_USE: 409,
        VALIDATION_FAILED: 422,
        READONLY_VIOLATION: 422,
        RATE_LIMITED: 429,
        INTERNAL_ERROR: 500,
      }[code] || 500;
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-Id": requestId,
      "X-Reset-Epoch": String(epoch),
      ...headers,
    });
    res.end(envelope(code, message || code, data, errors, requestId));
  };

  try {
    if (!auth(req) && url.pathname !== "/health") {
      send("FORBIDDEN", null, [{ code: "FORBIDDEN", field: "", msg: "内嵌令牌无效" }]);
      return;
    }
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "UP", epoch }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/internal/bootstrap") {
      const raw = await readRaw(req);
      const body = JSON.parse(raw.toString("utf8") || "{}");
      if (body.users) users = body.users;
      if (body.biz) biz = body.biz;
      if (body.cis) cis = body.cis;
      if (body.epoch != null) epoch = Number(body.epoch);
      rebuild();
      send("OK", { ok: true, epoch });
      return;
    }
    if (req.method === "POST" && url.pathname === "/internal/reset") {
      const raw = await readRaw(req);
      const body = JSON.parse(raw.toString("utf8") || "{}");
      if (body.epoch != null) epoch = Number(body.epoch);
      if (body.users) users = body.users;
      if (body.biz) biz = body.biz;
      if (body.cis) cis = body.cis;
      rebuild();
      send("OK", { ok: true, epoch });
      return;
    }

    // 网关外部入口
    if (url.pathname.startsWith("/gw/")) {
      if (handler.gateway(req, url, send)) return;
      send("NOT_FOUND");
      return;
    }

    // /api/v1/vis|rpt|play|gw/*
    if (!url.pathname.startsWith("/api/v1/")) {
      send("NOT_FOUND");
      return;
    }
    const userHeader = req.headers["x-p5-user"];
    if (!userHeader) {
      send("UNAUTHENTICATED");
      return;
    }
    let user;
    try {
      user = JSON.parse(Buffer.from(String(userHeader), "base64url").toString("utf8"));
    } catch {
      send("BAD_REQUEST", null, [{ code: "BAD_REQUEST", field: "X-P5-User", msg: "用户上下文无效" }]);
      return;
    }
    const handled = await handler(req, url.pathname, url.searchParams, user, null, send);
    if (!handled) send("NOT_FOUND");
  } catch (e) {
    console.error(e);
    send("INTERNAL_ERROR", null, [{ code: "INTERNAL_ERROR", field: "", msg: String(e.message || e) }]);
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("P5 sidecar listening on 127.0.0.1:" + PORT);
});
