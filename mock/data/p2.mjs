import { createCollector } from "../../infra/collector-sim/collector.mjs";
// P2 算力主线（F16–F23）模拟接口：监控指标、采集插件、采集任务、监控策略、告警、屏蔽规则、丰富规则。
// 路径、入参、出参与错误码依据 docs/architecture/03_前后端接口协议与后端函数清单.md 第 7、8 章。
// 数据为设计文档 5.5.2、5.5.6 中的虚构演示数据，保存在进程内存中，重启后恢复为初始状态。

const T = (s) => "2026-12-29T" + s + ".000+08:00";

function seedMetrics() {
  const rows = [
    ["uptime", "设备运行时间", "HOST", "HOST", "NUMBER", "秒"],
    ["power_state", "电源状态", "HARDWARE", "HOST", "STATE", null],
    ["cpu_util", "CPU 使用率", "HOST", "HOST", "NUMBER", "%"],
    ["mem_util", "内存使用率", "HOST", "HOST", "NUMBER", "%"],
    ["disk_state", "磁盘状态", "HARDWARE", "HOST", "STATE", null],
    ["fan_state", "风扇状态", "HARDWARE", "HOST", "STATE", null],
    ["device_temp", "设备温度", "HARDWARE", "HOST", "NUMBER", "℃"],
    ["accel_util", "算力卡利用率", "CARD", "CARD", "NUMBER", "%"],
    ["accel_mem", "算力卡显存使用率", "CARD", "CARD", "NUMBER", "%"],
    ["accel_temp", "算力卡温度", "CARD", "CARD", "NUMBER", "℃"],
    ["accel_power", "算力卡功耗", "CARD", "CARD", "NUMBER", "W"],
  ];
  return rows.map(([metric_code, metric_name, category, obj_model, value_type, unit], i) => ({
    metric_code, obj_model, metric_name, category, value_type, unit,
    value_range: value_type === "STATE" ? { "0": "正常", "1": "异常" } : unit === "%" ? { min: 0, max: 100 } : null,
    dimensions: obj_model === "CARD" ? ["主机", "卡槽位"] : ["主机"],
    default_threshold: metric_code === "accel_temp" ? 85 : null,
    description: null, builtin: true, row_version: 1, updated_at: T("08:" + String(10 + i).padStart(2, "0") + ":00"),
  }));
}

function seedPlugins() {
  const mk = (plugin_id, plugin_name, plugin_type, device_models, version, status, metric_map, i) => ({
    plugin_id, plugin_name, plugin_type, device_models, remark: null, row_version: 1,
    updated_at: T("08:" + String(30 + i).padStart(2, "0") + ":00"),
    versions: [{ plugin_version: version, status, metric_map, row_version: 1 }],
  });
  const hostMap = [{ raw_metric: "cpu_usage", metric_code: "cpu_util" }, { raw_metric: "mem_usage", metric_code: "mem_util" }, { raw_metric: "chassis_temp", metric_code: "device_temp" }];
  return [
    mk("PLG000001", "推理型 GPU 服务器主机采集插件", "AGENT", ["G1"], "1.0.0", "DEPLOYED", hostMap, 0),
    mk("PLG000002", "推理型 GPU 服务器算力卡采集插件", "EXPORTER", ["G1", "G2"], "1.2.0", "DEPLOYED", [{ raw_metric: "card_temp", metric_code: "accel_temp" }, { raw_metric: "card_util", metric_code: "accel_util" }, { raw_metric: "card_mem", metric_code: "accel_mem" }, { raw_metric: "card_power", metric_code: "accel_power" }], 1),
    mk("PLG000003", "训练型 NPU 服务器主机采集插件", "AGENT", ["N1", "N2"], "1.0.0", "DEPLOYED", hostMap, 2),
    mk("PLG000004", "服务器带外硬件采集插件", "BMC", ["G1", "G2", "N1", "N2"], "1.1.0", "DEPLOYED", [{ raw_metric: "psu_state", metric_code: "power_state" }, { raw_metric: "fan_state", metric_code: "fan_state" }, { raw_metric: "disk_state", metric_code: "disk_state" }], 3),
    mk("PLG000005", "训练型 NPU 服务器脚本采集插件", "SCRIPT", ["N2"], "0.9.0", "UNDEPLOYED", [{ raw_metric: "sim_card_util", metric_code: "accel_util" }], 4),
  ];
}

function seedTasks() {
  const mk = (task_id, task_name, plugin_id, plugin_version, obj_model, targets, interval_sec, status, i) => ({
    task_id, plugin_id, plugin_version, deploy_status: status, dispatched_at: status === "NOT_DISPATCHED" ? null : T("09:0" + i + ":00"),
    task_name, obj_model, targets, interval_sec, params: {}, row_version: 1, updated_at: T("09:0" + i + ":00"),
    target_states: targets.map((ci_id) => ({ ci_id, dispatch_status: status === "NOT_DISPATCHED" ? "PENDING" : "SUCCESS", collect_state: status === "NOT_DISPATCHED" ? null : "NORMAL", dispatch_batch: status === "NOT_DISPATCHED" ? 0 : 1, fail_reason: null })),
  });
  return [
    mk("TASK000001", "推理服务器算力卡采集", "PLG000002", "1.2.0", "CARD", ["HOST000001", "HOST000002", "HOST000003"], 2, "SUCCESS", 1),
    mk("TASK000002", "训练服务器主机采集", "PLG000003", "1.0.0", "HOST", ["HOST000009", "HOST000010", "HOST000011", "HOST000012"], 60, "SUCCESS", 2),
    mk("TASK000003", "服务器硬件健康采集", "PLG000004", "1.1.0", "HOST", ["HOST000001", "HOST000002", "HOST000003", "HOST000009"], 60, "SUCCESS", 3),
    mk("TASK000004", "文档处理集群主机采集", "PLG000003", "1.0.0", "HOST", ["HOST000008"], 60, "NOT_DISPATCHED", 4),
  ];
}

function seedPolicies() {
  const mk = (policy_id, policy_name, metric_code, obj_model, task_ids, targets, conditions, status, i) => ({
    policy_id, space_id: "SPACE-001", policy_version: 1, metric_code, policy_name, policy_type: "THRESHOLD",
    task_ids, obj_model, targets, recover_cond: { consecutive: 3 }, active_time: { kind: "ALL_DAY" },
    notify: { target: "CMDB_OWNER" }, status, row_version: 1, updated_at: T("09:" + String(10 + i).padStart(2, "0") + ":00"),
    conditions, sources: task_ids,
  });
  const c = (threshold, level) => [{ operator: ">", threshold, consecutive: 3, level }];
  return [
    mk("POL000001", "推理服务器算力卡过热", "accel_temp", "CARD", ["TASK000001"], ["HOST000001", "HOST000002", "HOST000003"], c(85, "MAJOR"), "ENABLED", 1),
    mk("POL000002", "推理服务器算力卡高负载", "accel_util", "CARD", ["TASK000001"], ["HOST000001", "HOST000002", "HOST000003"], c(90, "MINOR"), "ENABLED", 2),
    mk("POL000003", "训练服务器 CPU 高负载", "cpu_util", "HOST", ["TASK000002"], ["HOST000009", "HOST000010", "HOST000011", "HOST000012"], c(90, "MINOR"), "ENABLED", 3),
    mk("POL000004", "训练服务器内存高占用", "mem_util", "HOST", ["TASK000002"], ["HOST000009", "HOST000010", "HOST000011", "HOST000012"], c(90, "MINOR"), "ENABLED", 4),
    mk("POL000005", "服务器设备温度偏高", "device_temp", "HOST", ["TASK000003"], ["HOST000001", "HOST000002", "HOST000003", "HOST000009"], c(75, "MAJOR"), "ENABLED", 5),
    mk("POL000006", "算力卡显存高占用", "accel_mem", "CARD", ["TASK000001"], ["HOST000001", "HOST000002", "HOST000003"], c(95, "INFO"), "DISABLED", 6),
  ];
}

