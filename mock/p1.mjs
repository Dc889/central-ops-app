import crypto from "node:crypto";

export function createP1Mock({ USERS, BIZ, CIS, sessions, password, nowIso, paginate, cookies, readBody }) {
  const initialBiz = structuredClone(BIZ);
  const initialCis = structuredClone(CIS);
  let epoch = 1;
  let audits = [];
  let groups = [];
  const consoles = new Set();
  const resetJobs = new Map();
  const appCode = process.env.MOCK_GATEWAY_APP_CODE || "mock-verifier";
  const appSecret = process.env.MOCK_GATEWAY_APP_SECRET || "mock-gateway-secret";

  const roles = [
    ["R1", "运维管理员"], ["R2", "合规审核员"], ["R3", "监理"], ["R4", "一线运维工程师"],
    ["R5", "服务台坐席"], ["R6", "安全与数据管理员"], ["R7", "受访用户"], ["R8", "只读访客"],
  ];
  const spaces = [{ space_id: "SPACE-001", space_name: "平台默认空间", members: ["admin01", "ops01", "sec01"] }];

  function audit(user, action, objectType, objectId, result, requestId, req) {
    const time = nowIso();
    audits.unshift({
      audit_id: "AUD-" + crypto.randomUUID(), operator_id: user?.user_id ?? null,
      operator_role: user?.roles?.[0] ?? null, object_type: objectType, object_id: objectId ?? null,
      action, occurred_at: time, result, client_ip: req.socket.remoteAddress || null,
      request_id: requestId, reset_epoch: epoch, detail: {}, created_at: time, updated_at: time,
    });
  }

  const invalid = (send, field, msg = "参数非法") => send("VALIDATION_FAILED", null, [{ code: "VALIDATION_FAILED", field, msg }]);
  const has = (u, allowed) => u && u.roles.some(r => allowed.includes(r));
  const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);

  function page(send, list, q, sorts, pk) {
    const r = paginate(list, q, new Set(sorts), pk);
    return r.errors ? send("VALIDATION_FAILED", null, r.errors) : send("OK", r);
  }

  function writeError(req) {
    const id = req.headers["x-request-id"];
    if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return ["BAD_REQUEST", "X-Request-Id"];
    const supplied = req.headers["x-reset-epoch"];
    if (supplied === undefined || !/^\d+$/.test(String(supplied))) return ["BAD_REQUEST", "X-Reset-Epoch"];
    if (Number(supplied) !== epoch) return ["STATE_CONFLICT", "X-Reset-Epoch"];
    return null;
  }

  async function handle(req, res, url, send, requestId) {
    const p = url.pathname;
    const q = url.searchParams;
    const method = req.method;
    const ck = cookies(req);
    const user = ck.OPS_SID && sessions.has(ck.OPS_SID) ? USERS[sessions.get(ck.OPS_SID)] : null;
    const consoleOk = Boolean(ck.OPS_CONSOLE_SID && consoles.has(ck.OPS_CONSOLE_SID));

    if (p.startsWith("/gw/")) {
      const hasApp = req.headers["x-app-code"] !== undefined || req.headers["x-app-secret"] !== undefined;
      const hasUser = req.headers["x-user-token"] !== undefined;
      if (hasApp && hasUser) return send("CRED_AMBIGUOUS"), true;
      const validApp = req.headers["x-app-code"] === appCode && req.headers["x-app-secret"] === appSecret;
      if (!validApp) return send("IDENTITY_INVALID"), true;
      if (!["/gw/ping", "/gw/hosts"].includes(p)) return send("NOT_FOUND"), true;
      if (method !== "GET") return send("METHOD_DENIED"), true;
      if (p === "/gw/ping") return send("OK", { ok: true }), true;
      const items = CIS.filter(c => c.ci_type === "HOST" &&
        (!q.get("biz_id") || c.biz_id === q.get("biz_id")) &&
        (!q.get("ci_id") || c.ci_id === q.get("ci_id")))
        .map(c => ({ ci_id: c.ci_id, hostname: c.ci_name, device_model: c.device_model, biz_id: c.biz_id, run_status: c.run_status }));
      return send("OK", { items }), true;
    }

    if (p.startsWith("/api/v1/demo/")) {
      if (p === "/api/v1/demo/login" && method === "POST") {
        const body = await readBody(req);
        if (!isObject(body) || typeof body.username !== "string" || !body.username || typeof body.password !== "string" || !body.password)
          return invalid(send, "username", "用户名和口令必填"), true;
        const name = body.username.trim().toLowerCase();
        const u = USERS[name];
        if (!u || u.status !== "ACTIVE" || body.password !== password) return send("LOGIN_FAILED"), true;
        if (u.user_id !== "admin01") {
          audit(u, "DEMO_LOGIN", "DEMO", null, "DENIED", requestId, req);
          return send("COCKPIT_DENIED"), true;
        }
        const sid = crypto.randomUUID();
        consoles.add(sid);
        return send("OK", { ok: true }, [], { "Set-Cookie": "OPS_CONSOLE_SID=" + sid + "; Path=/api/v1/demo; HttpOnly; SameSite=Lax" }), true;
      }

      if (p === "/api/v1/demo/reset" && method === "POST") {
        const retryCred = req.headers["x-reset-cred"];
        const retry = retryCred && [...resetJobs.values()].some(j => j.task_cred === retryCred && j.status === "FAILED");
        if (!consoleOk && !retry) {
          const denied = !user ? "UNAUTHENTICATED" : "FORBIDDEN";
          if (user) audit(user, "DEMO_RESET", "DEMO", null, "DENIED", requestId, req);
          return send(denied), true;
        }
        const err = writeError(req);
        if (err) return send(err[0], null, [{ code: err[0], field: err[1], msg: "请求头校验失败" }]), true;
        sessions.clear();
        consoles.clear();
        BIZ.splice(0, BIZ.length, ...structuredClone(initialBiz));
        CIS.splice(0, CIS.length, ...structuredClone(initialCis));
        groups = [];
        epoch += 1;
        const id = "RESET-" + crypto.randomUUID();
        const cred = crypto.randomUUID();
        resetJobs.set(id, { task_cred: cred, step: 7, status: "SUCCESS", diff: [] });
        const business = crypto.randomUUID();
        const consoleSid = crypto.randomUUID();
        sessions.set(business, "admin01");
        consoles.add(consoleSid);
        audit(USERS.admin01, "DEMO_RESET", "DEMO", id, "SUCCESS", requestId, req);
        return send("OK", { reset_job_id: id, task_cred: cred }, [], {
          "Set-Cookie": [
            "OPS_SID=" + business + "; Path=/; HttpOnly; SameSite=Lax",
            "OPS_CONSOLE_SID=" + consoleSid + "; Path=/api/v1/demo; HttpOnly; SameSite=Lax",
          ],
        }), true;
      }

      const progress = /^\/api\/v1\/demo\/reset\/([^/]+)$/.exec(p);
      if (progress && method === "GET") {
        const cred = req.headers["x-reset-cred"];
        if (!cred) return invalid(send, "X-Reset-Cred", "必填"), true;
        let id;
        try { id = decodeURIComponent(progress[1]); } catch { return invalid(send, "reset_job_id"), true; }
        const job = resetJobs.get(id);
        if (!job) return send("NOT_FOUND"), true;
        if (job.task_cred !== cred) return send("FORBIDDEN"), true;
        return send("OK", { step: job.step, status: job.status, diff: job.diff }), true;
      }
      return send("NOT_FOUND"), true;
    }

    const groupMatch = /^\/api\/v1\/groups\/([^/]+)$/.exec(p);
    const bizMatch = /^\/api\/v1\/cmdb\/biz\/([^/]+)$/.exec(p);
    const spaceMatch = /^\/api\/v1\/spaces\/([^/]+)\/members$/.exec(p);
    const relationMatch = /^\/api\/v1\/cmdb\/cis\/([^/]+)\/relations$/.exec(p);
    const owned = ["/api/v1/users", "/api/v1/dicts", "/api/v1/spaces", "/api/v1/audits", "/api/v1/groups"].includes(p)
      || groupMatch || bizMatch || spaceMatch || relationMatch;
    if (!owned) return false;
    if (!user) return send("UNAUTHENTICATED"), true;

    const deny = () => {
      audit(user, method + " " + p, "ACCESS", null, "DENIED", requestId, req);
      send("FORBIDDEN");
      return true;
    };
    let matchId = null;
    const match = groupMatch || bizMatch || spaceMatch || relationMatch;
    if (match) {
      try { matchId = decodeURIComponent(match[1]); } catch { return invalid(send, "id"), true; }
    }

    if (method === "GET" && p === "/api/v1/users") {
      if (!has(user, ["R1"])) return deny();
      let list = Object.values(USERS).map(u => ({
        user_id: u.user_id, person_id: u.person_id, username: u.user_id,
        email: u.user_id + "@example.com", dept_id: null, status: u.status,
        auth_epoch: 1, reassigned_epoch: 1, can_handle_entry: false, last_login_at: null,
        row_version: 1, updated_at: "2026-12-29T09:00:00.000+08:00", roles: u.roles, name: u.name,
      }));
      const k = (q.get("keyword") || "").trim().toLowerCase();
      if (k) list = list.filter(u => u.username.toLowerCase().includes(k) || u.name.toLowerCase().includes(k));
      if (q.get("status")) list = list.filter(u => u.status === q.get("status"));
      if (q.get("role_code")) list = list.filter(u => u.roles.includes(q.get("role_code")));
      list = list.map(({ name, ...u }) => u);
      return page(send, list, q, ["user_id", "username", "updated_at"], "user_id"), true;
    }

    if (method === "GET" && p === "/api/v1/dicts") {
      if (!has(user, ["R1", "R2", "R3", "R4", "R5", "R6", "R7"])) return deny();
      const kind = q.get("kind");
      const dicts = {
        ROLE: roles.map(([code, label]) => ({ code, label })),
        DEPT: [],
        COMPANY: [{ code: "COMP-001", label: "示例单位" }],
        FUNC_GROUP: [{ code: "FG-001", label: "运维组" }],
        DEVICE_MODEL: ["N1", "N2", "G1", "G2"].map(code => ({ code, label: code })),
        SERVICE_LEVEL: [],
        PROJECT: BIZ.map(b => ({ code: b.project_id, label: b.biz_name })),
        ORG: [{ code: "ORG-001", label: "示例组织" }],
      };
      if (!kind || !Object.hasOwn(dicts, kind)) return invalid(send, "kind"), true;
      return send("OK", dicts[kind]), true;
    }

    if (method === "GET" && p === "/api/v1/spaces") {
      if (!has(user, ["R1", "R4", "R6"])) return deny();
      return send("OK", spaces.map(s => ({ space_id: s.space_id, space_name: s.space_name, is_member: s.members.includes(user.user_id) }))), true;
    }
    if (method === "GET" && spaceMatch) {
      if (!has(user, ["R1"])) return deny();
      const s = spaces.find(x => x.space_id === matchId);
      if (!s) return send("NOT_FOUND"), true;
      return send("OK", s.members.map(id => ({ user_id: id, name: USERS[id].name }))), true;
    }

    if (method === "GET" && p === "/api/v1/audits") {
      if (!has(user, ["R1", "R6"])) return deny();
      const selected = q.get("reset_epoch");
      if (selected && selected !== "ALL" && !/^\d+$/.test(selected)) return invalid(send, "reset_epoch"), true;
      let list = audits.filter(a => selected === "ALL" || a.reset_epoch === (selected ? Number(selected) : epoch));
      for (const f of ["operator_id", "object_type", "object_id", "result"]) {
        if (q.get(f)) list = list.filter(a => a[f] === q.get(f));
      }
      const k = (q.get("keyword") || "").trim().toLowerCase();
      if (k) list = list.filter(a => [a.action, a.object_type, a.object_id].some(v => String(v ?? "").toLowerCase().includes(k)));
      for (const f of ["from", "to"]) {
        if (q.get(f)) {
          const t = Date.parse(q.get(f));
          if (Number.isNaN(t)) return invalid(send, f), true;
          list = list.filter(a => f === "from" ? Date.parse(a.occurred_at) >= t : Date.parse(a.occurred_at) <= t);
        }
      }
      const r = paginate(list, q, new Set(["updated_at", "occurred_at", "created_at"]), "audit_id");
      if (r.errors) return send("VALIDATION_FAILED", null, r.errors), true;
      return send("OK", { ...r, items: r.items.map(({ updated_at, ...a }) => a) }), true;
    }

    if (method === "GET" && relationMatch) {
      if (!has(user, ["R1", "R4", "R5", "R6"])) return deny();
      const ci = CIS.find(c => c.ci_id === matchId);
      if (!ci) return send("NOT_FOUND"), true;
      const depth = q.has("depth") ? Number(q.get("depth")) : 2;
      if (!Number.isInteger(depth) || depth < 1 || depth > 3) return invalid(send, "depth"), true;
      return send("OK", { nodes: [{ id: ci.ci_id, name: ci.ci_name, type: ci.ci_type }], edges: [] }), true;
    }

    if (method === "GET" && p === "/api/v1/groups") {
      if (!has(user, ["R1", "R2", "R3", "R4", "R5", "R6", "R7"])) return deny();
      const k = (q.get("keyword") || "").trim().toLowerCase();
      const list = groups.filter(g => !k || g.group_name.toLowerCase().includes(k)).map(g => has(user, ["R1"])
        ? { group_id: g.group_id, group_name: g.group_name, member_count: g.members.length, row_version: g.row_version, updated_at: g.updated_at }
        : { group_id: g.group_id, group_name: g.group_name, updated_at: g.updated_at });
      const r = paginate(list, q, new Set(["updated_at", "group_name", "group_id"]), "group_id");
      if (r.errors) return send("VALIDATION_FAILED", null, r.errors), true;
      return send("OK", { ...r, items: r.items.map(({ updated_at, ...g }) => g) }), true;
    }
    if (method === "GET" && groupMatch) {
      if (!has(user, ["R1"])) return deny();
      const g = groups.find(x => x.group_id === matchId);
      if (!g) return send("NOT_FOUND"), true;
      const { updated_at, ...out } = g;
      return send("OK", out), true;
    }

    const isGroupWrite = (p === "/api/v1/groups" && method === "POST") || (groupMatch && ["PUT", "DELETE"].includes(method));
    const isBizWrite = bizMatch && method === "PATCH";
    if (!isGroupWrite && !isBizWrite) return send("NOT_FOUND"), true;
    if (!has(user, ["R1"])) return deny();

    const err = writeError(req);
    if (err) return send(err[0], null, [{ code: err[0], field: err[1], msg: "请求头校验失败" }]), true;
    const body = await readBody(req);
    if (!isObject(body)) return invalid(send, "body"), true;

    if (isBizWrite) {
      const biz = BIZ.find(x => x.biz_id === matchId);
      if (!biz) return send("NOT_FOUND"), true;
      const allowed = ["row_version", "owner_user_id", "ops_owner_user_id", "biz_level", "lifecycle"];
      for (const k of Object.keys(body)) if (!allowed.includes(k)) return invalid(send, k, "字段不可修改"), true;
      if (!Number.isInteger(body.row_version)) return invalid(send, "row_version"), true;
      if ("biz_level" in body && !["L1", "L2", "L3"].includes(body.biz_level)) return invalid(send, "biz_level"), true;
      if ("lifecycle" in body && !["BUILDING", "RUNNING", "CHANGING", "OFFLINE"].includes(body.lifecycle)) return invalid(send, "lifecycle"), true;
      for (const f of ["owner_user_id", "ops_owner_user_id"]) {
        if (f in body && body[f] !== null && !USERS[body[f]]) return invalid(send, f), true;
      }
      if ("owner_user_id" in body && !body.owner_user_id) return invalid(send, "owner_user_id"), true;
      if (body.row_version !== biz.row_version) return send("VERSION_CONFLICT"), true;
      for (const f of allowed.slice(1)) if (f in body) biz[f] = body[f];
      biz.row_version += 1;
      biz.updated_at = nowIso();
      audit(user, "UPDATE", "CMDB_BIZ", biz.biz_id, "SUCCESS", requestId, req);
      return send("OK", biz), true;
    }

    const create = p === "/api/v1/groups" && method === "POST";
    const g = create ? null : groups.find(x => x.group_id === matchId);
    if (!create && !g) return send("NOT_FOUND"), true;
    if (method === "DELETE") {
      const v = q.get("row_version");
      if (v === null || !/^\d+$/.test(v)) return invalid(send, "row_version"), true;
      if (Number(v) !== g.row_version) return send("VERSION_CONFLICT"), true;
      groups = groups.filter(x => x !== g);
      audit(user, "DELETE", "SYS_GROUP", g.group_id, "SUCCESS", requestId, req);
      return send("OK", { deleted: true }), true;
    }
    const name = typeof body.group_name === "string" ? body.group_name.trim() : "";
    if (name.length < 1 || name.length > 50) return invalid(send, "group_name"), true;
    if (!create && !Number.isInteger(body.row_version)) return invalid(send, "row_version"), true;
    if (!create && body.row_version !== g.row_version) return send("VERSION_CONFLICT"), true;
    if (groups.some(x => x !== g && x.group_name === name)) return send("DUPLICATE_NAME"), true;
    if (create) {
      const created = { group_id: "GRP-" + crypto.randomUUID(), group_name: name, members: [], row_version: 1, updated_at: nowIso() };
      groups.push(created);
      audit(user, "CREATE", "SYS_GROUP", created.group_id, "SUCCESS", requestId, req);
      return send("OK", { group_id: created.group_id, row_version: created.row_version }), true;
    }
    g.group_name = name;
    g.row_version += 1;
    g.updated_at = nowIso();
    audit(user, "UPDATE", "SYS_GROUP", g.group_id, "SUCCESS", requestId, req);
    return send("OK", { id: g.group_id, status: "ACTIVE", row_version: g.row_version }), true;
  }

  return { handle, audit, epoch: () => epoch };
}
