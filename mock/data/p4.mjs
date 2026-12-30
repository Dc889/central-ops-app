// P4 日志与大模型主线（F05–F15）模拟接口：日志清洗、脱敏、存储、检索与聚合、日志监控告警、仪表盘、聚类、
// 模型接入、模型授权、应用与凭证、限流策略、知识库、智能体插件。
// 路径、入参、出参与错误码依据 docs/architecture/03_前后端接口协议与后端函数清单.md 第 5、6 章。
// 数据为设计文档 5.5.2、5.5.3 中的虚构演示数据，保存在进程内存中，重启后恢复为初始状态。
import crypto from "node:crypto";

const T = (s) => "2026-12-29T" + s + "+08:00";
const LOG_TYPES = ["BASTION", "APP_ACCESS", "DEVICE", "EVENT", "NGINX", "TOMCAT", "MYSQL", "KAFKA"];
const PARSERS = ["JSON", "DELIMITER", "REGEX"];
const ALGORITHMS = ["MASK", "REPLACE", "HASH", "TRUNCATE", "NULLIFY"];
const LEVELS = ["CRITICAL", "MAJOR", "MINOR", "INFO"];
const READONLY_TOOLS = ["log_query", "cmdb_query", "person_status", "alert_query"];
const HOST_IP = { "10.10.1.1": "HOST000001", "10.10.1.2": "HOST000002", "10.10.1.3": "HOST000003", "10.10.1.4": "HOST000004" };
const HOST_NAME = { HOST000001: "gpu-a01", HOST000002: "gpu-a02", HOST000003: "gpu-a03", HOST000004: "gpu-b01" };
const OWNER = { HOST000001: "李明", HOST000002: "赵强", HOST000003: null, HOST000004: "孙悦" };

const BASTION_MAP = [
  { source: "log_time", target: "log_time" },
  { source: "level", target: "level", transform: "uppercase", missing: "empty", infer_from_result: false },
  { source: "account", target: "account" },
  { source: "src_ip", target: "src_ip" },
  { source: "dst_ip", target: "dst_ip" },
  { source: "action", target: "action" },
  { source: "result", target: "result" },
  { source: "content", target: "content" },
  { source: "command", target: "extra_fields.command" },
  { source: "alias", target: "extra_fields.alias" },
  { source: "sample_set", target: "extra_fields.sample_set" },
];
const BASTION_SAMPLE = '{"log_time":"2026-12-29T10:00:00+08:00","level":"ERROR","account":"rank01","src_ip":"10.99.0.33","dst_ip":"10.10.1.1","action":"login","result":"failed","content":"login failed"}';

const isStr = (v) => typeof v === "string" && v.trim() !== "";
const pad = (n, w) => String(n).padStart(w, "0");
const clone = (v) => JSON.parse(JSON.stringify(v));

function maskMobile(v) {
  const s = String(v ?? "");
  if (!s) return s;
  if (s.length < 7) return "******";
  return s.slice(0, 3) + "*".repeat(s.length - 7) + s.slice(-4);
}
function maskAccount(v) {
  const s = String(v ?? "");
  if (!s) return s;
  if (s.length <= 4) return "******";
  return s.slice(0, 2) + "*".repeat(s.length - 4) + s.slice(-2);
}
function applyAlgo(value, rule) {
  const s = String(value ?? "");
  const p = rule.algo_params || {};
  if (rule.algorithm === "REPLACE") return String(p.value ?? p.fixed ?? "X");
  if (rule.algorithm === "HASH") return crypto.createHash("sha256").update("demo:" + s).digest("hex").slice(0, 16);
  if (rule.algorithm === "TRUNCATE") return s.slice(0, Number(p.keep ?? p.n ?? 3));
  if (rule.algorithm === "NULLIFY") return null;
  const pre = Number(p.keep_prefix ?? p.prefix ?? 3), suf = Number(p.keep_suffix ?? p.suffix ?? 4);
  if (s.length <= pre + suf) return "******";
  return s.slice(0, pre) + "*".repeat(s.length - pre - suf) + (suf ? s.slice(-suf) : "");
}
const MOBILE_RE = /1[3-9]\d{9}/g;
function scrubSecrets(text) {
  return String(text ?? "").replace(/(password|passwd|pwd|token|secret)\s*[=:]\s*\S+/gi, "$1=******").replace(MOBILE_RE, (m) => maskMobile(m));
}