function seedAlerts() {
  const rows = [
    ["AL000001", "【智能客服推理】算力卡过热", "MAJOR", "HOST000001", "2", "accel_temp", 92, "BIZ-001", "ops01", "UNCLAIMED", "FIRING", false, "MONITOR"],
    ["AL000002", "推理服务访问异常", "MINOR", "HOST000002", null, null, null, "BIZ-001", "ops02", "UNCLAIMED", "RECOVERED", false, "LOG"],
    ["AL000003", "CPU 使用率持续偏高", "MINOR", "HOST000009", null, "cpu_util", 93, "BIZ-003", "ops03", "CLAIMED", "FIRING", false, "MONITOR"],
    ["AL000004", "内存使用率持续偏高", "MINOR", "HOST000010", null, "mem_util", 91, "BIZ-004", "admin01", "HANDLING", "FIRING", false, "MONITOR"],
    ["AL000005", "算力卡显存使用率偏高", "INFO", "HOST000002", "1", "accel_mem", 96, "BIZ-001", "ops02", "UNCLAIMED", "FIRING", false, "MONITOR"],
    ["AL000006", "设备温度偏高", "MAJOR", "HOST000003", null, "device_temp", 78, "BIZ-001", null, "UNCLAIMED", "FIRING", false, "MONITOR"],
    ["AL000007", "风扇状态异常", "MINOR", "HOST000011", null, "fan_state", 1, "BIZ-004", "admin01", "CLAIMED", "RECOVERED", false, "MONITOR"],
    ["AL000008", "算力卡功耗偏高", "INFO", "HOST000003", "3", "accel_power", 410, "BIZ-001", null, "UNCLAIMED", "FIRING", false, "MONITOR"],
    ["AL000009", "磁盘状态异常", "MAJOR", "HOST000012", null, "disk_state", 1, "BIZ-004", null, "UNCLAIMED", "FIRING", false, "MONITOR"],
    ["AL000010", "登录失败次数超限", "MAJOR", "HOST000001", null, null, null, "BIZ-001", "ops01", "HANDLING", "FIRING", false, "LOG"],
    ["AL000011", "算力卡过热（维护窗口）", "MAJOR", "HOST000003", "1", "accel_temp", 88, "BIZ-001", null, "UNCLAIMED", "FIRING", true, "MONITOR"],
    ["AL000012", "电源状态异常", "CRITICAL", "HOST000009", null, "power_state", 1, "BIZ-003", "ops03", "CLOSED", "RECOVERED", false, "MONITOR"],
  ];
  return rows.map(([alert_id, title, level, ci_id, card_id, metric_code, last_value, biz_id, owner_user_id, handle_status, recover_status, shielded, source], i) => ({
    alert_id, source, rule_id: source === "LOG" ? "LA-00" + (i + 1) : "POL000001", object_key: ci_id + (card_id ? ":" + card_id : ""),
    card_id, group_key: ci_id, metric_code, dedup_key: ci_id + "|" + (metric_code || "log") + "|" + (card_id || ""),
    ci_id, biz_id, cluster_id: null, module_id: null, title, level, last_value, enrich_attrs: [],
    owner_user_id, claimant_id: handle_status === "UNCLAIMED" ? null : owner_user_id || "admin01",
    handle_mode: handle_status === "HANDLING" ? "RESPOND_ONLY" : null, parent_alert_id: null,
    recover_status, handle_status, shielded, initial_shielded: shielded, repeat_count: i % 3, recur_count: 0,
    occurred_at: T(String(10 + Math.floor(i / 3)).padStart(2, "0") + ":" + String((i * 7) % 60).padStart(2, "0") + ":00"),
    last_seen_at: T("13:" + String((i * 5) % 60).padStart(2, "0") + ":00"),
    recovered_at: recover_status === "RECOVERED" ? T("13:30:00") : null,
    closed_at: handle_status === "CLOSED" ? T("13:40:00") : null,
    close_reason: handle_status === "CLOSED" ? "TICKET_CLOSED" : null,
    row_version: 1, updated_at: T("13:" + String((i * 5) % 60).padStart(2, "0") + ":00"),
    ticket_no: handle_status === "CLOSED" || alert_id === "AL000004" || alert_id === "AL000010" ? "TK20261229010" + (i + 1) : null,
  }));
}

function seedShields() {
  return [
    { rule_id: "SH000001", on_expire: "RELEASE", status: "ACTIVE", name: "gpu-a03 计划维护屏蔽", shield_type: "TIME", targets: ["HOST000003"], match: null,
      time_range: { kind: "ONCE", start_at: T("12:00:00"), end_at: T("18:00:00") }, upstream: null, max_duration_min: null, downstream_match: null,
      reason: { kind: "MAINTAIN", note: "更换散热风扇" }, change_ref: null, row_version: 1, updated_at: T("11:30:00"), hit_count: 1 },
    { rule_id: "SH000002", on_expire: "RELEASE", status: "ACTIVE", name: "核心交换机故障下游屏蔽", shield_type: "DEPENDENCY", targets: ["NET000001"], match: null,
      time_range: null, upstream: { ci_id: "NET000001", metric_code: "net_device_down" }, max_duration_min: 120, downstream_match: { metric_code: "collect_interrupted" },
      reason: { kind: "OTHER", note: "上游网络故障期间抑制下游采集中断告警" }, change_ref: null, row_version: 1, updated_at: T("11:00:00"), hit_count: 0 },
    { rule_id: "SH000003", on_expire: "IGNORE", status: "ENDED", name: "gpu-d01 变更发布屏蔽", shield_type: "TIME", targets: ["HOST000010"], match: null,
      time_range: { kind: "ONCE", start_at: "2026-12-28T02:00:00.000+08:00", end_at: "2026-12-28T03:00:00.000+08:00" }, upstream: null, max_duration_min: null, downstream_match: null,
      reason: { kind: "CHANGE", note: "驱动版本升级" }, change_ref: null, row_version: 1, updated_at: "2026-12-28T03:00:00.000+08:00", hit_count: 2 },
  ];
}

function seedEnrich() {
  return [
    { rule_id: "EN000001", status: "ENABLED", name: "按主机地址匹配算力服务器", match: null,
      extract_rules: [{ source: "raw_content", method: "REGEX", pattern: "host=(\\d+\\.\\d+\\.\\d+\\.\\d+)", field: "src_addr" }],
      cmdb_model: "HOST", match_key: { alert_field: "src_addr", ci_field: "intranet_ip" },
      fill_fields: [{ attr: "biz_id", target: "biz_no" }, { attr: "biz_name", target: "biz_name" }, { attr: "owner_name", target: "owner_name" }, { attr: "room", target: "room" }, { attr: "svc_level", target: "svc_level" }],
      replace_rules: [], order_no: 1, overwrite: "KEEP", on_miss: "MARK_PASS", row_version: 1, updated_at: T("07:30:00"), hits_24h: 186, match_rate: 0.97 },
    { rule_id: "EN000002", status: "ENABLED", name: "过热告警标题规范化", match: { metric_code: "accel_temp" }, extract_rules: [],
      cmdb_model: null, match_key: null, fill_fields: [],
      replace_rules: [{ field: "title", from: "accel_temp_high", to: "算力卡过热", mode: "TEXT" }],
      order_no: 2, overwrite: "OVERWRITE", on_miss: "MARK_PASS", row_version: 1, updated_at: T("07:40:00"), hits_24h: 42, match_rate: 1 },
  ];
}

export function createP2Store() {
  return {
    metrics: seedMetrics(), plugins: seedPlugins(), tasks: seedTasks(), policies: seedPolicies(),
    alerts: seedAlerts(), shields: seedShields(), enrich: seedEnrich(), actions: new Map(), conclusions: new Map(),
    seq: { plugin: 5, task: 4, policy: 6, shield: 3, enrich: 2, ticket: 200, action: 0 },
  };
}

const READ = {
  metrics: ["R1", "R4", "R6"], plugins: ["R1", "R4"], tasks: ["R1", "R4"], policies: ["R1", "R4"],
  alerts: ["R1", "R4", "R5", "R6"], shields: ["R1", "R4"], enrich: ["R1", "R4", "R6"],
};
const hasRole = (user, roles) => user.roles.some((r) => roles.includes(r));
const isStr = (v) => typeof v === "string" && v.trim() !== "";
const nextId = (prefix, n) => prefix + String(n).padStart(6, "0");