function parseSample(rule, sample) {
  const text = String(sample ?? "");
  const errors = [];
  let raw = null;
  if (rule.parser === "JSON") {
    try { raw = JSON.parse(text); } catch (e) { errors.push({ position: Math.max(0, text.length - 1), msg: "JSON 格式有误" }); }
    if (raw && (typeof raw !== "object" || Array.isArray(raw))) { errors.push({ position: 0, msg: "JSON 须为对象" }); raw = null; }
  } else if (rule.parser === "DELIMITER") {
    const d = rule.delimiter;
    if (!isStr(d)) errors.push({ field: "delimiter", msg: "分隔符方式须填写分隔符" });
    else {
      const cols = Array.isArray(rule.columns) ? rule.columns : [];
      const parts = text.split(d);
      if (!cols.length) errors.push({ field: "columns", msg: "分隔符方式须填写列名" });
      else if (cols.length !== parts.length) errors.push({ field: "columns", msg: "列数与样例不一致" });
      else { raw = {}; cols.forEach((c, i) => { raw[c] = parts[i]; }); }
    }
  } else if (rule.parser === "REGEX") {
    const pat = String(rule.pattern ?? "");
    if (!pat) errors.push({ field: "pattern", msg: "正则方式须填写正则表达式" });
    else if (pat.length > 1000) errors.push({ field: "pattern", msg: "正则表达式不能超过 1000 字符" });
    else {
      let re = null;
      try { re = new RegExp(pat); } catch (e) {
        const mm = /at (?:index|position) (\d+)/.exec(e.message);
        errors.push({ field: "pattern", position: mm ? Number(mm[1]) : 0, msg: "正则表达式第 " + (mm ? Number(mm[1]) + 1 : 1) + " 个字符附近有误" });
      }
      if (re) {
        if (!/\(\?<[A-Za-z_]/.test(pat)) errors.push({ field: "pattern", msg: "正则表达式须含命名分组" });
        const mr = re.exec(text);
        if (!mr) errors.push({ msg: "样例日志与正则表达式不匹配" });
        else raw = { ...(mr.groups || {}) };
      }
    }
  } else errors.push({ field: "parser", msg: "解析引擎不在允许范围内" });
  if (errors.length || !raw) return { ok: false, fields: null, raw: null, errors };
  const fields = {};
  for (const fm of Array.isArray(rule.field_map) ? rule.field_map : []) {
    const present = Object.prototype.hasOwnProperty.call(raw, fm.source) && raw[fm.source] !== null && raw[fm.source] !== undefined;
    let v = present ? raw[fm.source] : "";
    if (fm.source === "level" || fm.target === "level") v = present ? String(v).toUpperCase() : "";
    const parts = String(fm.target).split(".");
    let cur = fields;
    for (let i = 0; i < parts.length - 1; i++) { if (typeof cur[parts[i]] !== "object" || cur[parts[i]] === null) cur[parts[i]] = {}; cur = cur[parts[i]]; }
    cur[parts[parts.length - 1]] = v;
  }
  return { ok: true, fields, raw, errors: [] };
}

function validateClean(b) {
  const errors = [];
  if (!isStr(b.rule_name)) errors.push({ code: "VALIDATION_FAILED", field: "rule_name", msg: "规则名称必填" });
  if (!LOG_TYPES.includes(b.log_type)) errors.push({ code: "VALIDATION_FAILED", field: "log_type", msg: "日志类型不在允许范围内" });
  if (!PARSERS.includes(b.parser)) errors.push({ code: "VALIDATION_FAILED", field: "parser", msg: "解析引擎不在允许范围内" });
  if (!isStr(b.sample)) errors.push({ code: "VALIDATION_FAILED", field: "sample", msg: "样例日志必填" });
  const fm = Array.isArray(b.field_map) ? b.field_map : [];
  if (!fm.length) errors.push({ code: "VALIDATION_FAILED", field: "field_map", msg: "字段映射必填" });
  else if (!fm.some((m) => m && m.target === "log_time")) errors.push({ code: "VALIDATION_FAILED", field: "field_map", msg: "至少映射日志时间" });
  if (b.order_no !== undefined && b.order_no !== null && (!Number.isInteger(b.order_no) || b.order_no < 1 || b.order_no > 999)) errors.push({ code: "VALIDATION_FAILED", field: "order_no", msg: "执行顺序须为 1–999" });
  if (!errors.length) {
    const r = parseSample(b, b.sample);
    if (!r.ok) for (const e of r.errors) errors.push({ code: "VALIDATION_FAILED", field: e.field || "sample", msg: e.msg, position: e.position });
  }
  return errors;
}

export function createP4Store() {
  const s = {
    seq: { clean: 1, mask: 2, failure: 1, quarantine: 1, cluster: 1, mon: 1, alert: 0, dash: 1, access: 0, model: 2, grant: 1, app: 1, cred: 0, rate: 1, kb: 1, doc: 0, chunk: 0, run: 0, log: 0, storeFail: 1, job: 0 },
    cleanRules: [], maskRules: [], failures: [], quarantine: [], logs: [], monitorRules: [], alerts: [], dashboards: [],
    clusterRules: [], clusterRuns: [], plainAccess: [],
    clusters: [], routes: [], tierRules: [], archiveRules: [], storeFailures: [], storageJobs: [],
    models: [], grants: [], apps: [], credentials: [], ratePolicies: [], kbs: [], docs: [], chunks: [],
    agents: [], agentRuns: [], maskSetVer: 1,
  };
  s.cleanRules.push({
    clean_rule_id: "CR000001", rule_name: "堡垒机 JSON 清洗规则", log_type: "BASTION", parser: "JSON", sample: BASTION_SAMPLE,
    delimiter: null, columns: null, pattern: null, field_map: clone(BASTION_MAP), time_format: "UTC+08:00",
    transforms: [{ field: "level", op: "uppercase" }], cmdb_enrich: true, order_no: 1, status: "ENABLED", sample_ok: true,
    builtin: true, hour_count: 6, success_rate: 1, row_version: 1, updated_at: T("08:00:00.000"),
  });
  s.maskRules.push({
    mask_no: "MS000001", mask_name: "应用访问日志手机号入库脱敏", log_type: ["APP_ACCESS"], mask_mode: "FIELD", mask_field: "mobile",
    algorithm: "MASK", algo_params: { keep_prefix: 3, keep_suffix: 4 }, timing: "INGEST", roles: [], groups: [], biz_ids: [],
    status: "ACTIVE", remark: null, priority: 10, mask_version: 1, row_version: 1, updated_at: T("08:05:00.000"),
  });
  s.maskRules.push({
    mask_no: "MS000002", mask_name: "账号查询脱敏", log_type: ["APP_ACCESS", "BASTION"], mask_mode: "FIELD", mask_field: "account",
    algorithm: "MASK", algo_params: { keep_prefix: 2, keep_suffix: 2 }, timing: "QUERY", roles: [], groups: [], biz_ids: [],
    status: "ACTIVE", remark: null, priority: 20, mask_version: 1, row_version: 1, updated_at: T("08:06:00.000"),
  });
  s.failures.push({
    failure_id: "PF000001", log_id: null, log_type: "APP_ACCESS", source_addr: "10.99.0.41", clean_rule_id: null,
    attempts_json: [{ parser: "JSON", result: "PARSE_FAILED" }], reason: "PARSE_FAILED",
    masked_content: "log_time=2026-12-29 09:12:03 account=appuser mobile=138****5678 password=****** action=login",
    status: "PENDING", row_version: 1, updated_at: T("09:12:03.000"),
  });
  s.quarantine.push({
    quarantine_id: "QT000001", source_addr: "10.99.0.52", log_type: "DEVICE", size_bytes: 218,
    sha256: crypto.createHash("sha256").update("quarantine-demo").digest("hex"), reason: "DECODE_FAILED", created_at: T("09:20:00.000"),
  });
  s.clusters.push(
    { cluster_id: "LC000001", cluster_name: "日志检索集群", endpoint: "http://log-store-01:9200", is_default: true, status: "NORMAL", scope: "PUBLIC", row_version: 1, updated_at: T("08:10:00.000") },
    { cluster_id: "LC000002", cluster_name: "归档备用集群", endpoint: "http://log-store-02:9200", is_default: false, status: "NORMAL", scope: "PRIVATE", row_version: 1, updated_at: T("08:11:00.000") },
  );
  s.routes.push({ route_id: "LR000001", route_name: "默认存储路由", log_type: "BASTION", cluster_id: "LC000001", status: "ENABLED", row_version: 1, updated_at: T("08:12:00.000") });
  s.tierRules.push({ tier_no: "TR000001", rule_name: "冷热分层规则", hot_days: 7, warm_days: 30, cold_days: 60, status: "ENABLED", row_version: 1, updated_at: T("08:13:00.000") });
  s.archiveRules.push({ archive_no: "AR000001", rule_name: "日志归档规则", archive_after_days: 30, schedule: "MONTHLY", retain_days: 180, status: "ENABLED", row_version: 1, updated_at: T("08:14:00.000") });
  s.storeFailures.push({ store_fail_id: "SF000001", log_id: "LG-SF-0001", log_type: "NGINX", cluster_id: "LC000001", reason: "STORE_DENIED", status: "PENDING", retry_count: 0, row_version: 1, updated_at: T("09:30:00.000") });
  s.monitorRules.push({
    mon_no: "LM000001", mon_name: "堡垒机登录失败次数告警", log_type: "BASTION", condition: { field: "result", op: "eq", value: "failed" },
    trigger_mode: "METRIC", aggregate: "COUNT", agg_field: null, operator: ">=", threshold: 5, window_sec: 300, group_by: ["account"],
    level: "MAJOR", status: "ENABLED", remark: null, silence_min: 10, notify_to: [], hits_24h: 1, row_version: 1, updated_at: T("08:20:00.000"),
  });
  s.dashboards.push({
    dashboard_id: "LD000001", dashboard_name: "堡垒机登录分析", owner_user_id: "ops01", shared: true, row_version: 1, updated_at: T("08:30:00.000"),
    panels: [
      { panel_id: "P1", title: "日志量趋势", chart: "TREND" },
      { panel_id: "P2", title: "级别分布", chart: "LEVEL" },
      { panel_id: "P3", title: "失败登录排行", chart: "RANK" },
    ],
  });
  s.clusterRules.push({
    cluster_rule_id: "CL000001", rule_name: "堡垒机日志模板聚类", log_type: "BASTION", algorithm: "DRAIN", similarity: 0.8,
    min_samples: 1, max_samples: null, status: "ENABLED", row_version: 1, updated_at: T("08:40:00.000"),
  });
  s.models.push(
    { model_id: "llm-private-chat", model_name: "私有化对话模型", deploy_mode: "PRIVATE", space_scope: ["SPACE-001"], user_scope: { mode: "ALL", user_ids: [], group_ids: [] },
      model_type: "CHAT", adapter: "OPENAI_COMPAT", adapter_params: { base_url: "http://llm-private:8000/v1", timeout_sec: 60 }, model_params: { temperature: 0.7, max_tokens: 1024 },
      max_data_level: "INTERNAL", meter_mode: "EXACT", meter_ref: { kind: "TOKENIZER" }, standby_model_id: null, api_secret_masked: "******",
      status: "AVAILABLE", avg_latency_ms: 820, today_calls: 36, row_version: 1, updated_at: T("08:50:00.000") },
    { model_id: "llm-hosted-chat", model_name: "托管对话模型", deploy_mode: "HOSTED", space_scope: ["SPACE-001"], user_scope: { mode: "ALL", user_ids: [], group_ids: [] },
      model_type: "CHAT", adapter: "OPENAI_COMPAT", adapter_params: { base_url: "https://hosted-llm.example/v1", timeout_sec: 60 }, model_params: { temperature: 0.7, max_tokens: 1024 },
      max_data_level: "MASKED", meter_mode: "NONE", meter_ref: null, standby_model_id: null, api_secret_masked: "******",
      status: "AVAILABLE", avg_latency_ms: 1240, today_calls: 12, row_version: 1, updated_at: T("08:51:00.000") },
  );
  s.apps.push({ app_id: "APP000001", app_name: "日志分析助手", space_id: "SPACE-001", owner_user_id: "sec01", biz_id: "BIZ-001", member_ids: ["sec01", "ops01"], status: "ENABLED", row_version: 1, updated_at: T("08:55:00.000") });
  s.grants.push({
    grant_id: "GR000001", subject_type: "APP_USER", app_id: "APP000001", user_ids: ["sec01", "ops01"], auth_mode: "APP_SECRET_TOKEN",
    match_mode: "LIST", model_ids: ["llm-private-chat"], model_pattern: null, expire_at: "2027-03-29T00:00:00.000+08:00",
    status: "ACTIVE", created_by: "sec01", matched_count: 1, row_version: 1, updated_at: T("08:56:00.000"),
  });
  s.ratePolicies.push({ policy_id: "QP000001", policy_name: "日志分析助手调用限额", app_id: "APP000001", dimension: "RPS", limit_value: 10, action: "REJECT", status: "ENABLED", row_version: 1, updated_at: T("08:57:00.000") });
  s.kbs.push({ kb_id: "KB000001", kb_name: "高危操作处置知识库", description: null, process_mode: "HEADING", chunk_size: 500, overlap: 50,
    visibility: { mode: "SPECIFIED", group_ids: ["研判组"], space_ids: [] }, embed_model: null, app_id: null, data_level: "INTERNAL", row_version: 1, updated_at: T("09:00:00.000") });
  addDoc(s, "KB000001", "高危命令处置规范", "高危命令处置规范\n执行删除、格式化、关机等高危命令前，须核对变更单并通知主机责任人。\n发现未经审批的高危命令时，立即在告警中心确认并转事件工单。");
  for (let i = 0; i < 5; i++) ingestOne(s, "BASTION", "10.99.0.33", { ...JSON.parse(BASTION_SAMPLE), log_time: T("10:0" + i + ":00.000") }, "10.10.1.1");
  ingestOne(s, "APP_ACCESS", "10.99.0.41", { log_time: T("10:10:00.000"), level: "INFO", account: "appuser", src_ip: "10.99.0.41", dst_ip: "10.10.1.2", mobile: "13812345678", action: "query", result: "success", content: "query ok mobile 13812345678" }, "10.10.1.2");
  return s;
}

function addDoc(s, kb_id, title, text) {
  const doc_id = "DOC" + pad(++s.seq.doc, 6);
  const paras = String(text).split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const doc = { doc_id, kb_id, title, status: "READY", chunk_count: paras.length, data_level: "INTERNAL", row_version: 1, updated_at: T("09:01:00.000") };
  s.docs.push(doc);
  paras.forEach((content, i) => s.chunks.push({ chunk_id: "CK" + pad(++s.seq.chunk, 6), doc_id, kb_id, seq: i + 1, content, source: title }));
  return doc;
}

function findCleanRule(s, log_type) {
  return s.cleanRules.filter((r) => r.log_type === log_type && r.status === "ENABLED").sort((a, b) => a.order_no - b.order_no || (a.clean_rule_id < b.clean_rule_id ? -1 : 1));
}

function ingestOne(s, log_type, source_addr, record, ciHint) {
  const rawText = typeof record === "string" ? record : JSON.stringify(record);
  if (typeof record === "string") {
    try { record = JSON.parse(record); } catch { record = null; }
  }
  if (typeof record === "string" || record === null) {
    s.failures.push({ failure_id: "PF" + pad(++s.seq.failure, 6), log_id: null, log_type, source_addr, clean_rule_id: null, attempts_json: [{ result: "PARSE_FAILED" }],
      reason: "PARSE_FAILED", masked_content: scrubSecrets(rawText), status: "PENDING", row_version: 1, updated_at: new Date().toISOString() });
    return { kind: "failed" };
  }
  if (typeof record !== "object") record = {};
  const rules = findCleanRule(s, log_type);
  let parsed = null, used = null;
  const attempts = [];
  for (const r of rules) {
    const p = parseSample(r, rawText);
    attempts.push({ clean_rule_id: r.clean_rule_id, result: p.ok ? "OK" : "PARSE_FAILED" });
    if (p.ok) { parsed = p.fields; used = r; break; }
  }
  if (rules.length && !parsed) {
    s.failures.push({ failure_id: "PF" + pad(++s.seq.failure, 6), log_id: null, log_type, source_addr, clean_rule_id: rules[0].clean_rule_id, attempts_json: attempts,
      reason: "PARSE_FAILED", masked_content: scrubSecrets(rawText), status: "PENDING", row_version: 1, updated_at: new Date().toISOString() });
    return { kind: "failed" };
  }
  if (!parsed) parsed = { ...record, content: scrubSecrets(rawText), parse_status: "UNPARSED" };
  const log_id = "LG" + pad(++s.seq.log, 6);
  const dst = parsed.dst_ip || ciHint || "";
  const ci_id = HOST_IP[dst] || (ciHint && HOST_NAME[ciHint] ? ciHint : null);
  const row = {
    log_id, log_type, log_time: parsed.log_time || "", level: parsed.level ?? "", account: parsed.account ?? "", src_ip: parsed.src_ip || source_addr || "",
    dst_ip: dst, mobile: parsed.mobile ?? "", action: parsed.action ?? "", result: parsed.result ?? "", content: parsed.content ?? rawText,
    extra_fields: parsed.extra_fields || {}, ci_id, host_name: ci_id ? HOST_NAME[ci_id] : null, biz_id: ci_id === "HOST000004" ? "BIZ-002" : "BIZ-001",
    clean_rule_id: used ? used.clean_rule_id : null, parse_status: parsed.parse_status || "PARSED",
    plain: { account: parsed.account ?? "", mobile: parsed.mobile ?? "", content: parsed.content ?? rawText },
  };
  if (!row.mobile) { const mm = MOBILE_RE.exec(String(row.content)); MOBILE_RE.lastIndex = 0; if (mm) { row.mobile = mm[0]; row.plain.mobile = mm[0]; } }
  for (const mr of s.maskRules.filter((x) => x.status === "ACTIVE" && x.timing === "INGEST" && x.log_type.includes(log_type)).sort((a, b) => a.priority - b.priority)) {
    if (mr.mask_mode === "FIELD" && mr.mask_field) {
      if (row[mr.mask_field] !== undefined && row[mr.mask_field] !== "") row[mr.mask_field] = applyAlgo(row[mr.mask_field], mr);
      if (mr.mask_field === "mobile") row.content = String(row.content).replace(MOBILE_RE, (x) => String(applyAlgo(x, mr)));
    } else {
      row.content = String(row.content).replace(MOBILE_RE, (x) => String(applyAlgo(x, mr)));
      if (row.mobile) row.mobile = applyAlgo(row.mobile, mr);
    }
  }
  s.logs.push(row);
  evaluateMonitor(s, row);
  return { kind: "accepted", log_id };
}

function evaluateMonitor(s, row) {
  for (const r of s.monitorRules.filter((x) => x.status === "ENABLED" && x.log_type === row.log_type)) {
    const c = r.condition || {};
    let hit = false;
    if (r.trigger_mode === "KEYWORD") {
      const kw = c.keyword ?? c.value ?? "";
      hit = !!kw && (String(row.content).includes(kw) || String(row.action).includes(kw));
    } else {
      const field = c.field || "result";
      hit = c.value === undefined ? true : String(row[field] ?? "") === String(c.value);
    }
    if (!hit) continue;
    const groupKey = (r.group_by || []).map((g) => row.plain[g] ?? row[g] ?? "").join("|");
    if (r.trigger_mode === "METRIC") {
      const same = s.logs.filter((x) => x.log_type === row.log_type && (r.group_by || []).every((g) => (x.plain[g] ?? x[g] ?? "") === (row.plain[g] ?? row[g] ?? "")) && String(x[c.field || "result"] ?? "") === String(c.value ?? x[c.field || "result"] ?? ""));
      const n = same.length;
      const th = Number(r.threshold ?? 1);
      const ok = r.operator === ">" ? n > th : r.operator === "<" ? n < th : r.operator === "<=" ? n <= th : r.operator === "=" ? n === th : n >= th;
      if (!ok) continue;
    }
    const exist = s.alerts.find((a) => a.rule_id === r.mon_no && a.group_key === groupKey && a.recover_status === "FIRING");
    if (exist) { exist.repeat_count++; exist.last_seen_at = row.log_time; if (!exist.log_ids.includes(row.log_id)) exist.log_ids.push(row.log_id); continue; }
    r.hits_24h = (r.hits_24h || 0) + 1;
    s.alerts.push({
      alert_id: "LA" + pad(++s.seq.alert, 6), source: "LOG", rule_id: r.mon_no, rule_name: r.mon_name, object_key: row.ci_id, group_key: groupKey,
      ci_id: row.ci_id, host_name: row.host_name, biz_id: row.biz_id, title: r.mon_name + (groupKey ? "（" + maskAccount(groupKey) + "）" : ""), level: r.level,
      owner_name: row.ci_id ? OWNER[row.ci_id] ?? null : null, recover_status: "FIRING", handle_status: "OPEN", repeat_count: 1,
      occurred_at: row.log_time, last_seen_at: row.log_time, log_ids: [row.log_id], row_version: 1, updated_at: row.log_time,
    });
  }
}

export function createP4Handler(ctx) {
  const { store, nowIso } = ctx;
  return async function handle(req, p, q, user, readBody, send) {
    const method = req.method;
    const roles = user.roles || [];
    const is = (...rs) => roles.some((r) => rs.includes(r));
    const fail = (code, errors, message) => { send(code, null, errors ?? null, {}, message); return true; };
    const deny = () => fail("FORBIDDEN");
    const verr = (field, msg) => fail("VALIDATION_FAILED", [{ code: "VALIDATION_FAILED", field, msg }]);
    const body = method === "GET" ? {} : ((await readBody(req)) || {});

    const pageOf = (list) => {
      const errors = [];
      const page = q.has("page") ? Number(q.get("page")) : 1;
      const size = q.has("page_size") ? Number(q.get("page_size")) : 20;
      if (!Number.isInteger(page) || page < 1) errors.push({ code: "VALIDATION_FAILED", field: "page", msg: "页码须为不小于 1 的整数" });
      if (![20, 50, 100].includes(size)) errors.push({ code: "VALIDATION_FAILED", field: "page_size", msg: "每页条数只能是 20、50 或 100" });
      if (errors.length) return { errors };
      const kw = (q.get("keyword") || "").trim().toLowerCase();
      let rows = list;
      if (kw) rows = rows.filter((x) => JSON.stringify(x).toLowerCase().includes(kw));
      for (const f of ["log_type", "status"]) if (q.get(f)) rows = rows.filter((x) => (Array.isArray(x[f]) ? x[f].includes(q.get(f)) : x[f] === q.get(f)));
      return { items: rows.slice((page - 1) * size, page * size), total: rows.length, page, page_size: size };
    };
    const sendPage = (list) => { const r = pageOf(list); if (r.errors) return fail("VALIDATION_FAILED", r.errors); send("OK", r); return true; };
    const bodyPage = (list) => {
      const page = body.page === undefined ? 1 : Number(body.page);
      const size = body.page_size === undefined ? 20 : Number(body.page_size);
      if (!Number.isInteger(page) || page < 1) return { errors: [{ code: "VALIDATION_FAILED", field: "page", msg: "页码须为不小于 1 的整数" }] };
      if (![20, 50, 100].includes(size)) return { errors: [{ code: "VALIDATION_FAILED", field: "page_size", msg: "每页条数只能是 20、50 或 100" }] };
      return { rows: list.slice((page - 1) * size, page * size), total: list.length, page, page_size: size };
    };

    if (method === "POST" && (p === "/api/v1/ingest/logs" || p === "/api/v1/demo/inject/logs")) {
      if (!is("R1", "R6")) return deny();
      if (!LOG_TYPES.includes(body.log_type)) return verr("log_type", "日志类型不在允许范围内");
      if (!Array.isArray(body.records) || body.records.length === 0) return verr("records", "原始日志不能为空");
      if (body.records.length > 500) return verr("records", "单批不超过 500 条");
      let accepted = 0, failed = 0, quarantined = 0;
      const log_ids = [];
      for (const rec of body.records) {
        if (rec && typeof rec === "object" && rec.__undecodable) {
          quarantined++;
          store.quarantine.push({ quarantine_id: "QT" + pad(++store.seq.quarantine, 6), source_addr: body.source_addr || "", log_type: body.log_type, size_bytes: 64, sha256: crypto.createHash("sha256").update(String(Math.random())).digest("hex"), reason: "DECODE_FAILED", created_at: nowIso() });
          continue;
        }
        const r = ingestOne(store, body.log_type, body.source_addr || (rec && rec.src_ip) || "", rec, body.ci_id);
        if (r.kind === "accepted") { accepted++; log_ids.push(r.log_id); } else failed++;
      }
      send("OK", { accepted, filtered: 0, failed, quarantined, log_ids });
      return true;
    }

    if (p === "/api/v1/log/clean-stats" && method === "GET") {
      if (!is("R1", "R6")) return deny();
      const pending = store.failures.filter((f) => f.status === "PENDING").length;
      send("OK", { today_count: store.logs.length, success_rate: store.logs.length + store.failures.length ? Math.round((store.logs.length / (store.logs.length + store.failures.length)) * 1000) / 1000 : 1, pending_failures: pending });
      return true;
    }
    if (p === "/api/v1/log/clean-rules/try-parse" && method === "POST") {
      if (!is("R6")) return deny();
      const r = parseSample(body, body.sample);
      send("OK", { ok: r.ok, fields: r.fields, errors: r.errors });
      return true;
    }
    if (p === "/api/v1/log/clean-rules") {
      if (method === "GET") { if (!is("R1", "R6")) return deny(); return sendPage(store.cleanRules); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        const errors = validateClean(body);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.cleanRules.some((r) => r.rule_name === body.rule_name.trim())) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "rule_name", msg: "规则名称已存在" }]);
        const r = { clean_rule_id: "CR" + pad(++store.seq.clean, 6), rule_name: body.rule_name.trim(), log_type: body.log_type, parser: body.parser, sample: body.sample,
          delimiter: body.delimiter ?? null, columns: body.columns ?? null, pattern: body.pattern ?? null, field_map: body.field_map, time_format: body.time_format || "UTC+08:00",
          transforms: body.transforms ?? [], cmdb_enrich: body.cmdb_enrich ?? true, order_no: body.order_no ?? 100, status: "DRAFT", sample_ok: true, builtin: false,
          hour_count: 0, success_rate: null, row_version: 1, updated_at: nowIso() };
        store.cleanRules.push(r);
        send("OK", r);
        return true;
      }
    }
    let m = /^\/api\/v1\/log\/clean-rules\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
    if (m) {
      const r = store.cleanRules.find((x) => x.clean_rule_id === decodeURIComponent(m[1]));
      if (!r) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { if (!is("R1", "R6")) return deny(); send("OK", r); return true; }
      if (!is("R6")) return deny();
      if (!m[2] && method === "PUT") {
        if (body.row_version !== undefined && body.row_version !== r.row_version) return fail("VERSION_CONFLICT");
        const next = { ...r, ...body, clean_rule_id: r.clean_rule_id, status: r.status };
        const errors = validateClean(next);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        Object.assign(r, next, { sample_ok: true, row_version: r.row_version + 1, updated_at: nowIso() });
        send("OK", r); return true;
      }
      if (!m[2] && method === "DELETE") {
        if (r.status === "ENABLED") return fail("STATE_CONFLICT", null, "启用中的规则须先停用再删除");
        store.cleanRules = store.cleanRules.filter((x) => x !== r);
        send("OK", { deleted: true }); return true;
      }
      if (m[2] === "enable" && method === "POST") {
        const chk = parseSample(r, r.sample);
        if (!chk.ok || !(r.field_map || []).some((x) => x.target === "log_time")) return fail("STATE_CONFLICT", null, "最近一次样例解析未成功或未映射日志时间，不能启用");
        r.status = "ENABLED"; r.row_version++; r.updated_at = nowIso();
        send("OK", { id: r.clean_rule_id, status: r.status, row_version: r.row_version }); return true;
      }
      if (m[2] === "disable" && method === "POST") {
        r.status = "DISABLED"; r.row_version++; r.updated_at = nowIso();
        send("OK", { id: r.clean_rule_id, status: r.status, row_version: r.row_version }); return true;
      }
    }

    if (p === "/api/v1/log/parse-failures" && method === "GET") { if (!is("R6")) return deny(); return sendPage(store.failures); }
    m = /^\/api\/v1\/log\/parse-failures\/([^/]+)\/(reprocess|ignore)$/.exec(p);
    if (m && method === "POST") {
      if (!is("R6")) return deny();
      const f = store.failures.find((x) => x.failure_id === decodeURIComponent(m[1]));
      if (!f) return fail("NOT_FOUND");
      if (f.status !== "PENDING") return fail("STATE_CONFLICT", null, "该记录已处理");
      f.status = m[2] === "reprocess" ? "REPROCESSED" : "IGNORED"; f.row_version++; f.updated_at = nowIso();
      send("OK", { id: f.failure_id, status: f.status, row_version: f.row_version }); return true;
    }
    if (p === "/api/v1/log/quarantine" && method === "GET") { if (!is("R6")) return deny(); return sendPage(store.quarantine); }
    m = /^\/api\/v1\/log\/quarantine\/([^/]+)\/reprocess$/.exec(p);
    if (m && method === "POST") {
      if (!is("R6")) return deny();
      if (!store.quarantine.some((x) => x.quarantine_id === decodeURIComponent(m[1]))) return fail("NOT_FOUND");
      return fail("QUARANTINE_LOCKED", null, "隔离区记录禁止重处理");
    }

    if (p === "/api/v1/log/mask-rules/preview" && method === "POST") {
      if (!is("R6")) return deny();
      const rule = body.rule || {};
      const sample = body.sample ?? {};
      const before = typeof sample === "object" && sample !== null ? clone(sample) : { value: sample };
      const after = clone(before);
      const field = rule.mask_field || "mobile";
      if (after[field] !== undefined) after[field] = applyAlgo(after[field], rule);
      else if (after.value !== undefined) after.value = applyAlgo(after.value, rule);
      send("OK", { before, after }); return true;
    }
    if (p === "/api/v1/log/mask-rules") {
      if (method === "GET") { if (!is("R1", "R6")) return deny(); return sendPage(store.maskRules); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        const errors = [];
        if (!isStr(body.mask_name)) errors.push({ code: "VALIDATION_FAILED", field: "mask_name", msg: "脱敏规则名称必填" });
        if (!Array.isArray(body.log_type) || !body.log_type.length || body.log_type.some((x) => !LOG_TYPES.includes(x))) errors.push({ code: "VALIDATION_FAILED", field: "log_type", msg: "日志类型不在允许范围内" });
        if (!["FIELD", "FULLTEXT"].includes(body.mask_mode)) errors.push({ code: "VALIDATION_FAILED", field: "mask_mode", msg: "脱敏方式不在允许范围内" });
        if (body.mask_mode === "FIELD" && !isStr(body.mask_field)) errors.push({ code: "VALIDATION_FAILED", field: "mask_field", msg: "指定字段方式须选择字段" });
        if (!ALGORITHMS.includes(body.algorithm)) errors.push({ code: "VALIDATION_FAILED", field: "algorithm", msg: "脱敏算法不在允许范围内" });
        if (!["INGEST", "QUERY"].includes(body.timing)) errors.push({ code: "VALIDATION_FAILED", field: "timing", msg: "生效时机不在允许范围内" });
        if (!["ACTIVE", "INACTIVE"].includes(body.status)) errors.push({ code: "VALIDATION_FAILED", field: "status", msg: "生效状态不在允许范围内" });
        if (!Number.isInteger(body.priority) || body.priority < 1 || body.priority > 999) errors.push({ code: "VALIDATION_FAILED", field: "priority", msg: "优先级须为 1–999" });
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.maskRules.some((r) => r.mask_name === body.mask_name.trim())) return fail("DUPLICATE_NAME");
        const r = { mask_no: "MS" + pad(++store.seq.mask, 6), mask_name: body.mask_name.trim(), log_type: body.log_type, mask_mode: body.mask_mode, mask_field: body.mask_field ?? null,
          algorithm: body.algorithm, algo_params: body.algo_params ?? {}, timing: body.timing, roles: body.roles ?? [], groups: body.groups ?? [], biz_ids: body.biz_ids ?? [],
          status: body.status, remark: body.remark ?? null, priority: body.priority, mask_version: 1, row_version: 1, updated_at: nowIso() };
        store.maskRules.push(r); store.maskSetVer++;
        send("OK", r); return true;
      }
    }
    m = /^\/api\/v1\/log\/mask-rules\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
    if (m) {
      const r = store.maskRules.find((x) => x.mask_no === decodeURIComponent(m[1]));
      if (!r) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { if (!is("R1", "R6")) return deny(); send("OK", r); return true; }
      if (!is("R6")) return deny();
      if (!m[2] && method === "PUT") {
        if (body.row_version !== undefined && body.row_version !== r.row_version) return fail("VERSION_CONFLICT");
        for (const k of ["mask_name", "log_type", "mask_mode", "mask_field", "algorithm", "algo_params", "timing", "roles", "groups", "biz_ids", "status", "remark", "priority"]) if (body[k] !== undefined) r[k] = body[k];
        r.mask_version++; r.row_version++; r.updated_at = nowIso(); store.maskSetVer++;
        send("OK", r); return true;
      }
      if (!m[2] && method === "DELETE") { store.maskRules = store.maskRules.filter((x) => x !== r); store.maskSetVer++; send("OK", { deleted: true }); return true; }
      if (m[2] && method === "POST") {
        r.status = m[2] === "enable" ? "ACTIVE" : "INACTIVE"; r.mask_version++; r.row_version++; r.updated_at = nowIso(); store.maskSetVer++;
        send("OK", { id: r.mask_no, status: r.status, mask_version: r.mask_version, row_version: r.row_version }); return true;
      }
    }
    if (p === "/api/v1/log/plain-access" && method === "GET") { if (!is("R1", "R6")) return deny(); return sendPage(store.plainAccess); }

    if (p === "/api/v1/log/storage/overview" && method === "GET") {
      if (!is("R1", "R6")) return deny();
      const n = store.logs.length;
      send("OK", { tiers: [
        { tier: "HOT", count: n, size_bytes: n * 512 }, { tier: "WARM", count: 0, size_bytes: 0 },
        { tier: "COLD", count: 0, size_bytes: 0 }, { tier: "ARCHIVE", count: 0, size_bytes: 0 }] });
      return true;
    }
    if (p === "/api/v1/log/clusters/test" && method === "POST") {
      if (!is("R6")) return deny();
      send("OK", { status: "NORMAL", latency_ms: 18 }); return true;
    }
    const simpleLists = [
      ["/api/v1/log/clusters", "clusters", "cluster_id", "cluster_name"],
      ["/api/v1/log/routes", "routes", "route_id", "route_name"],
      ["/api/v1/log/tier-rules", "tierRules", "tier_no", "rule_name"],
      ["/api/v1/log/archive-rules", "archiveRules", "archive_no", "rule_name"],
    ];
    for (const [base, key, pk, nameField] of simpleLists) {
      if (p === base) {
        if (method === "GET") { if (!is("R1", "R6")) return deny(); return sendPage(store[key]); }
        if (method === "POST") {
          if (!is("R6")) return deny();
          if (!isStr(body[nameField])) return verr(nameField, "名称必填");
          if (key === "archiveRules" && body.retain_days !== undefined && body.archive_after_days !== undefined && Number(body.retain_days) < Number(body.archive_after_days)) return verr("retain_days", "归档保留期不能短于归档前天数");
          const id = { clusters: "LC", routes: "LR", tierRules: "TR", archiveRules: "AR" }[key] + pad(store[key].length + 3, 6);
          const row = { ...body, [pk]: id, status: body.status ?? (key === "clusters" ? "NORMAL" : "ENABLED"), row_version: 1, updated_at: nowIso() };
          if (key === "clusters" && row.is_default === undefined) row.is_default = false;
          store[key].push(row);
          send("OK", row); return true;
        }
      }
      const mm = new RegExp("^" + base + "/([^/]+)(?:/(enable|disable|set-default))?$").exec(p);
      if (mm) {
        const row = store[key].find((x) => x[pk] === decodeURIComponent(mm[1]));
        if (!row) return fail("NOT_FOUND");
        if (!mm[2] && method === "GET") { if (!is("R1", "R6")) return deny(); send("OK", row); return true; }
        if (!is("R6")) return deny();
        if (!mm[2] && method === "PUT") { Object.assign(row, body, { [pk]: row[pk], row_version: row.row_version + 1, updated_at: nowIso() }); send("OK", row); return true; }
        if (!mm[2] && method === "DELETE") { store[key] = store[key].filter((x) => x !== row); send("OK", { deleted: true }); return true; }
        if (mm[2] && method === "POST") {
          if (mm[2] === "set-default") { store.clusters.forEach((c) => { c.is_default = c === row; }); }
          else row.status = mm[2] === "enable" ? "ENABLED" : "DISABLED";
          row.row_version++; row.updated_at = nowIso();
          send("OK", row); return true;
        }
      }
    }
    if (p === "/api/v1/log/storage-jobs") {
      if (method === "GET") { if (!is("R1", "R6")) return deny(); return sendPage(store.storageJobs); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        const job = { job_id: "SJ" + pad(++store.seq.job, 6), job_type: body.job_type || "TIER", processed: store.logs.length, duration_ms: 120, result: "SUCCESS", created_at: nowIso(), updated_at: nowIso() };
        store.storageJobs.unshift(job); send("OK", job); return true;
      }
    }
    if (p === "/api/v1/log/store-failures" && method === "GET") { if (!is("R6")) return deny(); return sendPage(store.storeFailures); }
    m = /^\/api\/v1\/log\/store-failures\/([^/]+)\/(retry|ignore)$/.exec(p);
    if (m && method === "POST") {
      if (!is("R6")) return deny();
      const f = store.storeFailures.find((x) => x.store_fail_id === decodeURIComponent(m[1]));
      if (!f) return fail("NOT_FOUND");
      if (f.status !== "PENDING") return fail("STATE_CONFLICT", null, "该记录已处理");
      f.retry_count++;
      f.status = m[2] === "retry" ? "RETRIED" : "IGNORED"; f.row_version++; f.updated_at = nowIso();
      send("OK", { id: f.store_fail_id, status: f.status }); return true;
    }

    const queryMask = (row, plainAccount) => {
      const out = { ...row };
      delete out.plain;
      const rules = store.maskRules.filter((x) => x.status === "ACTIVE" && x.timing === "QUERY" && x.log_type.includes(row.log_type));
      for (const mr of rules) {
        if (mr.mask_field === "account" && !plainAccount && out.account) out.account = applyAlgo(row.plain.account || row.account, mr);
      }
      if (out.mobile && !/\*/.test(String(out.mobile))) out.mobile = maskMobile(out.mobile);
      return out;
    };
    const filterLogs = (filter = {}, range = {}) => {
      let rows = store.logs;
      const f = filter || {};
      if (isStr(f.keyword)) { const k = f.keyword.trim().toLowerCase(); rows = rows.filter((r) => [r.content, r.account, r.plain.account, r.action, r.result, r.host_name, r.log_id].some((v) => String(v ?? "").toLowerCase().includes(k))); }
      if (isStr(f.level)) rows = rows.filter((r) => r.level === f.level);
      if (isStr(f.ci_id)) rows = rows.filter((r) => r.ci_id === f.ci_id);
      if (isStr(f.host)) rows = rows.filter((r) => r.ci_id === f.host || r.host_name === f.host);
      if (isStr(f.log_type)) rows = rows.filter((r) => r.log_type === f.log_type);
      if (isStr(f.account)) rows = rows.filter((r) => r.plain.account === f.account || r.account === f.account);
      if (range && isStr(range.from)) rows = rows.filter((r) => !r.log_time || r.log_time >= range.from);
      if (range && isStr(range.to)) rows = rows.filter((r) => !r.log_time || r.log_time <= range.to);
      return rows;
    };
    if (p === "/api/v1/logs/search" && method === "POST") {
      if (!is("R1", "R4", "R6")) return deny();
      if (body.filter !== undefined && (typeof body.filter !== "object" || body.filter === null)) return verr("filter", "条件格式不正确");
      const rows = filterLogs(body.filter, body.range);
      const pg = bodyPage(rows);
      if (pg.errors) return fail("VALIDATION_FAILED", pg.errors);
      const view = pg.rows.map((r) => queryMask(r, false));
      send("OK", { rows: view, items: view, total: pg.total, page: pg.page, page_size: pg.page_size, stat_cutoff: nowIso(), query_mask_set_ver: store.maskSetVer });
      return true;
    }
    if (p === "/api/v1/logs/aggregate" && method === "POST") {
      if (!is("R1", "R4", "R6")) return deny();
      const rows = filterLogs(body.filter, body.range);
      const agg = body.agg || {};
      const group = agg.group_by || "level";
      const buckets = new Map();
      for (const r of rows) {
        const key = group === "time" ? String(r.log_time).slice(0, 16) : String((group === "account" ? r.account : r[group]) ?? "");
        buckets.set(key, (buckets.get(key) || 0) + 1);
      }
      const out = [...buckets.entries()].sort((a, b) => (group === "time" ? (a[0] < b[0] ? -1 : 1) : b[1] - a[1])).map(([key, count]) => ({ key, count }));
      send("OK", { rows: out, buckets: out, total: rows.length, stat_cutoff: nowIso(), query_mask_set_ver: store.maskSetVer });
      return true;
    }
    m = /^\/api\/v1\/logs\/([^/]+)\/plain-access$/.exec(p);
    if (m && method === "POST") {
      if (!is("R1", "R6")) return deny();
      const row = store.logs.find((x) => x.log_id === decodeURIComponent(m[1]));
      if (!row) return fail("NOT_FOUND");
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (reason.length < 5 || reason.length > 200) return verr("reason", "查看理由须为 5–200 字");
      const now = Date.now();
      const rec = { access_id: "PA" + pad(++store.seq.access, 6), user_id: user.user_id, log_id: row.log_id, reason, granted_at: nowIso(), expire_at: new Date(now + 10 * 60000 + 8 * 3600000).toISOString().replace("Z", "+08:00"), created_at: nowIso(), expire_ms: now + 10 * 60000 };
      store.plainAccess.unshift(rec);
      send("OK", { access_id: rec.access_id, expire_at: rec.expire_at }); return true;
    }
    m = /^\/api\/v1\/logs\/([^/]+)$/.exec(p);
    if (m && method === "GET" && !["search", "aggregate", "export", "drill"].includes(m[1])) {
      if (!is("R1", "R4", "R6")) return deny();
      const row = store.logs.find((x) => x.log_id === decodeURIComponent(m[1]));
      if (!row) return fail("NOT_FOUND");
      const grant = store.plainAccess.find((a) => a.log_id === row.log_id && a.user_id === user.user_id && a.expire_ms > Date.now());
      const view = queryMask(row, !!grant);
      if (grant) view.account = row.plain.account;
      send("OK", { row: view, plain: !!grant }); return true;
    }

    const validateMon = (b) => {
      const errors = [];
      if (!isStr(b.mon_name)) errors.push({ code: "VALIDATION_FAILED", field: "mon_name", msg: "监控规则名称必填" });
      if (!LOG_TYPES.includes(b.log_type)) errors.push({ code: "VALIDATION_FAILED", field: "log_type", msg: "日志类型不在允许范围内" });
      if (!["KEYWORD", "METRIC"].includes(b.trigger_mode)) errors.push({ code: "VALIDATION_FAILED", field: "trigger_mode", msg: "触发方式不在允许范围内" });
      const c = b.condition;
      const hasCond = c && typeof c === "object" && Object.values(c).some((v) => v !== null && v !== undefined && v !== "");
      if (!hasCond) errors.push({ code: "COND_EMPTY", field: "condition", msg: "至少填写一项有效条件" });
      if (b.trigger_mode === "METRIC") {
        if (!["COUNT", "DISTINCT", "RATIO"].includes(b.aggregate)) errors.push({ code: "VALIDATION_FAILED", field: "aggregate", msg: "统计方式不在允许范围内" });
        if (![">", ">=", "<", "<=", "="].includes(b.operator)) errors.push({ code: "VALIDATION_FAILED", field: "operator", msg: "比较运算不在允许范围内" });
        if (typeof b.threshold !== "number" || b.threshold < 0) errors.push({ code: "VALIDATION_FAILED", field: "threshold", msg: "阈值须为非负数" });
        if (!Number.isInteger(b.window_sec) || b.window_sec < 60 || b.window_sec > 86400) errors.push({ code: "VALIDATION_FAILED", field: "window_sec", msg: "统计窗口须为 60–86400 秒" });
      }
      if (!LEVELS.includes(b.level)) errors.push({ code: "VALIDATION_FAILED", field: "level", msg: "告警级别不在允许范围内" });
      if (b.status !== undefined && !["ENABLED", "DISABLED"].includes(b.status)) errors.push({ code: "VALIDATION_FAILED", field: "status", msg: "规则状态不在允许范围内" });
      return errors;
    };
    if (p === "/api/v1/log/monitor-rules") {
      if (method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.monitorRules); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        const errors = validateMon(body);
        if (errors.length) return fail(errors.some((e) => e.code === "COND_EMPTY") ? "COND_EMPTY" : "VALIDATION_FAILED", errors);
        if (store.monitorRules.some((r) => r.mon_name === body.mon_name.trim())) return fail("DUPLICATE_NAME");
        const r = { mon_no: "LM" + pad(++store.seq.mon, 6), mon_name: body.mon_name.trim(), log_type: body.log_type, condition: body.condition, trigger_mode: body.trigger_mode,
          aggregate: body.aggregate ?? null, agg_field: body.agg_field ?? null, operator: body.operator ?? null, threshold: body.threshold ?? null, window_sec: body.window_sec ?? null,
          group_by: body.group_by ?? [], level: body.level, status: body.status ?? "DISABLED", remark: body.remark ?? null, silence_min: body.silence_min ?? 10, notify_to: body.notify_to ?? [],
          hits_24h: 0, row_version: 1, updated_at: nowIso() };
        store.monitorRules.push(r); send("OK", r); return true;
      }
    }
    m = /^\/api\/v1\/log\/monitor-rules\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
    if (m) {
      const r = store.monitorRules.find((x) => x.mon_no === decodeURIComponent(m[1]));
      if (!r) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { if (!is("R1", "R4", "R6")) return deny(); send("OK", r); return true; }
      if (!is("R6")) return deny();
      if (!m[2] && method === "PUT") {
        if (body.row_version !== undefined && body.row_version !== r.row_version) return fail("VERSION_CONFLICT");
        const next = { ...r, ...body };
        const errors = validateMon(next);
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        Object.assign(r, next, { mon_no: r.mon_no, row_version: r.row_version + 1, updated_at: nowIso() });
        send("OK", r); return true;
      }
      if (!m[2] && method === "DELETE") { store.monitorRules = store.monitorRules.filter((x) => x !== r); send("OK", { deleted: true }); return true; }
      if (m[2] && method === "POST") {
        r.status = m[2] === "enable" ? "ENABLED" : "DISABLED"; r.row_version++; r.updated_at = nowIso();
        send("OK", { id: r.mon_no, status: r.status, row_version: r.row_version }); return true;
      }
    }
    if (p === "/api/v1/log/alerts" && method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.alerts); }
    m = /^\/api\/v1\/alerts\/([^/]+)\/logs$/.exec(p);
    if (m && method === "GET") {
      if (!is("R1", "R4", "R6")) return deny();
      const a = store.alerts.find((x) => x.alert_id === decodeURIComponent(m[1]));
      if (!a) return fail("NOT_FOUND");
      const rows = store.logs.filter((x) => a.log_ids.includes(x.log_id) || (x.ci_id === a.ci_id && (a.group_key === "" || x.plain.account === a.group_key)));
      send("OK", { rows: rows.map((r) => queryMask(r, false)), total: rows.length }); return true;
    }

    if (p === "/api/v1/log/dashboards") {
      if (method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.dashboards); }
      if (method === "POST") {
        if (!is("R1", "R4", "R6")) return deny();
        if (!isStr(body.dashboard_name)) return verr("dashboard_name", "仪表盘名称必填");
        const d = { dashboard_id: "LD" + pad(++store.seq.dash, 6), dashboard_name: body.dashboard_name.trim(), owner_user_id: user.user_id, shared: !!body.shared, panels: Array.isArray(body.panels) ? body.panels : [], row_version: 1, updated_at: nowIso() };
        store.dashboards.push(d); send("OK", d); return true;
      }
    }
    m = /^\/api\/v1\/log\/dashboards\/([^/]+)(?:\/(query))?$/.exec(p);
    if (m) {
      const d = store.dashboards.find((x) => x.dashboard_id === decodeURIComponent(m[1]));
      if (!d) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { send("OK", d); return true; }
      if (m[2] === "query" && method === "POST") {
        const scoped = filterLogs({ log_type: "BASTION", ...(body.filter || {}) }, body.time_range && body.time_range.from ? body.time_range : {});
        const trendMap = new Map();
        for (const r of scoped) { const k = String(r.log_time).slice(0, 16); trendMap.set(k, (trendMap.get(k) || 0) + 1); }
        const levelMap = {};
        for (const r of scoped) { const k = r.level || ""; levelMap[k] = (levelMap[k] || 0) + 1; }
        const rankMap = {};
        for (const r of scoped) if (r.action === "login" && r.result === "failed") rankMap[r.plain.account] = (rankMap[r.plain.account] || 0) + 1;
        const panels = [
          { panel_id: "P1", title: "日志量趋势", value: scoped.length, series: [...trendMap.entries()].map(([time, count]) => ({ time, count })) },
          { panel_id: "P2", title: "级别分布", value: (levelMap.ERROR || 0) + (levelMap.FATAL || 0), series: Object.entries(levelMap).map(([level, count]) => ({ level, count })), error_count: (levelMap.ERROR || 0) + (levelMap.FATAL || 0) },
          { panel_id: "P3", title: "失败登录排行", value: Object.keys(rankMap).length, series: Object.entries(rankMap).sort((a, b) => b[1] - a[1]).map(([account, count]) => ({ account, count })) },
          { panel_id: "P4", title: "活动日志告警", value: store.alerts.filter((a) => a.recover_status === "FIRING").length, series: [] },
        ];
        send("OK", { stat_cutoff: nowIso(), panels, total: scoped.length, error_count: (levelMap.ERROR || 0) + (levelMap.FATAL || 0) });
        return true;
      }
      if (!m[2] && method === "PUT") { if (d.owner_user_id !== user.user_id && !is("R6")) return deny(); Object.assign(d, body, { dashboard_id: d.dashboard_id, row_version: d.row_version + 1, updated_at: nowIso() }); send("OK", d); return true; }
    }

    if (p === "/api/v1/log/cluster-rules") {
      if (method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.clusterRules); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        if (!isStr(body.rule_name)) return verr("rule_name", "规则名称必填");
        if (body.similarity !== undefined && (typeof body.similarity !== "number" || body.similarity < 0 || body.similarity > 1)) return fail("K_INVALID", [{ code: "K_INVALID", field: "similarity", msg: "相似度须在 0–1 之间" }]);
        if (body.min_samples != null && body.max_samples != null && body.min_samples > body.max_samples) return fail("K_INVALID", [{ code: "K_INVALID", field: "min_samples", msg: "最小样本数不能大于最大样本数" }]);
        const r = { cluster_rule_id: "CL" + pad(++store.seq.cluster, 6), rule_name: body.rule_name.trim(), log_type: body.log_type || "BASTION", algorithm: body.algorithm || "DRAIN",
          similarity: body.similarity ?? 0.4, min_samples: body.min_samples ?? 1, max_samples: body.max_samples ?? null, k: body.k ?? null, status: "ENABLED", row_version: 1, updated_at: nowIso() };
        store.clusterRules.push(r); send("OK", r); return true;
      }
    }
    m = /^\/api\/v1\/log\/cluster-rules\/([^/]+)(?:\/(runs))?$/.exec(p);
    if (m) {
      const r = store.clusterRules.find((x) => x.cluster_rule_id === decodeURIComponent(m[1]));
      if (!r) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { send("OK", r); return true; }
      if (m[2] === "runs" && method === "POST") {
        if (!is("R6")) return deny();
        const sim = body.overrides && body.overrides.similarity !== undefined ? body.overrides.similarity : r.similarity;
        if (typeof sim !== "number" || sim < 0 || sim > 1) return fail("K_INVALID", [{ code: "K_INVALID", field: "similarity", msg: "相似度须在 0–1 之间" }]);
        const counts = [110, 40, 20, 18, 12];
        const templates = ["session opened for user <*>", "command executed <*>", "file transferred <*>", "login failed for user <*>", "session closed for user <*>"];
        const total = counts.reduce((a, b) => a + b, 0);
        const run_id = "CRUN" + pad(++store.seq.run, 6);
        const groups = counts.map((count, i) => ({ group_id: run_id + "-G" + (i + 1), template: templates[i], count, ratio: Math.round((count / total) * 1000) / 10, sample: templates[i].replace("<*>", i === 3 ? "rank01" : "user" + (i + 1)), label: count === 18 ? "疑似异常" : null }));
        const run = { cluster_run_id: run_id, cluster_rule_id: r.cluster_rule_id, parent_run_id: null, user_id: user.user_id, saved: false, status: "SUCCESS", error_code: null,
          summary: { group_count: groups.length, total, scattered: 0, noise: 0 }, groups, row_version: 1, updated_at: nowIso() };
        store.clusterRuns.unshift(run);
        send("OK", { cluster_run_id: run_id, job_id: "JOB-" + run_id, status: "SUCCESS" }); return true;
      }
    }
    if (p === "/api/v1/log/cluster-runs" && method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.clusterRuns.map(({ groups, ...rest }) => rest)); }
    m = /^\/api\/v1\/log\/cluster-runs\/([^/]+)(?:\/(save))?$/.exec(p);
    if (m && m[1] !== "compare") {
      const run = store.clusterRuns.find((x) => x.cluster_run_id === decodeURIComponent(m[1]));
      if (!run) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { const { groups, ...rest } = run; send("OK", { run: rest, summary: run.summary, groups }); return true; }
      if (m[2] === "save" && method === "POST") { if (!is("R6")) return deny(); run.saved = true; run.row_version++; send("OK", { cluster_run_id: run.cluster_run_id, saved: true }); return true; }
    }
    m = /^\/api\/v1\/log\/cluster-groups\/([^/]+)\/to-monitor$/.exec(p);
    if (m && method === "POST") {
      if (!is("R6")) return deny();
      send("OK", { draft: { log_type: "BASTION", trigger_mode: "KEYWORD", condition: { type: "TEMPLATE_MATCH", template: "login failed for user <*>" }, window_sec: 300, threshold: 1, level: "MAJOR", status: "DISABLED" } });
      return true;
    }

    if (p === "/api/v1/llm/models") {
      if (method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.models); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        const errors = [];
        if (!isStr(body.model_id) || !/^[A-Za-z0-9._-]+$/.test(body.model_id)) errors.push({ code: "VALIDATION_FAILED", field: "model_id", msg: "模型 ID 只能包含字母、数字及 - _ ." });
        if (!isStr(body.model_name)) errors.push({ code: "VALIDATION_FAILED", field: "model_name", msg: "模型名称必填" });
        if (!["HOSTED", "PRIVATE"].includes(body.deploy_mode)) errors.push({ code: "VALIDATION_FAILED", field: "deploy_mode", msg: "集成方式不在允许范围内" });
        if (!["CHAT", "EMBED", "RERANK"].includes(body.model_type)) errors.push({ code: "VALIDATION_FAILED", field: "model_type", msg: "模型类型不在允许范围内" });
        if (!["OPENAI_COMPAT", "OLLAMA_NATIVE", "QIANFAN"].includes(body.adapter)) errors.push({ code: "VALIDATION_FAILED", field: "adapter", msg: "适配器不在允许范围内" });
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        if (store.models.some((x) => x.model_id === body.model_id)) return fail("DUPLICATE_NAME", [{ code: "DUPLICATE_NAME", field: "model_id", msg: "模型 ID 已存在" }]);
        const row = { model_id: body.model_id, model_name: body.model_name.trim(), deploy_mode: body.deploy_mode, space_scope: body.space_scope ?? ["SPACE-001"],
          user_scope: body.user_scope ?? { mode: "ALL", user_ids: [], group_ids: [] }, model_type: body.model_type, adapter: body.adapter, adapter_params: body.adapter_params ?? {},
          model_params: body.model_params ?? {}, max_data_level: body.deploy_mode === "HOSTED" ? "MASKED" : (body.max_data_level || "INTERNAL"), meter_mode: body.meter_mode || "NONE",
          meter_ref: body.meter_ref ?? null, standby_model_id: body.standby_model_id ?? null, api_secret_masked: "******", status: "UNAVAILABLE", avg_latency_ms: null, today_calls: 0, row_version: 1, updated_at: nowIso() };
        store.models.push(row); send("OK", row); return true;
      }
    }
    m = /^\/api\/v1\/llm\/models\/([^/]+)(?:\/(probe|enable|disable|trial))?$/.exec(p);
    if (m) {
      const row = store.models.find((x) => x.model_id === decodeURIComponent(m[1]));
      if (!row) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { send("OK", row); return true; }
      if (!is("R6")) return deny();
      if (!m[2] && method === "PUT") { Object.assign(row, body, { model_id: row.model_id, api_secret_masked: "******", row_version: row.row_version + 1, updated_at: nowIso() }); if (row.deploy_mode === "HOSTED") row.max_data_level = "MASKED"; send("OK", row); return true; }
      if (!m[2] && method === "DELETE") { store.models = store.models.filter((x) => x !== row); send("OK", { deleted: true }); return true; }
      if (m[2] === "probe" && method === "POST") { row.status = "AVAILABLE"; row.avg_latency_ms = 760; row.updated_at = nowIso(); send("OK", { status: "AVAILABLE", latency_ms: 760 }); return true; }
      if ((m[2] === "enable" || m[2] === "disable") && method === "POST") { row.status = m[2] === "enable" ? "AVAILABLE" : "DISABLED"; row.row_version++; send("OK", { id: row.model_id, status: row.status }); return true; }
      if (m[2] === "trial" && method === "POST") {
        if (!isStr(body.app_id)) return verr("app_id", "应用编码必填");
        const app = store.apps.find((a) => a.app_id === body.app_id);
        if (!app) return fail("NOT_FOUND");
        if (app.status !== "ENABLED") return fail("APP_DISABLED", null, "应用已停用");
        const grant = store.grants.find((g) => g.status === "ACTIVE" && g.app_id === app.app_id && (g.match_mode === "REGEX" ? new RegExp("^(?:" + g.model_pattern + ")$").test(row.model_name) : (g.model_ids || []).includes(row.model_id)) && (g.subject_type === "APP" || (g.user_ids || []).includes(user.user_id)));
        if (!grant) return fail("FORBIDDEN", null, "应用或用户未获得该模型授权");
        if (body.data_level !== undefined && body.data_level !== null && !["PUBLIC", "MASKED", "INTERNAL"].includes(body.data_level)) return fail("DATA_LEVEL_UNKNOWN", null, "数据级别无法识别");
        if (row.deploy_mode === "HOSTED" && body.declared_safe !== true) return fail("DATA_EGRESS_DENIED", null, "未声明为公开或已脱敏的内容不能发送到托管模型");
        row.today_calls++;
        send("OK", { call_id: "CALL-" + Date.now().toString(36), output: "试调用完成", usage: { prompt_tokens: 12, completion_tokens: 24 } }); return true;
      }
    }

    if (p === "/api/v1/apps") {
      if (method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.apps); }
      if (method === "POST") {
        if (!is("R1", "R6")) return deny();
        if (!isStr(body.app_name)) return verr("app_name", "应用名称必填");
        if (!isStr(body.owner_user_id)) return verr("owner_user_id", "负责人必填");
        const row = { app_id: "APP" + pad(++store.seq.app, 6), app_name: body.app_name.trim(), space_id: body.space_id || "SPACE-001", owner_user_id: body.owner_user_id, biz_id: body.biz_id ?? null,
          member_ids: [...new Set([body.owner_user_id, ...(body.member_ids || [])])], status: "ENABLED", row_version: 1, updated_at: nowIso() };
        store.apps.push(row); send("OK", row); return true;
      }
    }
    m = /^\/api\/v1\/apps\/([^/]+)(?:\/(enable|disable|credentials))?$/.exec(p);
    if (m) {
      const app = store.apps.find((a) => a.app_id === decodeURIComponent(m[1]));
      if (!app) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { send("OK", app); return true; }
      if (m[2] === "credentials" && method === "GET") {
        if (!is("R1", "R6")) return deny();
        const items = store.credentials.filter((c) => c.app_id === app.app_id);
        send("OK", { items, total: items.length });
        return true;
      }
      if (!is("R6")) return deny();
      if ((m[2] === "enable" || m[2] === "disable") && method === "POST") { app.status = m[2] === "enable" ? "ENABLED" : "DISABLED"; app.row_version++; send("OK", { id: app.app_id, status: app.status }); return true; }
      if (m[2] === "credentials" && method === "POST") {
        store.credentials.filter((c) => c.app_id === app.app_id && c.status === "ACTIVE").forEach((c) => { c.status = "REVOKED"; });
        const secret = "sk-" + crypto.randomBytes(12).toString("hex");
        const cred = { credential_id: "CRED" + pad(++store.seq.cred, 6), app_id: app.app_id, secret_masked: secret.slice(0, 5) + "******", status: "ACTIVE", created_at: nowIso() };
        store.credentials.push(cred);
        send("OK", { id: cred.credential_id, credential_id: cred.credential_id, secret }); return true;
      }
    }
    m = /^\/api\/v1\/credentials\/([^/]+)\/revoke$/.exec(p);
    if (m && method === "POST") {
      if (!is("R6")) return deny();
      const c = store.credentials.find((x) => x.credential_id === decodeURIComponent(m[1]));
      if (!c) return fail("NOT_FOUND");
      c.status = "REVOKED"; send("OK", { id: c.credential_id, status: c.status }); return true;
    }

    if (p === "/api/v1/llm/grants") {
      if (method === "GET") { if (!is("R1", "R6")) return deny(); return sendPage(store.grants); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        const errors = [];
        if (!["APP", "APP_USER"].includes(body.subject_type)) errors.push({ code: "VALIDATION_FAILED", field: "subject_type", msg: "授权对象类型不在允许范围内" });
        if (!store.apps.some((a) => a.app_id === body.app_id)) errors.push({ code: "VALIDATION_FAILED", field: "app_id", msg: "应用不存在" });
        if (body.subject_type === "APP_USER" && (!Array.isArray(body.user_ids) || !body.user_ids.length)) errors.push({ code: "VALIDATION_FAILED", field: "user_ids", msg: "App+User 授权须选择用户" });
        if (!["LIST", "REGEX"].includes(body.match_mode)) errors.push({ code: "VALIDATION_FAILED", field: "match_mode", msg: "模型匹配方式不在允许范围内" });
        let matched = [];
        if (body.match_mode === "LIST") {
          if (!Array.isArray(body.model_ids) || !body.model_ids.length) errors.push({ code: "VALIDATION_FAILED", field: "model_ids", msg: "须选择授权模型" });
          else matched = store.models.filter((x) => body.model_ids.includes(x.model_id));
        } else if (body.match_mode === "REGEX") {
          try { const re = new RegExp("^(?:" + body.model_pattern + ")$"); matched = store.models.filter((x) => re.test(x.model_name)); } catch { errors.push({ code: "VALIDATION_FAILED", field: "model_pattern", msg: "正则表达式不合法" }); }
          if (!errors.some((e) => e.field === "model_pattern") && !matched.length) errors.push({ code: "VALIDATION_FAILED", field: "model_pattern", msg: "正则未匹配到任何模型" });
        }
        if (!isStr(body.expire_at)) errors.push({ code: "VALIDATION_FAILED", field: "expire_at", msg: "有效期必填" });
        if (errors.length) return fail("VALIDATION_FAILED", errors);
        const row = { grant_id: "GR" + pad(++store.seq.grant, 6), subject_type: body.subject_type, app_id: body.app_id, user_ids: body.user_ids ?? [],
          auth_mode: body.auth_mode || (body.subject_type === "APP" ? "APP_SECRET" : "APP_SECRET_TOKEN"), match_mode: body.match_mode, model_ids: body.model_ids ?? matched.map((x) => x.model_id),
          model_pattern: body.model_pattern ?? null, expire_at: body.expire_at, status: "ACTIVE", created_by: user.user_id, matched_count: matched.length, row_version: 1, updated_at: nowIso() };
        let issued = null;
        if (!store.credentials.some((c) => c.app_id === body.app_id && c.status === "ACTIVE")) {
          const secret = "sk-" + crypto.randomBytes(12).toString("hex");
          const cred = { credential_id: "CRED" + pad(++store.seq.cred, 6), app_id: body.app_id, secret_masked: secret.slice(0, 5) + "******", status: "ACTIVE", created_at: nowIso() };
          store.credentials.push(cred);
          issued = { credential_id: cred.credential_id, secret };
        }
        store.grants.push(row);
        send("OK", { ...row, issued_credential: issued }); return true;
      }
    }
    m = /^\/api\/v1\/llm\/grants\/([^/]+)(?:\/(revoke))?$/.exec(p);
    if (m) {
      const g = store.grants.find((x) => x.grant_id === decodeURIComponent(m[1]));
      if (!g) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { if (!is("R1", "R6")) return deny(); send("OK", g); return true; }
      if (m[2] === "revoke" && method === "POST") { if (!is("R6")) return deny(); g.status = "REVOKED"; g.row_version++; g.updated_at = nowIso(); send("OK", { id: g.grant_id, status: g.status }); return true; }
    }

    if (p === "/api/v1/llm/rate-policies") {
      if (method === "GET") { if (!is("R1", "R6")) return deny(); return sendPage(store.ratePolicies); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        if (!isStr(body.policy_name)) return verr("policy_name", "策略名称必填");
        if (!["RPS", "TXN_TPS", "TOKEN_RATE", "TPM"].includes(body.dimension)) return verr("dimension", "限流维度不在允许范围内");
        if (!(Number(body.limit_value) > 0)) return verr("limit_value", "限制值须大于 0");
        const row = { policy_id: "QP" + pad(++store.seq.rate, 6), policy_name: body.policy_name.trim(), app_id: body.app_id ?? null, dimension: body.dimension, limit_value: Number(body.limit_value),
          quota: body.quota ?? null, action: body.action || "REJECT", status: "ENABLED", row_version: 1, updated_at: nowIso() };
        store.ratePolicies.push(row); send("OK", row); return true;
      }
    }
    m = /^\/api\/v1\/llm\/rate-policies\/([^/]+)(?:\/(enable|disable))?$/.exec(p);
    if (m) {
      const row = store.ratePolicies.find((x) => x.policy_id === decodeURIComponent(m[1]));
      if (!row) return fail("NOT_FOUND");
      if (!is("R6")) return deny();
      if (!m[2] && method === "PUT") { Object.assign(row, body, { policy_id: row.policy_id, row_version: row.row_version + 1, updated_at: nowIso() }); send("OK", row); return true; }
      if (!m[2] && method === "DELETE") { store.ratePolicies = store.ratePolicies.filter((x) => x !== row); send("OK", { deleted: true }); return true; }
      if (m[2] && method === "POST") { row.status = m[2] === "enable" ? "ENABLED" : "DISABLED"; send("OK", { id: row.policy_id, status: row.status }); return true; }
    }

    if (p === "/api/v1/kb") {
      if (method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.kbs.map((k) => ({ ...k, doc_count: store.docs.filter((d) => d.kb_id === k.kb_id).length }))); }
      if (method === "POST") {
        if (!is("R6")) return deny();
        if (!isStr(body.kb_name)) return verr("kb_name", "知识库名称必填");
        if (store.kbs.some((k) => k.kb_name === body.kb_name.trim())) return fail("DUPLICATE_NAME");
        const row = { kb_id: "KB" + pad(++store.seq.kb, 6), kb_name: body.kb_name.trim(), description: body.description ?? null, process_mode: body.process_mode || "HEADING",
          chunk_size: body.chunk_size ?? 500, overlap: body.overlap ?? 50, visibility: body.visibility ?? { mode: "PRIVATE", group_ids: [], space_ids: [] }, embed_model: body.embed_model ?? null,
          app_id: body.app_id ?? null, data_level: body.data_level || "INTERNAL", row_version: 1, updated_at: nowIso() };
        store.kbs.push(row); send("OK", row); return true;
      }
    }
    if (p === "/api/v1/kb/search" && method === "POST") {
      if (!is("R1", "R4", "R6")) return deny();
      if (!Array.isArray(body.kb_ids) || !body.kb_ids.length) return verr("kb_ids", "须选择知识库");
      if (!isStr(body.query)) return verr("query", "查询语句必填");
      const visible = body.kb_ids.filter((id) => { const k = store.kbs.find((x) => x.kb_id === id); return k && (k.visibility.mode !== "PRIVATE" || is("R6")); });
      const qtext = body.query.trim();
      const hits = store.chunks.filter((c) => visible.includes(c.kb_id) && c.content.includes(qtext)).slice(0, body.top_k || 10)
        .map((c) => ({ chunk_id: c.chunk_id, content: c.content, source: c.source, score: 0.92 }));
      send("OK", { hits, total: hits.length }); return true;
    }
    m = /^\/api\/v1\/kb\/([^/]+)(?:\/(docs))?$/.exec(p);
    if (m && m[1] !== "docs" && m[1] !== "search") {
      const kb = store.kbs.find((k) => k.kb_id === decodeURIComponent(m[1]));
      if (!kb) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { send("OK", { ...kb, doc_count: store.docs.filter((d) => d.kb_id === kb.kb_id).length }); return true; }
      if (m[2] === "docs" && method === "GET") { const items = store.docs.filter((d) => d.kb_id === kb.kb_id); send("OK", { items, total: items.length, page: 1, page_size: 20 }); return true; }
      if (!is("R6")) return deny();
      if (m[2] === "docs" && method === "POST") {
        if (!isStr(body.title)) return verr("title", "标题必填");
        if (!isStr(body.text)) return verr("text", "文档内容必填");
        const doc = addDoc(store, kb.kb_id, body.title.trim(), body.text);
        doc.updated_at = nowIso();
        send("OK", { doc_id: doc.doc_id, status: "READY", job_id: "JOB-" + doc.doc_id, chunk_count: doc.chunk_count }); return true;
      }
      if (!m[2] && method === "DELETE") { store.kbs = store.kbs.filter((k) => k !== kb); send("OK", { deleted: true }); return true; }
    }
    m = /^\/api\/v1\/kb\/docs\/([^/]+)(?:\/(chunks|retry))?$/.exec(p);
    if (m) {
      const doc = store.docs.find((d) => d.doc_id === decodeURIComponent(m[1]));
      if (!doc) return fail("NOT_FOUND");
      if (m[2] === "chunks" && method === "GET") { const items = store.chunks.filter((c) => c.doc_id === doc.doc_id); send("OK", { items, total: items.length }); return true; }
      if (!is("R6")) return deny();
      if (!m[2] && method === "DELETE") { store.docs = store.docs.filter((d) => d !== doc); store.chunks = store.chunks.filter((c) => c.doc_id !== doc.doc_id); send("OK", { deleted: true }); return true; }
      if (m[2] === "retry" && method === "POST") { doc.status = "READY"; send("OK", { doc_id: doc.doc_id, status: doc.status }); return true; }
    }

    if (p === "/api/v1/agent-templates" && method === "GET") {
      if (!is("R6")) return deny();
      send("OK", { templates: [{ template_id: "TPL-ALERT", template_name: "告警研判模板", source_files: "manifest.json\nprompt: 根据日志告警、知识片段和只读工具结果给出研判结论。\nmain.py: def run(ctx):\n    return ctx.conclude()" }],
        tools: [{ tool_id: "log_query", tool_name: "查日志" }, { tool_id: "cmdb_query", tool_name: "查 CMDB" }, { tool_id: "person_status", tool_name: "查人员在场状态" }, { tool_id: "alert_query", tool_name: "查告警" }] });
      return true;
    }
    const sourceText = (v) => (typeof v === "string" ? v : JSON.stringify(v ?? ""));
    const checkSource = (v, tools) => {
      const s = sourceText(v);
      if (!s.trim()) return "插件代码与配置必填";
      if (/open\(|subprocess|os\.system|shutdown|delete_host/i.test(s)) return "插件只能调用登记过的只读工具";
      if (Array.isArray(tools) && tools.some((t) => !READONLY_TOOLS.includes(t))) return "插件只能调用登记过的只读工具";
      return null;
    };
    if (p === "/api/v1/agents") {
      if (method === "GET") {
        if (!is("R1", "R4", "R6")) return deny();
        let list = store.agents.map((a) => ({ plugin_key: a.plugin_key, plugin_name: a.plugin_name, versions: a.versions.map(({ source_files, ...v }) => v), last_run: store.agentRuns.find((r) => r.plugin_key === a.plugin_key) ? { run_id: store.agentRuns.find((r) => r.plugin_key === a.plugin_key).run_id } : null }));
        if (is("R4") && !is("R1", "R6")) list = list.map((a) => ({ ...a, versions: a.versions.filter((v) => v.status === "PUBLISHED") })).filter((a) => a.versions.length);
        return sendPage(list);
      }
      if (method === "POST") {
        if (!is("R6")) return deny();
        if (!isStr(body.plugin_key) || !isStr(body.plugin_name)) return verr("plugin_key", "插件名称与标识必填");
        if (store.agents.some((a) => a.plugin_key === body.plugin_key)) return fail("DUPLICATE_NAME");
        const bad = checkSource(body.source_files, body.tool_ids);
        if (bad) return verr("source_files", bad);
        if (!store.apps.some((a) => a.app_id === body.app_id)) return verr("app_id", "调用应用不存在");
        if (!store.models.some((x) => x.model_id === body.model_id)) return verr("model_id", "使用模型不存在");
        const ver = String(body.plugin_version || "1.0.0");
        store.agents.push({ plugin_key: body.plugin_key, plugin_name: body.plugin_name, versions: [{ plugin_version: ver, status: "DRAFT", source_files: body.source_files, dev_mode: body.dev_mode || "TEMPLATE",
          app_id: body.app_id, model_id: body.model_id, kb_ids: body.kb_ids ?? [], tool_ids: body.tool_ids ?? [], debugged: false, row_version: 1, updated_at: nowIso() }] });
        send("OK", { plugin_key: body.plugin_key, plugin_version: ver, status: "DRAFT" }); return true;
      }
    }
    m = /^\/api\/v1\/agents\/([^/]+)\/versions(?:\/([^/]+)(?:\/(publish|offline|download|runs))?)?$/.exec(p);
    if (m) {
      const agent = store.agents.find((a) => a.plugin_key === decodeURIComponent(m[1]));
      if (!agent) return fail("NOT_FOUND");
      if (!m[2] && method === "POST") {
        if (!is("R6")) return deny();
        const base = agent.versions.find((v) => v.plugin_version === body.from_version) || agent.versions[agent.versions.length - 1];
        const ver = String(body.plugin_version || "1.0." + agent.versions.length);
        agent.versions.push({ ...clone(base), plugin_version: ver, status: "DRAFT", debugged: false, row_version: 1, updated_at: nowIso() });
        send("OK", { plugin_key: agent.plugin_key, plugin_version: ver, status: "DRAFT" }); return true;
      }
      const v = agent.versions.find((x) => x.plugin_version === decodeURIComponent(m[2] || ""));
      if (!v) return fail("NOT_FOUND");
      if (!m[3] && method === "GET") { if (!is("R6") && v.status !== "PUBLISHED") return deny(); send("OK", { plugin_key: agent.plugin_key, plugin_name: agent.plugin_name, ...v }); return true; }
      if (!m[3] && method === "PUT") {
        if (!is("R6")) return deny();
        if (v.status !== "DRAFT") return fail("STATE_CONFLICT", null, "仅草稿版本可修改");
        if (body.row_version !== undefined && body.row_version !== v.row_version) return fail("VERSION_CONFLICT");
        const bad = checkSource(body.source_files ?? v.source_files, body.tool_ids ?? v.tool_ids);
        if (bad) return verr("source_files", bad);
        for (const k of ["source_files", "app_id", "model_id", "kb_ids", "tool_ids"]) if (body[k] !== undefined) v[k] = body[k];
        v.debugged = false; v.row_version++; v.updated_at = nowIso();
        send("OK", { id: agent.plugin_key, status: v.status, row_version: v.row_version }); return true;
      }
      if (m[3] === "publish" && method === "POST") {
        if (!is("R6")) return deny();
        if (v.status !== "DRAFT") return fail("STATE_CONFLICT", null, "仅草稿版本可发布");
        if (!v.debugged) return fail("STATE_CONFLICT", null, "发布前须调试运行成功");
        agent.versions.forEach((x) => { if (x.status === "PUBLISHED") x.status = "OFFLINE"; });
        v.status = "PUBLISHED"; v.row_version++; v.updated_at = nowIso();
        send("OK", { id: agent.plugin_key, status: v.status, row_version: v.row_version }); return true;
      }
      if (m[3] === "offline" && method === "POST") {
        if (!is("R6")) return deny();
        v.status = "OFFLINE"; v.row_version++; send("OK", { id: agent.plugin_key, status: v.status, row_version: v.row_version }); return true;
      }
      if (m[3] === "download" && method === "GET") {
        if (!is("R6")) return deny();
        const files = [
          ["manifest.json", JSON.stringify({ plugin_key: agent.plugin_key, plugin_version: v.plugin_version, app_id: v.app_id, model_id: v.model_id, api_secret: "${APP_SECRET}" }, null, 2)],
          ["prompt.txt", "根据日志告警、知识片段和只读工具结果给出研判结论。"],
          ["main.py", sourceText(v.source_files)],
        ];
        const zip = makeZip(files);
        send("OK", { filename: agent.plugin_key + "-" + v.plugin_version + ".zip", size: zip.length, content_base64: zip.toString("base64"), files: files.map((f) => f[0]) });
        return true;
      }
      if (m[3] === "runs" && method === "POST") {
        if (!is("R4", "R6")) return deny();
        if (v.status === "DRAFT" && !is("R6")) return deny();
        if (v.status === "OFFLINE") return fail("STATE_CONFLICT", null, "已下线版本不能运行");
        if (!body.alert_id && !isStr(body.logs)) return verr("alert_id", "须选择告警或填写日志");
        const model = store.models.find((x) => x.model_id === v.model_id);
        if (model && model.deploy_mode === "HOSTED" && body.declared_safe !== true) return fail("DATA_EGRESS_DENIED", null, "未声明为公开或已脱敏的内容不能发送到托管模型");
        if (body.tool_args_invalid === true) return fail("TOOL_ARGS_INVALID", null, "工具参数不合法");
        const run_id = "RUN" + pad(++store.seq.run, 6);
        const chunks = store.chunks.filter((c) => (v.kb_ids || []).includes(c.kb_id)).slice(0, 2);
        const trace = [
          { step: "鉴权预检", status: "SUCCESS" }, { step: "限流预检", status: "SUCCESS" },
          { step: "知识检索", status: "SUCCESS", hits: chunks.length }, { step: "只读工具", status: "SUCCESS", tools: v.tool_ids },
          { step: "外发校验与模型输出", status: "SUCCESS" }, { step: "研判结论", status: "SUCCESS" },
        ];
        const run = { run_id, plugin_key: agent.plugin_key, plugin_version: v.plugin_version, app_id: v.app_id, user_id: user.user_id, alert_id: body.alert_id ?? null, model_id: v.model_id,
          chunk_ids: chunks.map((c) => c.chunk_id), trace, conclusion: { risk: "高", summary: "命中高危命令处置规范，建议核对变更单并通知主机责任人。", advice: "确认告警后转事件工单。" },
          latency_ms: 1380, status: "SUCCESS", error_code: null, mode: v.status === "DRAFT" ? "DEBUG" : "RUN", feedback: null, row_version: 1, updated_at: nowIso() };
        store.agentRuns.unshift(run);
        if (v.status === "DRAFT") v.debugged = true;
        send("OK", { run_id, job_id: "JOB-" + run_id, status: "SUCCESS" }); return true;
      }
    }
    if (p === "/api/v1/agent-runs" && method === "GET") { if (!is("R1", "R4", "R6")) return deny(); return sendPage(store.agentRuns); }
    m = /^\/api\/v1\/agent-runs\/([^/]+)(?:\/(feedback))?$/.exec(p);
    if (m) {
      const run = store.agentRuns.find((r) => r.run_id === decodeURIComponent(m[1]));
      if (!run) return fail("NOT_FOUND");
      if (!m[2] && method === "GET") { send("OK", run); return true; }
      if (m[2] === "feedback" && method === "POST") {
        if (!is("R4", "R6")) return deny();
        run.feedback = { adopted: body.adopted !== false, note: body.note ?? "", user_id: user.user_id, created_at: nowIso() };
        send("OK", { run_id: run.run_id, feedback: run.feedback }); return true;
      }
    }
    return false;
  };
}

function makeZip(files) {
  const crcTable = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBuf = Buffer.from(name, "utf8");
    const data = Buffer.from(content, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