export function createP2Handler(ctx) {
  const { store, hosts, biz, users, nowIso, paginate } = ctx;
  const sampler = createCollector({ hosts: hosts.map(h => h[0]), cards: ctx.cardsByHost });
  const samples = [];
  function sampleCards() {
    const now = Date.now();
    if (!samples.length || now - samples.at(-1).at >= 2000) {
      samples.push({ at: now, ...sampler.snapshot(now) });
      if (samples.length > 60) samples.shift();
    }
    return samples;
  }
  const hostOf = (ci_id) => hosts.find((h) => h[0] === ci_id);
  const hostName = (ci_id) => (hostOf(ci_id) || [])[1] || ci_id;
  const userName = (uid) => (users[uid] ? users[uid].name : uid);

  function metricRefs(code) {
    const refs = [];
    for (const p of store.plugins) for (const v of p.versions) if (v.metric_map.some((m) => m.metric_code === code)) refs.push({ type: "PLUGIN", id: p.plugin_id, name: p.plugin_name });
    for (const p of store.policies) if (p.metric_code === code) refs.push({ type: "POLICY", id: p.policy_id, name: p.policy_name });
    return refs;
  }
  const metricOut = (m) => { const { builtin, ...rest } = m; const refs = metricRefs(m.metric_code); return { ...rest, builtin, ref_count: refs.length, refs }; };
  const pluginOut = (p) => {
    const deployed = store.tasks.filter((t) => t.plugin_id === p.plugin_id).flatMap((t) => t.targets);
    return { ...p, deployed_hosts: [...new Set(deployed)] };
  };
  const taskOut = (t) => ({ ...t, plugin_disabled: store.plugins.some((p) => p.plugin_id === t.plugin_id && p.versions.some((v) => v.plugin_version === t.plugin_version && v.status === "DISABLED")) });

  function allowedActions(a, user) {
    const out = [];
    if (a.handle_status === "CLOSED") return out;
    const r1 = hasRole(user, ["R1"]), r4 = hasRole(user, ["R4"]);
    const claimant = a.claimant_id === user.user_id;
    if (a.handle_status === "UNCLAIMED" && (r1 || r4)) out.push("CLAIM");
    if ((a.handle_status === "UNCLAIMED" || a.handle_status === "CLAIMED") && hasRole(user, ["R1", "R5"])) out.push("ASSIGN");
    if (a.handle_status === "CLAIMED" && (claimant || r1)) out.push("START", "TO_TICKET");
    if (!a.ticket_no && !a.shielded && (r1 || r4) && (a.handle_status !== "UNCLAIMED" ? claimant || r1 : true)) out.push("CLOSE");
    return out;
  }
  const alertOut = (a, user) => ({ ...a, ci_name: hostName(a.ci_id), biz_name: (biz.find((b) => b.biz_id === a.biz_id) || {}).biz_name || null, owner_name: a.owner_user_id ? userName(a.owner_user_id) : null, claimant_name: a.claimant_id ? userName(a.claimant_id) : null, allowed_actions: allowedActions(a, user) });

  function record(alert_id, action, operator_id, detail) {
    const list = store.actions.get(alert_id) || [];
    list.push({ action_id: "ACT" + String(++store.seq.action).padStart(6, "0"), alert_id, action, operator_id, detail: detail || {}, occurred_at: nowIso(), created_at: nowIso() });
    store.actions.set(alert_id, list);
  }

  function checkPage(q) {
    return paginate;
  }

  return async function handle(req, p, q, user, readBody, send) {
    if (!/^\/api\/v1\/(mon\/|alerts(\/|$)|alert-shields(\/|$)|alert-enrich-rules(\/|$))/.test(p)) return false;
    const method = req.method;
    const fail = (code, errors, message) => { send(code, null, errors, {}, message); return true; };
    const invalid = (field, msg) => fail("VALIDATION_FAILED", [{ code: "VALIDATION_FAILED", field, msg }]);
    const body = method === "GET" ? {} : await readBody(req);
    if (body === null) return fail("BAD_REQUEST");

    // ---- 监控指标 ----
    if (p === "/api/v1/mon/metrics" || p.startsWith("/api/v1/mon/metrics/") || p === "/api/v1/mon/object-models" || p === "/api/v1/mon/series" || p === "/api/v1/mon/cards/latest") {
      if (method === "GET" && !hasRole(user, READ.metrics)) return fail("FORBIDDEN");
      if (method !== "GET" && !hasRole(user, ["R1"])) return fail("FORBIDDEN");
      if (method === "GET" && p === "/api/v1/mon/object-models") {
        send("OK", [{ obj_model: "HOST", name: "算力服务器" }, { obj_model: "CARD", name: "算力卡" }]);
        return true;
      }
      if (method === "GET" && (p.endsWith("/cards/latest") || (p.endsWith("/series") && (q.has("slot_no") || q.has("card_id") || q.get("metric_code")?.startsWith("accel_"))))) {
        const metric_code = q.get("metric_code");
        if (!store.metrics.some(m => m.metric_code === metric_code && m.obj_model === "CARD")) return invalid("metric_code", "算力卡指标不存在");
        const field = metric_code.replace("accel_", "sim_card_");
        const ids = q.has("ci_ids") ? q.get("ci_ids").split(",") : null;
        const slot = q.has("slot_no") ? Number(q.get("slot_no")) : null;
        if (slot !== null && (!Number.isInteger(slot) || slot < 1 || slot > 8)) return invalid("slot_no","卡槽编号无效");
        const history = sampleCards();
        const rows = snap => snap.hosts.filter(h => (!ids || ids.includes(h.ci_id)) && (!q.has("ci_id") || q.get("ci_id") === h.ci_id)).flatMap(h =>
          h.cards.filter(c => (slot === null || c.slot_no === slot) && (!q.has("card_id") || c.card_id === q.get("card_id")) && Number.isFinite(c[field]))
            .map(c => ({ci_id:h.ci_id, card_id:c.card_id, slot_no:c.slot_no, collected_at:snap.collected_at, value:c[field]})));
        const items = rows(history.at(-1));
        if (p.endsWith("/latest")) send("OK", {metric_code, items}, null, {}, "ok");
        else send("OK", {metric_code, ci_id:q.get("ci_id"), ...(slot !== null || q.has("card_id") ? {slot_no:items[0]?.slot_no ?? slot, card_id:items[0]?.card_id ?? q.get("card_id")} : {}),
          points:history.flatMap(s => rows(s).map(r => ({ts:r.collected_at,value:r.value})))});
        return true;
      }
      if (method === "GET" && p === "/api/v1/mon/series") {
        const code = q.get("metric_code"), ci = q.get("ci_id");
        if (!code || !store.metrics.some((m) => m.metric_code === code)) return invalid("metric_code", "指标编码不存在");
        const base = code.includes("temp") ? 60 : 45;
        const points = Array.from({ length: 30 }, (_, i) => ({ ts: new Date(Date.now() - (29 - i) * 120000 + 8 * 3600000).toISOString().replace("Z", "+08:00"), value: Math.round((base + Math.sin(i / 3) * 6 + (i % 5)) * 10) / 10 }));
        send("OK", { metric_code: code, ci_id: ci, points });
        return true;
      }
      if (method === "GET" && p === "/api/v1/mon/metrics") {
        let list = store.metrics;
        const k = (q.get("keyword") || "").trim().toLowerCase();
        if (k) list = list.filter((m) => m.metric_name.toLowerCase().includes(k) || m.metric_code.toLowerCase().includes(k));
        if (q.get("category")) list = list.filter((m) => m.category === q.get("category"));
        if (q.get("obj_model")) list = list.filter((m) => m.obj_model === q.get("obj_model"));
        const r = paginate(list, q, new Set(["metric_code", "metric_name", "updated_at"]), "metric_code");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        send("OK", { ...r, items: r.items.map(metricOut) });
        return true;
      }
      if (method === "POST" && p === "/api/v1/mon/metrics") {
        const errors = [];
        for (const f of ["metric_name", "metric_code", "category", "obj_model", "value_type"]) if (!isStr(body[f])) errors.push({ code: "VALIDATION_FAILED", field: f, msg: "必填" });
        if (isStr(body.metric_code) && !/^[a-z][a-z0-9_]{1,63}$/.test(body.metric_code)) errors.push({ code: "VALIDATION_FAILED", field: "metric_code", msg: "指标编码须以小写字母开头，只能包含小写字母、数字和下划线" });
        if (body.category && !["HOST", "HARDWARE", "CARD"].includes(body.category)) errors.push({ code: "VALIDATION_FAILED", field: "category", msg: "指标分类不在允许范围内" });
        if (body.obj_model && !["HOST", "CARD"].includes(body.obj_model)) errors.push({ code: "VALIDATION_FAILED", field: "obj_model", msg: "对象模型不在允许范围内" });
        if (body.value_type && !["NUMBER", "STATE"].includes(body.value_type)) errors.push({ code: "VALIDATION_FAILED", field: "value_type", msg: "数据类型不在允许范围内" });
        if (body.value_type === "NUMBER" && !isStr(body.unit)) errors.push({ code: "VALIDATION_FAILED", field: "unit", msg: "数值型指标须填写单位" });
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.metrics.some((m) => m.metric_code === body.metric_code) || store.deletedMetrics?.has(body.metric_code)) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "metric_code", msg: "指标编码已存在或已被使用过" }]);
        
        const m = { metric_code: body.metric_code, obj_model: body.obj_model, metric_name: body.metric_name.trim(), category: body.category, value_type: body.value_type, unit: body.unit ?? null, value_range: body.value_range ?? null, dimensions: body.dimensions ?? (body.obj_model === "CARD" ? ["主机", "卡槽位"] : ["主机"]), default_threshold: body.default_threshold ?? null, description: body.description ?? null, builtin: false, row_version: 1, updated_at: nowIso() };
        store.metrics.push(m);
        send("OK", metricOut(m));
        return true;
      }
      const mm = /^\/api\/v1\/mon\/metrics\/([^/]+)$/.exec(p);
      if (mm) {
        const code = decodeURIComponent(mm[1]);
        const m = store.metrics.find((x) => x.metric_code === code);
        if (!m) return fail("NOT_FOUND");
        if (method === "GET") { send("OK", metricOut(m)); return true; }
        if (method === "PUT") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== m.row_version) return fail("VERSION_CONFLICT");
          const refs = metricRefs(code);
          for (const f of ["obj_model", "value_type", "unit"]) {
            if (refs.length && body[f] !== undefined && body[f] !== m[f]) return fail("IN_USE", refs.map((r) => ({ code: "IN_USE", field: f, msg: "指标已被" + r.name + "引用，不能修改对象模型、数据类型和单位" })));
          }
          if (body.metric_name !== undefined && !isStr(body.metric_name)) return invalid("metric_name", "指标名称不能为空");
          for (const f of ["metric_name", "category", "obj_model", "value_type", "unit", "value_range", "dimensions", "default_threshold", "description"]) if (body[f] !== undefined) m[f] = body[f];
          m.row_version++; m.updated_at = nowIso();
          send("OK", metricOut(m));
          return true;
        }
        if (method === "DELETE") {
          const refs = metricRefs(code);
          if (refs.length) return fail("IN_USE", refs.map((r) => ({ code: "IN_USE", field: "metric_code", msg: "指标已被" + r.name + "引用，不能删除" })));
          const rv = Number(q.get("row_version"));
          if (q.has("row_version") && rv !== m.row_version) return fail("VERSION_CONFLICT");
          store.metrics = store.metrics.filter((x) => x !== m);
          (store.deletedMetrics ||= new Set()).add(code);
          send("OK", { deleted: true });
          return true;
        }
      }
      return fail("NOT_FOUND");
    }

    // ---- 采集插件 ----
    if (p === "/api/v1/mon/plugins" || p.startsWith("/api/v1/mon/plugins/")) {
      if (method === "GET" && !hasRole(user, READ.plugins)) return fail("FORBIDDEN");
      if (method !== "GET" && !hasRole(user, ["R1"])) return fail("FORBIDDEN");
      if (method === "GET" && p === "/api/v1/mon/plugins") {
        let list = store.plugins;
        const k = (q.get("keyword") || "").trim().toLowerCase();
        if (k) list = list.filter((x) => x.plugin_name.toLowerCase().includes(k));
        if (q.get("device_model")) list = list.filter((x) => x.device_models.includes(q.get("device_model")));
        const r = paginate(list, q, new Set(["plugin_id", "plugin_name", "updated_at"]), "plugin_id");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        send("OK", { ...r, items: r.items.map(pluginOut) });
        return true;
      }
      const validatePlugin = (b, needVersion) => {
        const errors = [];
        if (!isStr(b.plugin_name)) errors.push({ code: "VALIDATION_FAILED", field: "plugin_name", msg: "必填" });
        if (!["AGENT", "EXPORTER", "SNMP", "BMC", "SCRIPT"].includes(b.plugin_type)) errors.push({ code: "VALIDATION_FAILED", field: "plugin_type", msg: "插件类型不在允许范围内" });
        if (!Array.isArray(b.device_models) || b.device_models.length === 0) errors.push({ code: "VALIDATION_FAILED", field: "device_models", msg: "至少选择一个适用型号" });
        else if (b.device_models.some((d) => !["N1", "N2", "G1", "G2"].includes(d))) errors.push({ code: "VALIDATION_FAILED", field: "device_models", msg: "适用型号不在型号字典中" });
        if (!Array.isArray(b.metric_map) || b.metric_map.length === 0) errors.push({ code: "VALIDATION_FAILED", field: "metric_map", msg: "至少配置一项指标映射" });
        else b.metric_map.forEach((x, i) => {
          if (!x || !isStr(x.raw_metric)) errors.push({ code: "VALIDATION_FAILED", field: "metric_map." + i + ".raw_metric", msg: "原始指标名必填" });
          if (!x || !store.metrics.some((m) => m.metric_code === x.metric_code)) errors.push({ code: "VALIDATION_FAILED", field: "metric_map." + i + ".metric_code", msg: "统一指标不存在" });
        });
        if (needVersion && !isStr(String(b.plugin_version ?? ""))) errors.push({ code: "VALIDATION_FAILED", field: "plugin_version", msg: "必填" });
        return errors;
      };
      if (method === "POST" && p === "/api/v1/mon/plugins") {
        const errors = validatePlugin(body, true);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.plugins.some((x) => x.plugin_name === body.plugin_name.trim())) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "plugin_name", msg: "插件名称已存在" }]);
        const plugin = { plugin_id: nextId("PLG", ++store.seq.plugin), plugin_name: body.plugin_name.trim(), plugin_type: body.plugin_type, device_models: body.device_models, remark: body.remark ?? null, row_version: 1, updated_at: nowIso(),
          versions: [{ plugin_version: String(body.plugin_version), status: "UNDEPLOYED", metric_map: body.metric_map.map((x) => ({ raw_metric: x.raw_metric, metric_code: x.metric_code })), row_version: 1 }] };
        store.plugins.push(plugin);
        send("OK", pluginOut(plugin));
        return true;
      }
      const pm = /^\/api\/v1\/mon\/plugins\/([^/]+)(?:\/versions(?:\/([^/]+)(?:\/(deploy|disable|try-collect))?)?)?$/.exec(p);
      if (pm) {
        const plugin = store.plugins.find((x) => x.plugin_id === decodeURIComponent(pm[1]));
        if (!plugin) return fail("NOT_FOUND");
        if (!pm[2] && !p.includes("/versions")) {
          if (method === "GET") { send("OK", pluginOut(plugin)); return true; }
          if (method === "DELETE") {
            const used = store.tasks.filter((t) => t.plugin_id === plugin.plugin_id);
            if (used.length) return fail("IN_USE", used.map((t) => ({ code: "IN_USE", field: "plugin_id", msg: "插件正被采集任务" + t.task_name + "使用，不能删除" })));
            store.plugins = store.plugins.filter((x) => x !== plugin);
            send("OK", { deleted: true });
            return true;
          }
        }
        if (p.endsWith("/versions") && method === "POST") {
          const errors = validatePlugin({ ...plugin, ...body, plugin_name: plugin.plugin_name }, true);
          if (errors.length) return fail("VALIDATION_FAILED", errors);
          if (plugin.versions.some((v) => v.plugin_version === String(body.plugin_version))) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "plugin_version", msg: "版本号已存在" }]);
          plugin.versions.push({ plugin_version: String(body.plugin_version), status: "UNDEPLOYED", metric_map: body.metric_map, row_version: 1 });
          plugin.row_version++; plugin.updated_at = nowIso();
          send("OK", pluginOut(plugin));
          return true;
        }
        const ver = plugin.versions.find((v) => v.plugin_version === decodeURIComponent(pm[2] || ""));
        if (!ver) return fail("NOT_FOUND");
        if (!pm[3] && method === "PUT") {
          if (ver.status !== "UNDEPLOYED" && ver.status !== "DEPLOY_ERROR") return fail("STATE_CONFLICT", null, "已部署版本内容冻结，请新建版本");
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== ver.row_version) return fail("VERSION_CONFLICT");
          if (Array.isArray(body.metric_map)) ver.metric_map = body.metric_map;
          ver.row_version++; plugin.updated_at = nowIso();
          send("OK", pluginOut(plugin));
          return true;
        }
        if (pm[3] === "deploy" && method === "POST") {
          if (!["UNDEPLOYED", "DEPLOY_ERROR"].includes(ver.status)) return fail("STATE_CONFLICT", null, "当前状态不允许部署");
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== ver.row_version) return fail("VERSION_CONFLICT");
          ver.status = "DEPLOYED"; ver.row_version++; plugin.row_version++; plugin.updated_at = nowIso();
          send("OK", { id: plugin.plugin_id, status: ver.status, row_version: ver.row_version });
          return true;
        }
        if (pm[3] === "disable" && method === "POST") {
          if (ver.status !== "DEPLOYED") return fail("STATE_CONFLICT", null, "只有已部署版本可以停用");
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== ver.row_version) return fail("VERSION_CONFLICT");
          ver.status = "DISABLED"; ver.row_version++; plugin.row_version++; plugin.updated_at = nowIso();
          send("OK", { id: plugin.plugin_id, status: ver.status, row_version: ver.row_version });
          return true;
        }
        if (pm[3] === "try-collect" && method === "POST") {
          const h = hostOf(body.ci_id);
          if (!h) return invalid("ci_id", "主机不存在");
          if (!plugin.device_models.includes(h[2])) return invalid("ci_id", "主机型号与插件适用型号不符");
          send("OK", { points: ver.metric_map.map((x, i) => ({ raw_metric: x.raw_metric, metric_code: x.metric_code, value: [61.5, 48, 52, 230][i % 4], ts: nowIso() })) });
          return true;
        }
      }
      return fail("NOT_FOUND");
    }

    // ---- 采集任务 ----
    if (p === "/api/v1/mon/tasks" || p.startsWith("/api/v1/mon/tasks/") || p === "/api/v1/mon/task-stats" || p.startsWith("/api/v1/mon/hosts/")) {
      if (method === "GET" && !hasRole(user, READ.tasks)) return fail("FORBIDDEN");
      if (method !== "GET" && !hasRole(user, ["R1"])) return fail("FORBIDDEN");
      if (method === "GET" && p === "/api/v1/mon/task-stats") {
        const covered = new Set(store.tasks.filter((t) => ["SUCCESS", "PARTIAL"].includes(t.deploy_status)).flatMap((t) => t.target_states.filter((s) => s.dispatch_status === "SUCCESS").map((s) => s.ci_id)));
        const totalHosts = hosts.length;
        send("OK", { task_count: store.tasks.length, covered: covered.size, coverage: totalHosts ? Math.round((covered.size / totalHosts) * 1000) / 1000 : null, failed: store.tasks.filter((t) => ["FAILED", "PARTIAL"].includes(t.deploy_status)).length });
        return true;
      }
      const hm = /^\/api\/v1\/mon\/hosts\/([^/]+)$/.exec(p);
      if (method === "GET" && hm) {
        const h = hostOf(decodeURIComponent(hm[1]));
        if (!h) return fail("NOT_FOUND");
        const tasks = store.tasks.filter((t) => t.targets.includes(h[0]));
        send("OK", { host: { ci_id: h[0], ci_name: h[1], device_model: h[2], run_status: h[4] }, latest: [], targets: tasks.map((t) => ({ task_id: t.task_id, task_name: t.task_name, plugin_id: t.plugin_id, plugin_version: t.plugin_version, ...(t.target_states.find((s) => s.ci_id === h[0]) || {}) })) });
        return true;
      }
      if (method === "GET" && p === "/api/v1/mon/tasks") {
        let list = store.tasks;
        const k = (q.get("keyword") || "").trim().toLowerCase();
        if (k) list = list.filter((x) => x.task_name.toLowerCase().includes(k));
        if (q.get("deploy_status")) list = list.filter((x) => x.deploy_status === q.get("deploy_status"));
        const r = paginate(list, q, new Set(["task_id", "task_name", "updated_at"]), "task_id");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        send("OK", { ...r, items: r.items.map(taskOut) });
        return true;
      }
      const validateTask = (b) => {
        const errors = [];
        if (!isStr(b.task_name)) errors.push({ code: "VALIDATION_FAILED", field: "task_name", msg: "必填" });
        const plugin = store.plugins.find((x) => x.plugin_id === b.plugin_id);
        const ver = plugin && plugin.versions.find((v) => v.plugin_version === String(b.plugin_version));
        if (!plugin) errors.push({ code: "VALIDATION_FAILED", field: "plugin_id", msg: "采集插件不存在" });
        else if (!ver) errors.push({ code: "VALIDATION_FAILED", field: "plugin_version", msg: "插件版本不存在" });
        else if (ver.status !== "DEPLOYED") errors.push({ code: "VALIDATION_FAILED", field: "plugin_version", msg: "只能选用已部署的插件版本" });
        if (!["HOST", "CARD"].includes(b.obj_model)) errors.push({ code: "VALIDATION_FAILED", field: "obj_model", msg: "对象模型不在允许范围内" });
        if (!Array.isArray(b.targets) || b.targets.length === 0) errors.push({ code: "VALIDATION_FAILED", field: "targets", msg: "至少选择一台采集目标" });
        else b.targets.forEach((ci) => {
          const h = hostOf(ci);
          if (!h) errors.push({ code: "VALIDATION_FAILED", field: "targets", msg: "采集目标 " + ci + " 不存在" });
          else if (plugin && !plugin.device_models.includes(h[2])) errors.push({ code: "VALIDATION_FAILED", field: "targets", msg: h[1] + "（" + h[2] + "）与插件适用型号 " + plugin.device_models.join("、") + " 不符，不能选用" });
        });
        if (!Number.isInteger(b.interval_sec) || b.interval_sec < 2 || b.interval_sec > 3600) errors.push({ code: "VALIDATION_FAILED", field: "interval_sec", msg: "采集周期须为 2–3600 秒的整数" });
        return errors;
      };
      if (method === "POST" && p === "/api/v1/mon/tasks") {
        const errors = validateTask(body);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.tasks.some((x) => x.task_name === body.task_name.trim())) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "task_name", msg: "任务名称已存在" }]);
        const t = { task_id: nextId("TASK", ++store.seq.task), plugin_id: body.plugin_id, plugin_version: String(body.plugin_version), deploy_status: "NOT_DISPATCHED", dispatched_at: null,
          task_name: body.task_name.trim(), obj_model: body.obj_model, targets: [...new Set(body.targets)], interval_sec: body.interval_sec, params: body.params ?? {}, row_version: 1, updated_at: nowIso(), target_states: [] };
        t.target_states = t.targets.map((ci_id) => ({ ci_id, dispatch_status: "PENDING", collect_state: null, dispatch_batch: 0, fail_reason: null }));
        store.tasks.push(t);
        send("OK", taskOut(t));
        return true;
      }
      const tm = /^\/api\/v1\/mon\/tasks\/([^/]+)(?:\/(dispatch|retry|stop))?$/.exec(p);
      if (tm) {
        const t = store.tasks.find((x) => x.task_id === decodeURIComponent(tm[1]));
        if (!t) return fail("NOT_FOUND");
        if (!tm[2]) {
          if (method === "GET") { send("OK", taskOut(t)); return true; }
          if (method === "PUT") {
            if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
            if (body.row_version !== t.row_version) return fail("VERSION_CONFLICT");
            if (!["NOT_DISPATCHED", "STOPPED"].includes(t.deploy_status)) return fail("STATE_CONFLICT", null, "只有待下发或已停止的任务可以修改");
            const errors = validateTask(body);
            if (errors.length) return fail("VALIDATION_FAILED", errors);
            Object.assign(t, { task_name: body.task_name.trim(), plugin_id: body.plugin_id, plugin_version: String(body.plugin_version), obj_model: body.obj_model, targets: [...new Set(body.targets)], interval_sec: body.interval_sec, params: body.params ?? t.params });
            t.target_states = t.targets.map((ci_id) => t.target_states.find((s) => s.ci_id === ci_id) || { ci_id, dispatch_status: "PENDING", collect_state: null, dispatch_batch: 0, fail_reason: null });
            t.row_version++; t.updated_at = nowIso();
            send("OK", taskOut(t));
            return true;
          }
          if (method === "DELETE") {
            const used = store.policies.filter((x) => x.task_ids.includes(t.task_id));
            if (used.length) return fail("IN_USE", used.map((x) => ({ code: "IN_USE", field: "task_id", msg: "任务已被监控策略" + x.policy_name + "引用，不能删除" })));
            store.tasks = store.tasks.filter((x) => x !== t);
            send("OK", { deleted: true });
            return true;
          }
        }
        const settle = (s) => {
          const h = hostOf(s.ci_id);
          if (h && h[4] === "OFFLINE") { s.dispatch_status = "FAILED"; s.collect_state = null; s.fail_reason = "主机离线，下发失败"; }
          else { s.dispatch_status = "SUCCESS"; s.collect_state = "NORMAL"; s.fail_reason = null; }
        };
        const summarize = () => {
          const st = t.target_states.map((s) => s.dispatch_status);
          t.deploy_status = st.every((x) => x === "SUCCESS") ? "SUCCESS" : st.every((x) => x === "FAILED") ? "FAILED" : "PARTIAL";
        };
        if (tm[2] && method === "POST") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== t.row_version) return fail("VERSION_CONFLICT");
          if (tm[2] === "dispatch") {
            if (!["NOT_DISPATCHED", "STOPPED"].includes(t.deploy_status)) return fail("STATE_CONFLICT", null, "只有待下发或已停止的任务可以下发");
            const plugin = store.plugins.find((x) => x.plugin_id === t.plugin_id);
            const bad = t.targets.map(hostOf).filter((h) => h && plugin && !plugin.device_models.includes(h[2]));
            if (bad.length) return fail("VALIDATION_FAILED", bad.map((h) => ({ code: "VALIDATION_FAILED", field: "targets", msg: h[1] + "（" + h[2] + "）与插件适用型号不符" })));
            for (const s of t.target_states) { s.dispatch_batch++; settle(s); }
            summarize(); t.dispatched_at = nowIso();
          } else if (tm[2] === "retry") {
            if (!["PARTIAL", "FAILED"].includes(t.deploy_status)) return fail("STATE_CONFLICT", null, "只有部分成功或失败的任务可以重试");
            const ids = Array.isArray(body.ci_ids) && body.ci_ids.length ? body.ci_ids : t.target_states.filter((s) => s.dispatch_status === "FAILED").map((s) => s.ci_id);
            for (const s of t.target_states) if (ids.includes(s.ci_id) && s.dispatch_status === "FAILED") { s.dispatch_batch++; settle(s); }
            summarize();
          } else if (tm[2] === "stop") {
            if (!["SUCCESS", "PARTIAL", "FAILED"].includes(t.deploy_status)) return fail("STATE_CONFLICT", null, "当前状态不允许停止");
            t.deploy_status = "STOPPED";
            for (const s of t.target_states) s.collect_state = "STOPPED";
          }
          t.row_version++; t.updated_at = nowIso();
          send("OK", { id: t.task_id, status: t.deploy_status, row_version: t.row_version, target_states: t.target_states });
          return true;
        }
      }
      return fail("NOT_FOUND");
    }

    // ---- 监控策略 ----
    if (p === "/api/v1/mon/policies" || p.startsWith("/api/v1/mon/policies/")) {
      if (method === "GET" && !hasRole(user, READ.policies)) return fail("FORBIDDEN");
      if (method !== "GET" && !hasRole(user, ["R1"])) return fail("FORBIDDEN");
      if (method === "GET" && p === "/api/v1/mon/policies") {
        let list = store.policies;
        const k = (q.get("keyword") || "").trim().toLowerCase();
        if (k) list = list.filter((x) => x.policy_name.toLowerCase().includes(k));
        if (q.get("status")) list = list.filter((x) => x.status === q.get("status"));
        const r = paginate(list, q, new Set(["policy_id", "policy_name", "updated_at"]), "policy_id");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        send("OK", r);
        return true;
      }
      const validatePolicy = (b) => {
        const errors = [];
        if (!isStr(b.policy_name)) errors.push({ code: "VALIDATION_FAILED", field: "policy_name", msg: "必填" });
        if (!["THRESHOLD", "STATE", "NODATA"].includes(b.policy_type)) errors.push({ code: "VALIDATION_FAILED", field: "policy_type", msg: "策略类型不在允许范围内" });
        if (!Array.isArray(b.task_ids) || b.task_ids.length === 0) errors.push({ code: "VALIDATION_FAILED", field: "task_ids", msg: "至少选择一个数据来源任务" });
        else b.task_ids.forEach((id) => { if (!store.tasks.some((t) => t.task_id === id)) errors.push({ code: "VALIDATION_FAILED", field: "task_ids", msg: "采集任务 " + id + " 不存在" }); });
        if (!["HOST", "CARD"].includes(b.obj_model)) errors.push({ code: "VALIDATION_FAILED", field: "obj_model", msg: "对象模型不在允许范围内" });
        if (!Array.isArray(b.targets) || b.targets.length === 0) errors.push({ code: "VALIDATION_FAILED", field: "targets", msg: "至少选择一个监控目标" });
        if (!isStr(b.space_id)) errors.push({ code: "VALIDATION_FAILED", field: "space_id", msg: "必填" });
        if (b.policy_type !== "NODATA") {
          const m = store.metrics.find((x) => x.metric_code === b.metric_code);
          if (!m) errors.push({ code: "VALIDATION_FAILED", field: "metric_code", msg: "阈值与状态策略须选择已登记的监控指标" });
          else if (m.obj_model !== b.obj_model) errors.push({ code: "VALIDATION_FAILED", field: "metric_code", msg: "指标对象模型与策略对象模型不一致" });
          const cs = b.conditions;
          if (!Array.isArray(cs) || cs.length < 1 || cs.length > 4) errors.push({ code: "VALIDATION_FAILED", field: "conditions", msg: "检测规则须为 1–4 条" });
          else {
            const levels = new Set();
            cs.forEach((c, i) => {
              if (!c || ![">", "≥", ">=", "<", "≤", "<=", "=", "≠", "!="].includes(c.operator)) errors.push({ code: "VALIDATION_FAILED", field: "conditions." + i + ".operator", msg: "比较方式不在允许范围内" });
              if (!c || typeof c.threshold !== "number" || !Number.isFinite(c.threshold)) errors.push({ code: "VALIDATION_FAILED", field: "conditions." + i + ".threshold", msg: "阈值须为有限数值" });
              if (!c || !Number.isInteger(c.consecutive) || c.consecutive < 1) errors.push({ code: "VALIDATION_FAILED", field: "conditions." + i + ".consecutive", msg: "连续次数须为不小于 1 的整数" });
              if (!c || !["CRITICAL", "MAJOR", "MINOR", "INFO"].includes(c.level)) errors.push({ code: "VALIDATION_FAILED", field: "conditions." + i + ".level", msg: "告警级别不在允许范围内" });
              else if (levels.has(c.level)) errors.push({ code: "VALIDATION_FAILED", field: "conditions." + i + ".level", msg: "每个告警级别至多一条规则" });
              else levels.add(c.level);
            });
          }
        }
        if (b.status !== undefined && !["ENABLED", "DISABLED"].includes(b.status)) errors.push({ code: "VALIDATION_FAILED", field: "status", msg: "状态不在允许范围内" });
        return errors;
      };
      if (method === "POST" && p === "/api/v1/mon/policies/estimate") {
        if (!body.config || typeof body.config !== "object") return invalid("config", "必填");
        if (!hostOf(body.ci_id)) return invalid("ci_id", "主机不存在");
        send("OK", { series: Array.from({ length: 30 }, (_, i) => ({ ts: i, value: 60 + (i % 7) * 5 })), estimated: 2 });
        return true;
      }
      if (method === "POST" && p === "/api/v1/mon/policies") {
        const errors = validatePolicy(body);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.policies.some((x) => x.policy_name === body.policy_name.trim())) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "policy_name", msg: "策略名称已存在" }]);
        const pol = { policy_id: nextId("POL", ++store.seq.policy), space_id: body.space_id, policy_version: 1, metric_code: body.metric_code ?? null, policy_name: body.policy_name.trim(), policy_type: body.policy_type,
          task_ids: body.task_ids, obj_model: body.obj_model, targets: body.targets, recover_cond: body.recover_cond ?? { consecutive: 3 }, active_time: body.active_time ?? { kind: "ALL_DAY" },
          notify: body.notify ?? { target: "CMDB_OWNER" }, status: body.status ?? "ENABLED", row_version: 1, updated_at: nowIso(), conditions: body.conditions ?? [], sources: body.task_ids };
        store.policies.push(pol);
        send("OK", pol);
        return true;
      }
      const pom = /^\/api\/v1\/mon\/policies\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
      if (pom) {
        const pol = store.policies.find((x) => x.policy_id === decodeURIComponent(pom[1]));
        if (!pol) return fail("NOT_FOUND");
        if (!pom[2]) {
          if (method === "GET") { send("OK", pol); return true; }
          if (method === "PUT") {
            if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
            if (body.row_version !== pol.row_version) return fail("VERSION_CONFLICT");
            const errors = validatePolicy({ ...pol, ...body });
            if (errors.length) return fail("VALIDATION_FAILED", errors);
            for (const f of ["policy_name", "policy_type", "task_ids", "obj_model", "targets", "space_id", "conditions", "recover_cond", "active_time", "notify", "metric_code"]) if (body[f] !== undefined) pol[f] = f === "policy_name" ? body[f].trim() : body[f];
            pol.sources = pol.task_ids;
            pol.policy_version++; pol.row_version++; pol.updated_at = nowIso();
            send("OK", pol);
            return true;
          }
          if (method === "DELETE") {
            store.policies = store.policies.filter((x) => x !== pol);
            send("OK", { deleted: true });
            return true;
          }
        }
        if (pom[2] && method === "POST") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== pol.row_version) return fail("VERSION_CONFLICT");
          const want = pom[2] === "enable" ? "ENABLED" : "DISABLED";
          if (pol.status === want) return fail("STATE_CONFLICT", null, want === "ENABLED" ? "策略已启用" : "策略已停用");
          pol.status = want; pol.row_version++; pol.updated_at = nowIso();
          send("OK", { id: pol.policy_id, status: pol.status, row_version: pol.row_version });
          return true;
        }
      }
      return fail("NOT_FOUND");
    }

    // ---- 告警 ----
    if (p === "/api/v1/alerts" || p.startsWith("/api/v1/alerts/")) {
      if (!hasRole(user, READ.alerts)) return fail("FORBIDDEN");
      const active = (a) => !a.shielded && a.handle_status !== "CLOSED" && a.recover_status === "FIRING";
      if (method === "GET" && p === "/api/v1/alerts/stats") {
        const act = store.alerts.filter(active);
        const mine = store.alerts.filter((a) => a.handle_status !== "CLOSED" && !a.shielded && (a.claimant_id === user.user_id || (a.handle_status === "UNCLAIMED" && a.owner_user_id === user.user_id)));
        const by = (key) => Object.entries(act.reduce((acc, a) => { const k = a[key] ?? "未匹配"; acc[k] = (acc[k] || 0) + 1; return acc; }, {})).map(([k, v]) => ({ key: k, count: v }));
        send("OK", {
          global: { active: act.length, critical: act.filter((a) => a.level === "CRITICAL").length, major: act.filter((a) => a.level === "MAJOR").length, unclaimed: act.filter((a) => a.handle_status === "UNCLAIMED").length, recovered_today: store.alerts.filter((a) => a.recover_status === "RECOVERED").length, noise_reduction: 0.75 },
          mine: { pending: mine.length },
          trend: Array.from({ length: 12 }, (_, i) => ({ ts: T(String(2 + i).padStart(2, "0") + ":00:00"), count: [3, 2, 4, 3, 5, 6, 4, 7, 5, 6, 8, act.length][i] })),
          by_level: by("level"), by_biz: by("biz_id"), stat_cutoff: nowIso(),
        });
        return true;
      }
      if (method === "GET" && p === "/api/v1/alerts/unmatched") {
        const list = store.alerts.filter((a) => !a.ci_id);
        send("OK", { items: list, total: list.length, page: 1, page_size: 20 });
        return true;
      }
      if (method === "GET" && p === "/api/v1/alerts/stream") {
        send("OK", { items: [] });
        return true;
      }
      if (method === "GET" && p === "/api/v1/alerts") {
        const scope = q.get("scope");
        if (!["MINE", "GROUP", "ALL"].includes(scope)) return invalid("scope", "scope 须为 MINE、GROUP 或 ALL");
        const view = q.get("view") || "OPEN";
        if (!["ACTIVE", "TO_CLOSE", "OPEN", "UNASSIGNED", "SHIELDED", "HISTORY", "ALL"].includes(view)) return invalid("view", "view 不在允许范围内");
        let list = store.alerts;
        if (scope === "MINE") list = list.filter((a) => a.claimant_id === user.user_id || a.owner_user_id === user.user_id);
        if (view === "ACTIVE") list = list.filter(active);
        else if (view === "OPEN") list = list.filter((a) => a.handle_status !== "CLOSED" && !a.shielded);
        else if (view === "TO_CLOSE") list = list.filter((a) => a.handle_status !== "CLOSED" && !a.shielded && a.recover_status === "RECOVERED");
        else if (view === "UNASSIGNED") list = list.filter((a) => a.handle_status === "UNCLAIMED" && !a.shielded);
        else if (view === "SHIELDED") list = list.filter((a) => a.shielded && a.handle_status !== "CLOSED");
        else if (view === "HISTORY") list = list.filter((a) => a.handle_status === "CLOSED");
        const k = (q.get("keyword") || "").trim().toLowerCase();
        if (k) list = list.filter((a) => a.title.toLowerCase().includes(k) || a.alert_id.toLowerCase().includes(k) || hostName(a.ci_id).toLowerCase().includes(k));
        for (const f of ["level", "biz_id", "ci_id"]) if (q.get(f)) list = list.filter((a) => a[f] === q.get(f));
        if (q.get("status")) list = list.filter((a) => a.handle_status === q.get("status"));
        const r = paginate(list, q, new Set(["alert_id", "occurred_at", "updated_at", "level"]), "alert_id");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        send("OK", { ...r, items: r.items.map((a) => alertOut(a, user)) });
        return true;
      }
      const am = /^\/api\/v1\/alerts\/([^/]+)(?:\/(claim|assign|start|to-ticket|close|analysis|related-logs|actions|conclusions))?$/.exec(p);
      if (am) {
        const a = store.alerts.find((x) => x.alert_id === decodeURIComponent(am[1]));
        if (!a) return fail("NOT_FOUND");
        const sub = am[2];
        if (!sub && method === "GET") { send("OK", alertOut(a, user)); return true; }
        if (sub === "analysis" && method === "GET") {
          const relate = (q.get("relate_by") || "").split(",").filter(Boolean);
          if (!relate.length || relate.some((x) => !["HOST", "BIZ", "METRIC"].includes(x))) return invalid("relate_by", "relate_by 至少选择一项，取值为 HOST、BIZ、METRIC");
          const win = q.has("window_min") ? Number(q.get("window_min")) : 30;
          if (!Number.isInteger(win) || win < 5 || win > 1440) return invalid("window_min", "时间窗须为 5–1440 分钟的整数");
          const eff = relate.includes("METRIC") && !relate.includes("HOST") ? [...relate, "HOST_LOG"] : relate;
          const related = store.alerts.filter((x) => x !== a && x.handle_status !== "CLOSED" && (
            (eff.includes("HOST") && x.ci_id === a.ci_id) ||
            (eff.includes("BIZ") && x.biz_id === a.biz_id) ||
            (eff.includes("METRIC") && a.metric_code && x.metric_code === a.metric_code) ||
            (eff.includes("HOST_LOG") && x.ci_id === a.ci_id && x.source === "LOG")));
          const uniq = [...new Map(related.map((x) => [x.alert_id, x])).values()];
          send("OK", {
            summary: { title: a.title, level: a.level, ci_id: a.ci_id, ci_name: hostName(a.ci_id), card_id: a.card_id, metric_code: a.metric_code, biz_id: a.biz_id, owner_user_id: a.owner_user_id, occurred_at: a.occurred_at, recover_status: a.recover_status, handle_status: a.handle_status, last_value: a.last_value },
            series: Array.from({ length: 24 }, (_, i) => ({ ts: i, value: Math.round(((a.last_value ?? 60) - 20 + Math.min(i, 16) * 1.4) * 10) / 10 })),
            graph: { center: a.ci_id, nodes: hosts.filter((h) => h[3] === a.biz_id).map((h) => ({ ci_id: h[0], ci_name: h[1], alerting: store.alerts.some((x) => x.ci_id === h[0] && active(x)) })) },
            impacted_biz: a.biz_id ? [{ biz_id: a.biz_id, biz_name: (biz.find((b) => b.biz_id === a.biz_id) || {}).biz_name }] : [],
            related: uniq.map((x) => ({ alert_id: x.alert_id, title: x.title, ci_id: x.ci_id, ci_name: hostName(x.ci_id), occurred_at: x.occurred_at, metric_code: x.metric_code, source: x.source, level: x.level })),
            hints: uniq.length >= 2 ? ["同一业务下 " + (uniq.length + 1) + " 条告警时间相近，建议核对散热与负载变化。"] : [],
            conclusion: store.conclusions.get(a.alert_id) || null,
          });
          return true;
        }
        if (sub === "related-logs" && method === "GET") {
          const rows = Array.from({ length: 4 }, (_, i) => ({ log_time: T("10:" + String(10 + i * 3).padStart(2, "0") + ":00"), host: hostName(a.ci_id), level: i === 2 ? "WARN" : "INFO", content: ["采集任务心跳正常", "设备温度采样完成", "风扇转速低于基线", "采集任务心跳正常"][i] }));
          send("OK", { rows, total: rows.length, stat_cutoff: nowIso(), query_mask_set_ver: 1 });
          return true;
        }
        if (sub === "actions" && method === "GET") {
          const base = [{ action_id: "ACT-E-" + a.alert_id, alert_id: a.alert_id, action: "ENRICH", operator_id: "SYSTEM", detail: { rule_id: "EN000001" }, occurred_at: a.occurred_at, created_at: a.occurred_at }];
          if (a.shielded) base.push({ action_id: "ACT-S-" + a.alert_id, alert_id: a.alert_id, action: "SHIELD", operator_id: "SYSTEM", detail: { rule_id: "SH000001" }, occurred_at: a.occurred_at, created_at: a.occurred_at });
          send("OK", [...base, ...(store.actions.get(a.alert_id) || [])]);
          return true;
        }
        if (sub === "conclusions" && method === "POST") {
          if (!hasRole(user, ["R1", "R4"])) return fail("FORBIDDEN");
          if (!isStr(body.cause_category)) return invalid("cause_category", "必填");
          if (!isStr(body.conclusion)) return invalid("conclusion", "必填");
          const c = { alert_analysis_id: "ANA-" + a.alert_id, cause_category: body.cause_category, conclusion: body.conclusion, confirmed_by: user.user_id };
          store.conclusions.set(a.alert_id, c);
          record(a.alert_id, "CONCLUSION", user.user_id, { cause_category: body.cause_category });
          send("OK", { alert_analysis_id: c.alert_analysis_id });
          return true;
        }
        if (["claim", "assign", "start", "to-ticket", "close"].includes(sub) && method === "POST") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== a.row_version) return fail("VERSION_CONFLICT");
          if (a.handle_status === "CLOSED") return fail("STATE_CONFLICT", null, "告警已关闭");
          const r1 = hasRole(user, ["R1"]);
          if (sub === "claim") {
            if (!hasRole(user, ["R1", "R4"])) return fail("FORBIDDEN");
            if (a.handle_status !== "UNCLAIMED") return fail("STATE_CONFLICT", null, "该告警已由" + userName(a.claimant_id) + "认领");
            a.handle_status = "CLAIMED"; a.claimant_id = user.user_id;
            record(a.alert_id, "CLAIM", user.user_id);
          } else if (sub === "assign") {
            if (!hasRole(user, ["R1", "R5"])) return fail("FORBIDDEN");
            if (!["UNCLAIMED", "CLAIMED"].includes(a.handle_status)) return fail("STATE_CONFLICT", null, "当前状态不允许分派");
            const target = users[body.target_user_id];
            if (!target || target.status !== "ACTIVE" || !hasRole(target, ["R1", "R4"])) return invalid("target_user_id", "只能分派给有效的运维管理员或一线运维工程师");
            a.handle_status = "CLAIMED"; a.claimant_id = target.user_id;
            record(a.alert_id, "ASSIGN", user.user_id, { target_user_id: target.user_id });
          } else if (sub === "start") {
            if (!(a.claimant_id === user.user_id || r1)) return fail("FORBIDDEN");
            if (a.handle_status !== "CLAIMED") return fail("STATE_CONFLICT", null, "只有已认领的告警可以开始处理");
            if (!["RESPOND_ONLY", "SELF_HEAL"].includes(body.handle_mode)) return invalid("handle_mode", "处理方式须为 RESPOND_ONLY 或 SELF_HEAL");
            a.handle_status = "HANDLING"; a.handle_mode = body.handle_mode;
            record(a.alert_id, "START", user.user_id, { handle_mode: body.handle_mode });
          } else if (sub === "to-ticket") {
            if (!(a.claimant_id === user.user_id || r1)) return fail("FORBIDDEN");
            if (a.ticket_no) return fail("STATE_CONFLICT", null, "该告警已关联工单 " + a.ticket_no);
            if (a.handle_status !== "CLAIMED") return fail("STATE_CONFLICT", null, "只有已认领的告警可以转工单");
            a.ticket_no = "TK202612290" + String(++store.seq.ticket).padStart(3, "0");
            a.handle_status = "HANDLING"; a.handle_mode = "TICKET";
            record(a.alert_id, "TO_TICKET", user.user_id, { ticket_no: a.ticket_no });
            a.row_version++; a.updated_at = nowIso();
            send("OK", { ticket_no: a.ticket_no, handle_status: a.handle_status, row_version: a.row_version });
            return true;
          } else if (sub === "close") {
            if (!hasRole(user, ["R1", "R4"])) return fail("FORBIDDEN");
            if (a.claimant_id && a.claimant_id !== user.user_id && !r1) return fail("FORBIDDEN");
            if (a.ticket_no) return fail("STATE_CONFLICT", null, "告警有在途工单，须由工单关闭联动关闭");
            if (a.shielded) return fail("STATE_CONFLICT", null, "告警处于屏蔽中，不能人工关闭");
            if (!["RESOLVED", "FALSE_ALARM", "DUPLICATE", "OTHER"].includes(body.close_reason)) return invalid("close_reason", "关闭原因须为 RESOLVED、FALSE_ALARM、DUPLICATE 或 OTHER");
            a.handle_status = "CLOSED"; a.closed_at = nowIso(); a.close_reason = body.close_reason;
            record(a.alert_id, "CLOSE", user.user_id, { close_reason: body.close_reason, remark: body.remark ?? null });
          }
          a.row_version++; a.updated_at = nowIso();
          send("OK", { id: a.alert_id, status: a.handle_status, row_version: a.row_version });
          return true;
        }
      }
      return fail("NOT_FOUND");
    }

    // ---- 屏蔽规则 ----
    if (p === "/api/v1/alert-shields" || p.startsWith("/api/v1/alert-shields/")) {
      if (method === "GET" && !hasRole(user, READ.shields)) return fail("FORBIDDEN");
      if (method !== "GET" && !hasRole(user, ["R1"])) return fail("FORBIDDEN");
      if (method === "GET" && p === "/api/v1/alert-shields") {
        let list = store.shields;
        const k = (q.get("keyword") || "").trim().toLowerCase();
        if (k) list = list.filter((x) => x.name.toLowerCase().includes(k));
        if (q.get("status")) list = list.filter((x) => x.status === q.get("status"));
        const r = paginate(list, q, new Set(["rule_id", "name", "updated_at"]), "rule_id");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        send("OK", r);
        return true;
      }
      const validateShield = (b) => {
        const errors = [];
        if (!isStr(b.name)) errors.push({ code: "VALIDATION_FAILED", field: "name", msg: "必填" });
        if (!["TIME", "DEPENDENCY"].includes(b.shield_type)) errors.push({ code: "VALIDATION_FAILED", field: "shield_type", msg: "屏蔽方式不在允许范围内" });
        if (!Array.isArray(b.targets) || b.targets.length === 0) errors.push({ code: "VALIDATION_FAILED", field: "targets", msg: "须指定屏蔽对象，不能一次屏蔽全部设备" });
        else if (b.targets.includes("*") || b.targets.includes("ALL")) errors.push({ code: "VALIDATION_FAILED", field: "targets", msg: "不允许不加区分地全选所有设备" });
        if (!b.reason || typeof b.reason !== "object" || !["MAINTAIN", "CHANGE", "DEBUG", "OTHER"].includes(b.reason.kind)) errors.push({ code: "VALIDATION_FAILED", field: "reason", msg: "须选择屏蔽原因" });
        else if (b.reason.kind === "OTHER" && !isStr(b.reason.note)) errors.push({ code: "VALIDATION_FAILED", field: "reason.note", msg: "原因为其他时须填写说明" });
        if (b.shield_type === "TIME") {
          const tr = b.time_range;
          if (!tr || typeof tr !== "object" || !isStr(tr.start_at) || !isStr(tr.end_at)) errors.push({ code: "VALIDATION_FAILED", field: "time_range", msg: "时间屏蔽须填写开始与结束时间" });
          else {
            const s = Date.parse(tr.start_at), e = Date.parse(tr.end_at);
            if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) errors.push({ code: "VALIDATION_FAILED", field: "time_range", msg: "结束时间须晚于开始时间" });
            else if (e - s > 7 * 86400000) errors.push({ code: "VALIDATION_FAILED", field: "time_range", msg: "单次屏蔽最长 7 天" });
          }
        }
        if (b.shield_type === "DEPENDENCY") {
          if (!b.upstream || !isStr(b.upstream.ci_id)) errors.push({ code: "VALIDATION_FAILED", field: "upstream", msg: "依赖屏蔽须指定上游对象" });
          if (!Number.isInteger(b.max_duration_min) || b.max_duration_min < 1 || b.max_duration_min > 1440) errors.push({ code: "VALIDATION_FAILED", field: "max_duration_min", msg: "最长屏蔽时长须为 1–1440 分钟" });
        }
        if (b.on_expire !== undefined && !["RELEASE", "IGNORE"].includes(b.on_expire)) errors.push({ code: "VALIDATION_FAILED", field: "on_expire", msg: "解除后处理不在允许范围内" });
        return errors;
      };
      if (method === "POST" && p === "/api/v1/alert-shields/preview") {
        const up = body.upstream && body.upstream.ci_id;
        const downstream = up === "NET000001" ? ["HOST000004", "HOST000005", "HOST000006", "HOST000007", "HOST000008"] : hosts.filter((h) => h[0] !== up).slice(0, 3).map((h) => h[0]);
        send("OK", { upstream: up, downstream: downstream.map((ci_id) => ({ ci_id, ci_name: hostName(ci_id) })) });
        return true;
      }
      if (method === "POST" && p === "/api/v1/alert-shields") {
        const errors = validateShield(body);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.shields.some((x) => x.name === body.name.trim())) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "name", msg: "规则名称已存在" }]);
        const now = Date.now();
        let status = "ACTIVE";
        if (body.shield_type === "TIME" && Date.parse(body.time_range.start_at) > now) status = "SCHEDULED";
        const s = { rule_id: nextId("SH", ++store.seq.shield), on_expire: body.on_expire ?? "RELEASE", status, name: body.name.trim(), shield_type: body.shield_type, targets: body.targets, match: body.match ?? null,
          time_range: body.shield_type === "TIME" ? body.time_range : null, upstream: body.shield_type === "DEPENDENCY" ? body.upstream : null, max_duration_min: body.shield_type === "DEPENDENCY" ? body.max_duration_min : null,
          downstream_match: body.downstream_match ?? null, reason: body.reason, change_ref: body.change_ref ?? null, row_version: 1, updated_at: nowIso(), hit_count: 0 };
        store.shields.push(s);
        send("OK", s);
        return true;
      }
      const sm = /^\/api\/v1\/alert-shields\/([^/]+)(?:\/(disable|hits))?$/.exec(p);
      if (sm) {
        const s = store.shields.find((x) => x.rule_id === decodeURIComponent(sm[1]));
        if (!s) return fail("NOT_FOUND");
        if (!sm[2] && method === "GET") { send("OK", s); return true; }
        if (!sm[2] && method === "DELETE") {
          store.shields = store.shields.filter((x) => x !== s);
          send("OK", { deleted: true });
          return true;
        }
        if (sm[2] === "hits" && method === "GET") {
          const hits = store.alerts.filter((a) => a.shielded && s.targets.includes(a.ci_id)).map((a) => ({ alert_id: a.alert_id, title: a.title, ci_id: a.ci_id, ci_name: hostName(a.ci_id), occurred_at: a.occurred_at, recover_status: a.recover_status }));
          send("OK", { items: hits, total: hits.length, page: 1, page_size: 20 });
          return true;
        }
        if (sm[2] === "disable" && method === "POST") {
          if (!["SCHEDULED", "ACTIVE"].includes(s.status)) return fail("STATE_CONFLICT", null, "规则已结束或已停用");
          if (body.row_version !== undefined && body.row_version !== s.row_version) return fail("VERSION_CONFLICT");
          s.status = "DISABLED"; s.row_version++; s.updated_at = nowIso();
          if (s.shield_type === "TIME") for (const a of store.alerts) if (a.shielded && s.targets.includes(a.ci_id)) { a.shielded = false; a.row_version++; }
          send("OK", { id: s.rule_id, status: s.status, row_version: s.row_version });
          return true;
        }
      }
      return fail("NOT_FOUND");
    }

    // ---- 丰富规则 ----
    if (p === "/api/v1/alert-enrich-rules" || p.startsWith("/api/v1/alert-enrich-rules/")) {
      if (method === "GET" && !hasRole(user, READ.enrich)) return fail("FORBIDDEN");
      if (method !== "GET" && !hasRole(user, ["R1"])) return fail("FORBIDDEN");
      const sorted = () => [...store.enrich].sort((a, b) => a.order_no - b.order_no || (a.rule_id < b.rule_id ? -1 : 1));
      if (method === "GET" && p === "/api/v1/alert-enrich-rules") {
        let list = sorted();
        const k = (q.get("keyword") || "").trim().toLowerCase();
        if (k) list = list.filter((x) => x.name.toLowerCase().includes(k));
        const r = paginate(list, q, new Set(["rule_id", "name", "updated_at", "order_no"]), "rule_id");
        if (r.errors) return fail("VALIDATION_FAILED", r.errors);
        send("OK", r);
        return true;
      }
      const PROTECTED = ["ci_id", "card_id", "biz_id", "cluster_id", "module_id", "owner_user_id", "claimant_id", "dedup_key", "object_key", "handle_status", "recover_status"];
      const validateEnrich = (b) => {
        const errors = [];
        if (!isStr(b.name)) errors.push({ code: "VALIDATION_FAILED", field: "name", msg: "必填" });
        if (!Number.isInteger(b.order_no) || b.order_no < 1) errors.push({ code: "VALIDATION_FAILED", field: "order_no", msg: "执行顺序须为不小于 1 的整数" });
        for (const [i, x] of (Array.isArray(b.extract_rules) ? b.extract_rules : []).entries()) {
          if (x && x.method === "REGEX") {
            try { new RegExp(x.pattern); } catch { errors.push({ code: "VALIDATION_FAILED", field: "extract_rules." + i + ".pattern", msg: "提取表达式不是合法的正则表达式" }); }
          }
        }
        for (const [i, x] of (Array.isArray(b.fill_fields) ? b.fill_fields : []).entries()) {
          if (x && PROTECTED.includes(x.target)) errors.push({ code: "VALIDATION_FAILED", field: "fill_fields." + i + ".target", msg: "目标字段 " + x.target + " 为系统保护字段，只能写入标题或展示扩展字段" });
        }
        if (b.cmdb_model && !["HOST", "NETDEV", "SERVICE"].includes(b.cmdb_model)) errors.push({ code: "VALIDATION_FAILED", field: "cmdb_model", msg: "CMDB 模型不在允许范围内" });
        return errors;
      };
      if (method === "POST" && p === "/api/v1/alert-enrich-rules/test") {
        const rule = body.rule || {};
        const sample = body.sample || {};
        const raw = sample.raw_content || "accel_temp_high host=10.10.8.21 card=2 value=92";
        const before = { title: sample.title || raw, raw_content: raw, src_addr: null };
        const after = { ...before, enrich_attrs: {} };
        for (const x of rule.extract_rules || []) {
          if (x.method === "REGEX") { try { const m = new RegExp(x.pattern).exec(raw); if (m) after[x.field || "src_addr"] = m[1] ?? m[0]; } catch {} }
        }
        const ip = after.src_addr;
        const idx = ip ? Number(ip.split(".")[3]) - 19 : -1;
        const h = idx >= 0 && idx < hosts.length ? hosts[idx] : null;
        if (h) {
          for (const f of rule.fill_fields || []) {
            const v = { biz_id: h[3], biz_name: (biz.find((b) => b.biz_id === h[3]) || {}).biz_name, owner_name: h[5], room: "一号机房", svc_level: "一级" }[f.attr] ?? null;
            after.enrich_attrs[f.target || f.attr] = v;
          }
          after.ci_name = h[1];
        }
        for (const x of rule.replace_rules || []) if (x.field === "title" && typeof x.from === "string") after.title = after.title.split(x.from).join(x.to ?? "");
        if ((rule.replace_rules || []).some((x) => x.template)) after.title = "【" + ((after.enrich_attrs.biz_name) || "未匹配资产") + "】算力卡过热";
        send("OK", { before, after, matched: !!h });
        return true;
      }
      if (method === "PUT" && p === "/api/v1/alert-enrich-rules/order") {
        if (!Array.isArray(body.items) || body.items.some((x) => !x || !isStr(x.rule_id) || !Number.isInteger(x.order_no))) return invalid("items", "须提交规则编号与执行顺序");
        for (const it of body.items) { const r = store.enrich.find((x) => x.rule_id === it.rule_id); if (r) { r.order_no = it.order_no; r.row_version++; } }
        send("OK", { items: sorted() });
        return true;
      }
      if (method === "POST" && p === "/api/v1/alert-enrich-rules") {
        const errors = validateEnrich(body);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.enrich.some((x) => x.name === body.name.trim())) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "name", msg: "规则名称已存在" }]);
        const r = { rule_id: nextId("EN", ++store.seq.enrich), status: body.status ?? "DISABLED", name: body.name.trim(), match: body.match ?? null, extract_rules: body.extract_rules ?? [], cmdb_model: body.cmdb_model ?? null,
          match_key: body.match_key ?? null, fill_fields: body.fill_fields ?? [], replace_rules: body.replace_rules ?? [], order_no: body.order_no, overwrite: body.overwrite ?? "KEEP", on_miss: body.on_miss ?? "MARK_PASS",
          row_version: 1, updated_at: nowIso(), hits_24h: 0, match_rate: null };
        store.enrich.push(r);
        send("OK", r);
        return true;
      }
      const em = /^\/api\/v1\/alert-enrich-rules\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
      if (em) {
        const r = store.enrich.find((x) => x.rule_id === decodeURIComponent(em[1]));
        if (!r) return fail("NOT_FOUND");
        if (!em[2]) {
          if (method === "GET") { send("OK", r); return true; }
          if (method === "PUT") {
            if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
            if (body.row_version !== r.row_version) return fail("VERSION_CONFLICT");
            const errors = validateEnrich({ ...r, ...body });
            if (errors.length) return fail("VALIDATION_FAILED", errors);
            for (const f of ["name", "match", "extract_rules", "cmdb_model", "match_key", "fill_fields", "replace_rules", "order_no", "overwrite", "on_miss"]) if (body[f] !== undefined) r[f] = f === "name" ? body[f].trim() : body[f];
            r.row_version++; r.updated_at = nowIso();
            send("OK", r);
            return true;
          }
          if (method === "DELETE") { store.enrich = store.enrich.filter((x) => x !== r); send("OK", { deleted: true }); return true; }
        }
        if (em[2] && method === "POST") {
          if (!Number.isInteger(body.row_version)) return invalid("row_version", "须携带并发版本");
          if (body.row_version !== r.row_version) return fail("VERSION_CONFLICT");
          const want = em[2] === "enable" ? "ENABLED" : "DISABLED";
          if (r.status === want) return fail("STATE_CONFLICT", null, want === "ENABLED" ? "规则已启用" : "规则已停用");
          r.status = want; r.row_version++; r.updated_at = nowIso();
          send("OK", { id: r.rule_id, status: r.status, row_version: r.row_version });
          return true;
        }
      }
      return fail("NOT_FOUND");
    }
    return false;
  };
}
