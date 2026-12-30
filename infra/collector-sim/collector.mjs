// 独立采集端：API-M06-027、API-M06-028、API-M06-037；设计文档 5.5.8。
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

export const DEFAULT_HOSTS = [
  'HOST000001', 'HOST000002', 'HOST000003',
  'HOST000004', 'HOST000005', 'HOST000006', 'HOST000007',
  ...Array.from({ length: 12 }, (_, i) => 'HOST' + String(101 + i).padStart(6, '0')),
];
const isDemoHost = (host) => /^HOST0001(?:0[1-9]|1[0-2])$/.test(host);
const BASE_TEMP = 60;
const round = (n) => Math.round(n * 100) / 100;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function formatTime(ms = Date.now()) {
  return new Date(ms + 8 * 3600 * 1000).toISOString().replace('Z', '+08:00');
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const invalid = (message) => new HttpError(422, 'VALIDATION_FAILED', message);

function integer(value, name, min, max) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(name + ' 取值无效');
  return n;
}

function cpuTotals(cpus) {
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    for (const v of Object.values(cpu.times)) total += v;
  }
  return { idle, total };
}

export function createSystemSampler(system = os) {
  let previous = cpuTotals(system.cpus());
  return function sample() {
    const cpus = system.cpus();
    const current = cpuTotals(cpus);
    const totalDelta = current.total - previous.total;
    const idleDelta = current.idle - previous.idle;
    previous = current;
    const cpu = totalDelta > 0 ? Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100)) : 0;
    const memTotal = system.totalmem();
    const memFree = system.freemem();
    const load = system.loadavg();
    return {
      cpu_util: round(cpu),
      mem_util: memTotal > 0 ? round(((memTotal - memFree) / memTotal) * 100) : 0,
      mem_total_bytes: memTotal,
      mem_free_bytes: memFree,
      cpu_count: cpus.length,
      load_avg: { '1m': round(load[0]), '5m': round(load[1]), '15m': round(load[2]) },
      uptime: Math.floor(system.uptime()),
    };
  };
}

export function resolveTarget(target) {
  const url = new URL(target);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('上报地址必须为 HTTP 或 HTTPS');
  if (url.username || url.password) throw new Error('上报地址不得包含凭据');
  if (['', '/', '/api/v1', '/api/v1/'].includes(url.pathname)) url.pathname = '/api/v1/ingest/metrics';
  return url;
}

const CARD_RAW = ['sim_card_temp', 'sim_card_util', 'sim_card_mem', 'sim_card_power'];
const CARD_DEFAULT = CARD_RAW.map((m) => ({ raw_metric: m, metric_code: m }));
const HOST_DEFAULT = [
  { raw_metric: 'cpu_usage', metric_code: 'cpu_util' },
  { raw_metric: 'mem_usage', metric_code: 'mem_util' },
];
const BUILTIN_PLUGINS = {
  PLG000001: HOST_DEFAULT,
  PLG000002: ['temp', 'util', 'mem', 'power'].map((s) => ({ raw_metric: 'card_' + s, metric_code: 'accel_' + s })),
  PLG000003: HOST_DEFAULT,
  PLG000005: [{ raw_metric: 'sim_card_util', metric_code: 'accel_util' }],
};
const CARD_METRICS = new Set([
  ...CARD_RAW,
  ...['card_', 'accel_'].flatMap((p) => ['temp', 'util', 'mem', 'power'].map((s) => p + s)),
]);
const HOST_METRICS = new Set(['cpu_usage', 'cpu_util', 'mem_usage', 'mem_util', 'uptime', 'load_avg_1m', 'load_avg_5m', 'load_avg_15m']);

function normalizeTask(item, host, hosts) {
  if (!isObject(item)) throw new Error('采集任务格式无效');
  const ci = item.ci_id ?? host;
  if (!hosts.includes(ci)) throw new Error('采集任务主机不在采集范围内');
  if (typeof item.task_id !== 'string' || !item.task_id) throw new Error('采集任务缺少 task_id');
  const params = isObject(item.params) ? item.params : {};
  const model = item.obj_model ?? params.obj_model;
  const mapping = item.metric_map ?? params.metric_map ?? BUILTIN_PLUGINS[item.plugin_id]
    ?? (model === 'HOST' ? HOST_DEFAULT : CARD_DEFAULT);
  if (!Array.isArray(mapping) || mapping.length === 0) throw new Error('指标映射为空或格式无效');
  const seen = new Set();
  const metricMap = mapping.map((m) => {
    if (!isObject(m) || typeof m.raw_metric !== 'string' || typeof m.metric_code !== 'string' || !m.metric_code) {
      throw new Error('指标映射格式无效');
    }
    const isHost = HOST_METRICS.has(m.raw_metric);
    if (!isHost && !CARD_METRICS.has(m.raw_metric)) throw new Error('不支持的原始指标：' + m.raw_metric);
    if ((model === 'HOST' && !isHost) || (model === 'CARD' && isHost)) throw new Error('指标与任务对象模型不符');
    if (seen.has(m.metric_code)) throw new Error('指标映射重复：' + m.metric_code);
    seen.add(m.metric_code);
    return { raw_metric: m.raw_metric, metric_code: m.metric_code };
  });
  return {
    task_id: item.task_id,
    ci_id: ci,
    dispatch_batch: integer(item.dispatch_batch, 'dispatch_batch', 0, 2147483647),
    interval_sec: item.interval_sec == null ? null : integer(item.interval_sec, 'interval_sec', 1, 3600),
    plugin_id: item.plugin_id ?? null,
    plugin_version: item.plugin_version ?? null,
    metric_map: metricMap,
    last_sent_at: null,
  };
}

const taskKey = (taskId, ci) => JSON.stringify([taskId, ci]);
const transient = (status) => status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
const ok = (r) => r.status >= 200 && r.status < 300 && (!r.json?.code || r.json.code === 'OK');
const describe = (r) => r.error || ('HTTP ' + r.status + (r.json?.code ? ' ' + r.json.code : ''));

export function createCollector(options = {}) {
  const target = resolveTarget(options.target ?? 'http://127.0.0.1:8080');
  const intervalMs = integer(options.intervalMs ?? 2000, 'INTERVAL_MS', 10, 3600000);
  const controlPort = integer(options.controlPort ?? 8095, 'CONTROL_PORT', 0, 65535);
  const controlHost = options.controlHost ?? '127.0.0.1';
  const mode = options.mode ?? 'direct';
  if (!['direct', 'dispatch'].includes(mode)) throw new Error('COLLECTOR_MODE 必须为 direct 或 dispatch');
  const hosts = options.hosts ?? DEFAULT_HOSTS;
  if (!Array.isArray(hosts) || !hosts.length || hosts.some((h) => typeof h !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(h))) {
    throw new Error('COLLECTOR_HOSTS 取值无效');
  }
  const hostIds = [...new Set(hosts)];
  const inventory = new Map(hostIds.map(host => [host, options.cards?.[host] ?? (options.cmdbInventory ? [] :
    Array.from({ length: isDemoHost(host) ? 8 : 4 }, (_, i) => ({ slot_no: i + 1, card_id: host + '-' + (i + 1) })))]));
  let inventoryAt = 0;
  const slots = host => inventory.get(host).map(card => card.slot_no);
  function temperature(host, slot, now = Date.now()) {
    const key = host + ':' + slot;
    const ramp = ramps.get(key);
    if (ramp) {
      const progress = Math.max(0, Math.min(1, (now - ramp.startMs) / ramp.durationMs));
      if (progress < 1) return round(ramp.from + (ramp.to - ramp.from) * progress);
      ramps.delete(key);
      if (ramp.to === BASE_TEMP) overrides.delete(key);
      else overrides.set(key, ramp.to);
    }
    return overrides.get(key) ??
      (isDemoHost(host) ? round(58 + slot + Math.sin(sequence / 4 + slot)) : BASE_TEMP);
  }
  async function refreshInventory() {
    if (!options.cmdbInventory || Date.now() - inventoryAt < 30000) return;
    const rows = await Promise.all(hostIds.map(async host => {
      const url = new URL('/api/v1/cmdb/cis/' + encodeURIComponent(host), target);
      const response = await request(url);
      const cards = response.json?.data?.cards;
      if (!ok(response) || !Array.isArray(cards)) throw new Error('无法读取主机卡槽 ' + host);
      const registered = cards.filter(c => Number.isInteger(c.slot_no) && c.slot_no >= 1 && c.slot_no <= 8 && c.card_id);
      return [host, registered.sort((a,b) => a.slot_no - b.slot_no)];
    }));
    for (const [host, cards] of rows) inventory.set(host, cards);
    inventoryAt = Date.now();
  }
  const timeoutMs = integer(options.timeoutMs ?? 3000, 'COLLECTOR_TIMEOUT_MS', 10, 4500);
  const retryBaseMs = integer(options.retryBaseMs ?? 1000, 'COLLECTOR_RETRY_BASE_MS', 1, 60000);
  const retryMaxMs = Math.max(retryBaseMs, integer(options.retryMaxMs ?? 30000, 'COLLECTOR_RETRY_MAX_MS', 1, 300000));
  const maxRetries = integer(options.maxRetries ?? 3, 'COLLECTOR_MAX_RETRIES', 0, 100);
  const token = options.token ?? '';
  const directTaskId = options.taskId ?? 'TASK-COLLECTOR-SIM';
  const directBatch = integer(options.dispatchBatch ?? 1, 'COLLECTOR_DISPATCH_BATCH', 0, 2147483647);
  const sample = createSystemSampler(options.os ?? os);
  const log = options.log ?? (() => {});
  const stateFile = options.stateFile || null;
  const collectorId = randomUUID();

  if (mode === 'dispatch' && !target.pathname.endsWith('/ingest/metrics')) {
    throw new Error('dispatch 模式的上报地址须为基础地址或 /api/v1/ingest/metrics');
  }

  let epoch = integer(options.resetEpoch ?? 1, 'COLLECTOR_RESET_EPOCH', 0, 2147483647);
  let running = false;
  let paused = false;
  let stopping = false;
  let reported = 0;
  let sequence = 0;
  let failures = 0;
  let consecutiveFailures = 0;
  let discarded = 0;
  let lastError = null;
  let lastReportAt = null;
  let nextAttemptAt = 0;
  let timer = null;
  let inflight = null;
  let pending = [];
  let tasks = new Map();
  let ackRequests = new Map();
  const overrides = new Map();
  const ramps = new Map();
  const configuredTasks = (options.tasks ?? []).map((t) => normalizeTask(t, null, hostIds));

  function restoreConfiguredTasks() {
    tasks = new Map(configuredTasks.map((t) => [taskKey(t.task_id, t.ci_id), structuredClone(t)]));
    ackRequests = new Map();
  }
  restoreConfiguredTasks();

  function persist() {
    if (!stateFile || mode !== 'dispatch') return;
    const temp = stateFile + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({ epoch, tasks: [...tasks.values()] }), { mode: 0o600 });
    fs.renameSync(temp, stateFile);
  }

  if (stateFile && mode === 'dispatch' && fs.existsSync(stateFile)) {
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const savedEpoch = integer(saved.epoch, 'state.epoch', 0, 2147483647);
    if (savedEpoch >= epoch) {
      epoch = savedEpoch;
      for (const t of saved.tasks) {
        const task = normalizeTask(t, null, hostIds);
        tasks.set(taskKey(task.task_id, task.ci_id), task);
      }
    }
  }

  function clearPending() {
    discarded += pending.length;
    pending = [];
  }

  function clearFailures() {
    consecutiveFailures = 0;
    nextAttemptAt = 0;
    lastError = null;
  }

  function changeEpoch(next) {
    if (next === epoch) return;
    clearPending();
    overrides.clear();
    ramps.clear();
    inventoryAt = 0;
    epoch = next;
    restoreConfiguredTasks();
    clearFailures();
    persist();
  }

  function recordFailure(message, backoff = true) {
    failures += 1;
    lastError = message;
    if (backoff) {
      consecutiveFailures += 1;
      const delay = Math.min(retryMaxMs, retryBaseMs * 2 ** Math.min(consecutiveFailures - 1, 20));
      nextAttemptAt = Date.now() + delay;
    }
    log('采集端：' + message);
  }

  function request(url, method = 'GET', body = null, requestId = randomUUID(), requestEpoch = epoch) {
    return new Promise((resolve) => {
      const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      const headers = { Accept: 'application/json' };
      if (options.cmdbCookie && url.pathname.startsWith('/api/v1/cmdb/')) headers.Cookie = options.cmdbCookie;
      if (token) headers.Authorization = 'Bearer ' + token;
      if (method === 'POST') {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = data.length;
        headers['X-Request-Id'] = requestId;
        headers['X-Reset-Epoch'] = String(requestEpoch);
      }
      let done = false;
      let req;
      const finish = (result) => {
        if (done) return;
        done = true;
        clearTimeout(deadline);
        resolve(result);
      };
      const fail = (err) => finish({ status: 0, error: err.message || err.code || '网络错误' });
      const deadline = setTimeout(() => {
        finish({ status: 0, error: '请求超时' });
        req?.destroy();
      }, timeoutMs);
      try {
        req = (url.protocol === 'https:' ? https : http).request(url, { method, headers }, (res) => {
          const chunks = [];
          let size = 0;
          res.on('data', (chunk) => {
            size += chunk.length;
            if (size > 1024 * 1024) {
              finish({ status: 0, error: '响应内容过大' });
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            let json = null;
            try {
              const text = Buffer.concat(chunks).toString('utf8');
              json = text ? JSON.parse(text) : null;
            } catch {
              // 测试接收端可返回纯文本。
            }
            const candidate = res.headers['x-reset-epoch'] ?? json?.data?.reset_epoch ?? json?.reset_epoch;
            const responseEpoch = candidate !== undefined && candidate !== null && /^\d+$/.test(String(candidate))
              ? Number(candidate) : null;
            finish({ status: res.statusCode ?? 0, json, epoch: responseEpoch });
          });
          res.on('error', fail);
        });
        req.on('error', fail);
        req.end(data ?? undefined);
      } catch (err) {
        fail(err);
      }
    });
  }

  function endpoint(name) {
    const url = new URL(target);
    url.pathname = url.pathname.replace(/\/ingest\/metrics$/, '/ingest/' + name);
    url.search = '';
    return url;
  }

  const halted = () => paused || stopping;

  function dropTaskPending(taskId, host) {
    pending = pending.filter((p) => {
      const drop = p.task_id === taskId && p.ci_id === host;
      if (drop) discarded += 1;
      return !drop;
    });
  }

  async function syncDispatches() {
    const cycleEpoch = epoch;
    const responses = await Promise.all(hostIds.map(async (host) => {
      const url = endpoint('dispatches');
      url.searchParams.set('ci_id', host);
      return { host, r: await request(url) };
    }));
    for (const { r } of responses) {
      if ((ok(r) || r.status === 409) && r.epoch !== null && r.epoch > cycleEpoch) {
        changeEpoch(r.epoch);
        return false;
      }
    }
    const unavailable = responses.find(({ r }) => r.status === 0 || r.status === 401 || r.status === 403);
    if (unavailable) {
      recordFailure('拉取下发指令失败：' + describe(unavailable.r));
      return false;
    }

    let syncError = null;
    await Promise.all(responses.map(async ({ host, r }) => {
      const items = r.json?.data?.items ?? r.json?.items ?? (Array.isArray(r.json?.data) ? r.json.data : null);
      if (!ok(r) || !Array.isArray(items)) {
        syncError = host + ' 拉取下发指令失败：' + (ok(r) ? '响应格式无效' : describe(r));
        return;
      }
      for (const item of items) {
        if (halted() || epoch !== cycleEpoch) return;
        if (!isObject(item) || typeof item.task_id !== 'string' || !Number.isInteger(item.dispatch_batch)
          || !['START', 'STOP'].includes(item.op)) {
          syncError = host + ' 存在无效下发指令';
          continue;
        }
        const key = taskKey(item.task_id, host);
        const current = tasks.get(key);
        let next = null;
        let reason = null;
        if (item.op === 'START') {
          try {
            next = normalizeTask({ ...item, ci_id: host }, host, hostIds);
          } catch (err) {
            reason = err.message;
          }
        } else if (current && current.dispatch_batch <= item.dispatch_batch) {
          tasks.delete(key);
          dropTaskPending(item.task_id, host);
          persist();
        }

        const ack = {
          task_id: item.task_id, ci_id: host, dispatch_batch: item.dispatch_batch,
          result: reason ? 'FAILED' : 'SUCCESS',
        };
        if (reason) ack.fail_reason = reason;
        const ackKey = JSON.stringify(ack);
        if (!ackRequests.has(ackKey)) ackRequests.set(ackKey, randomUUID());
        const a = await request(endpoint('dispatch-acks'), 'POST', ack, ackRequests.get(ackKey), cycleEpoch);
        if (!ok(a)) {
          syncError = host + ' 下发回执失败：' + describe(a);
          if (!transient(a.status)) ackRequests.delete(ackKey);
          continue;
        }
        ackRequests.delete(ackKey);
        if (a.json?.data?.accepted === false || a.json?.accepted === false) continue;
        if (next && (!current || current.dispatch_batch <= next.dispatch_batch)) {
          if (current && current.dispatch_batch === next.dispatch_batch) {
            next.last_sent_at = current.last_sent_at;
          } else {
            dropTaskPending(item.task_id, host);
          }
          tasks.set(key, next);
          persist();
        }
      }
    }));
    if (syncError) recordFailure(syncError, false);
    return true;
  }

  function snapshot(now = Date.now()) {
    const system = sample();
    const data = hostIds.map((host, hi) => ({
      host_id: host,
      ci_id: host,
      system: { ...system },
      cards: inventory.get(host).map(({ slot_no: card, card_id }) => {
        const util = 42 + hi * 3 + card * 2 + Math.sin(sequence / 5 + hi * 0.7 + card * 0.9) * 8;
        return {
          card_no: card,
          slot_no: card,
          card_id,
          sim_card_temp: temperature(host, card, now),
          sim_card_util: round(Math.min(100, util)),
          sim_card_mem: round(Math.min(100, 35 + hi * 2 + card * 3 + Math.sin(sequence / 7 + hi + card) * 4)),
          sim_card_power: round(120 + util * 2.2),
        };
      }),
    }));
    sequence += 1;
    return { system, collected_at: formatTime(now), hosts: data };
  }

  function pointsFor(snap, task) {
    const host = snap.hosts.find((h) => h.host_id === task.ci_id);
    const s = snap.system;
    const hostValues = {
      cpu_usage: s.cpu_util, cpu_util: s.cpu_util,
      mem_usage: s.mem_util, mem_util: s.mem_util,
      uptime: s.uptime,
      load_avg_1m: s.load_avg['1m'], load_avg_5m: s.load_avg['5m'], load_avg_15m: s.load_avg['15m'],
    };
    const base = { task_id: task.task_id, dispatch_batch: task.dispatch_batch, ci_id: task.ci_id };
    if (task.plugin_id != null) {
      base.plugin_id = task.plugin_id;
      base.plugin_version = task.plugin_version;
    }
    const points = [];
    for (const m of task.metric_map) {
      if (HOST_METRICS.has(m.raw_metric)) {
        points.push({
          ...base, card_id: '-', slot_no: null, metric_code: m.metric_code,
          collected_at: snap.collected_at, value: hostValues[m.raw_metric],
        });
      } else {
        const suffix = m.raw_metric.split('_').at(-1);
        for (const card of host.cards) {
          points.push({
            ...base, card_id: card.card_id, slot_no: card.slot_no, metric_code: m.metric_code,
            collected_at: snap.collected_at, value: card['sim_card_' + suffix],
          });
        }
      }
    }
    return points;
  }

  function buildBatch(snap, selected) {
    const id = randomUUID();
    const involved = mode === 'direct' ? snap.hosts : snap.hosts.filter((h) => h.host_id === selected[0].ci_id);
    const payload = {
      collector_id: collectorId,
      batch_id: id,
      sequence,
      collected_at: snap.collected_at,
      reset_epoch: epoch,
      system: snap.system,
      hosts: involved,
      points: selected.flatMap((t) => pointsFor(snap, t)),
    };
    return {
      id, epoch, body: JSON.stringify(payload), attempts: 0,
      task_id: mode === 'dispatch' ? selected[0].task_id : null,
      ci_id: mode === 'dispatch' ? selected[0].ci_id : null,
    };
  }

  function generate() {
    const now = Date.now();
    if (mode === 'direct') {
      pending.push(buildBatch(snapshot(now), hostIds.map((ci) => ({
        task_id: directTaskId, dispatch_batch: directBatch, ci_id: ci, metric_map: CARD_DEFAULT,
      }))));
      return;
    }
    const due = [...tasks.values()].filter((t) => t.last_sent_at == null || t.interval_sec == null
      || now - t.last_sent_at >= t.interval_sec * 1000 - Math.min(100, intervalMs / 10));
    if (!due.length) return;
    const snap = snapshot(now);
    for (const t of due) {
      t.last_sent_at = now;
      pending.push(buildBatch(snap, [t]));
    }
  }

  async function sendBatch(batch) {
    const r = await request(target, 'POST', batch.body, batch.id, batch.epoch);
    pending = pending.filter((p) => p !== batch);
    if (ok(r)) {
      reported += 1;
      lastReportAt = formatTime();
      return null;
    }
    batch.attempts += 1;
    const message = '指标上报失败：' + describe(r);
    if (transient(r.status)) {
      if (batch.attempts <= maxRetries && batch.epoch === epoch && !halted()) pending.push(batch);
      else discarded += 1;
      return { message, retry: true };
    }
    discarded += 1;
    if (mode === 'dispatch' && ['TARGET_INACTIVE', 'DISPATCH_UNKNOWN'].includes(r.json?.code)) {
      tasks.delete(taskKey(batch.task_id, batch.ci_id));
      persist();
    }
    return { message, retry: mode === 'direct' || r.status === 401 || r.status === 403 };
  }

  async function deliver() {
    const batches = pending.filter((p) => {
      if (p.epoch === epoch) return true;
      discarded += 1;
      return false;
    });
    pending = batches.slice();
    const errors = [];
    const concurrency = mode === 'dispatch' ? 8 : 1;
    for (let i = 0; i < batches.length; i += concurrency) {
      if (halted()) break;
      const results = await Promise.all(batches.slice(i, i + concurrency).map(sendBatch));
      errors.push(...results.filter(Boolean));
    }
    if (errors.length) {
      recordFailure(errors.at(-1).message, errors.some((e) => e.retry));
    } else if (batches.length && !dispatchError) {
      clearFailures();
    }
  }

  let dispatchError = false;

  async function executeCycle() {
    try {
      if (paused || !running || Date.now() < nextAttemptAt) return;
      await refreshInventory();
      if (halted()) return;
      dispatchError = false;
      if (mode === 'dispatch') {
        const before = failures;
        const synced = await syncDispatches();
        dispatchError = failures !== before;
        if (halted() || !synced) return;
      }
      if (!pending.length) generate();
      await deliver();
    } catch (err) {
      recordFailure(err.message);
    }
  }

  function cycle() {
    if (inflight) return inflight;
    inflight = executeCycle().finally(() => { inflight = null; });
    return inflight;
  }

  function schedule(delay = intervalMs) {
    if (!periodicEnabled) return;
    clearTimeout(timer);
    timer = null;
    if (!running || paused || stopping) return;
    timer = setTimeout(async () => {
      timer = null;
      const started = Date.now();
      await cycle();
      if (!timer) schedule(Math.max(1, intervalMs - (Date.now() - started)));
    }, delay);
  }

  function health() {
    const now = Date.now();
    for (const ramp of ramps.values()) temperature(ramp.host_id, ramp.card_no, now);
    return {
      overrides: Object.fromEntries(overrides),
      ramps: [...ramps.values()].map(ramp => ({ ...ramp })),
      status: !running ? 'stopped' : paused ? 'paused' : lastError ? 'degraded' : 'ok',
      running,
      paused,
      mode,
      interval_ms: intervalMs,
      reported_batches: reported,
      failed_requests: failures,
      discarded_batches: discarded,
      pending_batches: pending.length,
      reset_epoch: epoch,
      last_report_at: lastReportAt,
      last_error: lastError,
      next_retry_at: nextAttemptAt > Date.now() ? formatTime(nextAttemptAt) : null,
      active_tasks: mode === 'dispatch' ? [...tasks.values()].map((t) => ({
        task_id: t.task_id, ci_id: t.ci_id, dispatch_batch: t.dispatch_batch,
      })) : [],
      hosts: Object.fromEntries(hostIds.map((h) => [h, {
        temperature_overrides: Object.fromEntries(slots(h)
          .filter((c) => overrides.has(h + ':' + c))
          .map((c) => [String(c), overrides.get(h + ':' + c)])),
        cards: slots(h).map((c) => ({
          card_no: c,
          temperature: temperature(h, c),
          overridden: overrides.has(h + ':' + c),
        })),
      }])),
    };
  }

  function checkFields(body, allowed) {
    for (const k of Object.keys(body)) if (!allowed.includes(k)) throw invalid('不支持的字段：' + k);
    if (body.reset !== undefined && typeof body.reset !== 'boolean') throw invalid('reset 必须为布尔值');
  }

  function setTemperature(body) {
    checkFields(body, ['host_id', 'card_no', 'temperature', 'temp', 'target_temp', 'reset', 'ci_id', 'slot_no', 'op', 'scenario', 'ramp_from', 'ramp_to', 'ramp_sec']);
    const host = body.host_id ?? body.ci_id;
    let card = body.card_no ?? body.slot_no;
    if (body.scenario !== undefined && !/^TEMP-[1-6]$/.test(String(body.scenario))) throw invalid('scenario 无效');
    if (body.op !== undefined && !['HEAT', 'COOL'].includes(body.op)) throw invalid('op 必须为 HEAT 或 COOL');
    const reset = body.reset === true || body.op === 'COOL';
    const values = ['temperature', 'temp', 'target_temp'].filter((k) => body[k] !== undefined);
    const rampFields = ['ramp_from', 'ramp_to', 'ramp_sec'].filter(k => body[k] !== undefined);
    if (rampFields.length) {
      if (rampFields.length !== 3 || reset || values.length) throw invalid('温度曲线须完整指定且不能与瞬时温度或复位混用');
      for (const k of ['ramp_from', 'ramp_to']) {
        if (typeof body[k] !== 'number' || !Number.isFinite(body[k]) || body[k] < -40 || body[k] > 150) throw invalid('曲线温度必须为 -40 至 150 之间的数值');
      }
      if (typeof body.ramp_sec !== 'number' || !Number.isFinite(body.ramp_sec) || body.ramp_sec <= 0 || body.ramp_sec > 86400) throw invalid('ramp_sec 必须大于 0 且不超过 86400');
    }
    if (values.length > 1) throw invalid('只能提供一个温度字段');
    if (body.reset === true && body.op === 'HEAT') throw invalid('reset 与 op 冲突');
    if (reset && values.length) throw invalid('复温时不能同时指定温度');
    if (host !== undefined && !hostIds.includes(host)) throw new HttpError(404, 'NOT_FOUND', '主机不存在');
    if (card !== undefined && (!Number.isInteger(card) || card < 1 || card > 8 || (host && !slots(host).includes(card)))) throw invalid('卡槽未登记');

    if (reset) {
      if (host === undefined && card !== undefined) throw invalid('指定 card_no 时必须提供 host_id');
      for (const h of host === undefined ? hostIds : [host]) {
        for (const c of card === undefined ? slots(h) : [card]) {
          overrides.delete(h + ':' + c);
          ramps.delete(h + ':' + c);
        }
      }
    } else {
      if (host === undefined) throw invalid('缺少 host_id');
      card ??= 2;
      if (!slots(host).includes(card)) throw invalid('卡槽未登记');
      const value = values.length ? body[values[0]] : 92;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < -40 || value > 150) {
        throw invalid('温度必须为 -40 至 150 之间的数值');
      }
      const key = host + ':' + card;
      overrides.delete(key);
      ramps.delete(key);
      if (rampFields.length) {
        ramps.set(key, { host_id: host, card_no: card, from: body.ramp_from, to: body.ramp_to, startMs: Date.now(), durationMs: body.ramp_sec * 1000 });
      } else overrides.set(key, value);
    }
    clearPending();
    return health();
  }

  async function waitIdle() {
    if (!inflight) return true;
    let timeout;
    try {
      return await Promise.race([
        inflight.then(() => true),
        new Promise((resolve) => { timeout = setTimeout(() => resolve(false), 4500); }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  async function requireIdle() {
    if (!(await waitIdle())) throw new HttpError(503, 'SERVICE_UNAVAILABLE', '采集端等待在途请求超时');
  }

  async function pause(body) {
    checkFields(body, ['reset']);
    paused = true;
    clearTimeout(timer);
    timer = null;
    await requireIdle();
    clearPending();
    if (body.reset === true) { overrides.clear(); ramps.clear(); }
    return health();
  }

  async function resume(body) {
    checkFields(body, ['reset_epoch', 'reset']);
    const next = body.reset_epoch ?? epoch;
    if (!Number.isInteger(next) || next < epoch || next > 2147483647) {
      throw invalid('reset_epoch 必须为不小于当前轮次的整数');
    }
    if (paused || next !== epoch || body.reset === true) await requireIdle();
    changeEpoch(next);
    if (body.reset === true) {
      overrides.clear();
      ramps.clear();
      clearPending();
    }
    if (paused) {
      paused = false;
      clearFailures();
      schedule(0);
    }
    return health();
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size <= 65536) chunks.push(c);
      });
      req.on('end', () => {
        if (size > 65536) return reject(new HttpError(413, 'BAD_REQUEST', '请求内容过大'));
        const text = Buffer.concat(chunks).toString('utf8').trim();
        if (!text) return resolve({});
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
          return reject(new HttpError(415, 'BAD_REQUEST', '请求内容必须为 application/json'));
        }
        try {
          const body = JSON.parse(text);
          if (!isObject(body)) throw new Error('not object');
          resolve(body);
        } catch {
          reject(new HttpError(400, 'BAD_REQUEST', '请求报文无法解析'));
        }
      });
      req.on('error', reject);
    });
  }

  let controlQueue = Promise.resolve();

  const server = http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (req.headers.origin) throw new HttpError(403, 'FORBIDDEN', '不接受浏览器跨源请求');
      let hostname = '';
      try { hostname = new URL('http://' + (req.headers.host ?? '')).hostname; } catch { /* 无效 Host 按拒绝处理。 */ }
      const loopback = ['127.0.0.1', 'localhost', '::1'].includes(controlHost);
      if (loopback && !['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
        throw new HttpError(403, 'FORBIDDEN', '控制接口仅接受本机请求');
      }
      const routes = new Map([
        ['/health', 'GET'], ['/control/status', 'GET'], ['/control/temp', 'POST'], ['/control/pause', 'POST'], ['/control/resume', 'POST'],
      ]);
      if (!routes.has(pathname)) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
      if (req.method !== routes.get(pathname)) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不支持');
      if (pathname === '/health' || pathname === '/control/status') return send(200, health());
      const body = await readBody(req);
      const action = controlQueue.then(async () => {
        if (stopping || !running) throw new HttpError(503, 'SERVICE_UNAVAILABLE', '采集端未运行');
        if (pathname === '/control/pause') return pause(body);
        if (pathname === '/control/resume') return resume(body);
        await requireIdle();
        return setTemperature(body);
      });
      controlQueue = action.catch(() => {});
      send(200, await action);
    } catch (err) {
      send(err instanceof HttpError ? err.status : 500, {
        code: err instanceof HttpError ? err.code : 'INTERNAL_ERROR',
        message: err instanceof HttpError ? err.message : '控制请求处理失败',
      });
    }
  });

  let periodicEnabled = true;

  async function start({ periodic = true } = {}) {
    if (running) return;
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(controlPort, controlHost, () => {
        server.off('error', reject);
        resolve();
      });
    });
    running = true;
    stopping = false;
    periodicEnabled = periodic;
    schedule(0);
  }

  async function stop() {
    stopping = true;
    clearTimeout(timer);
    timer = null;
    if (inflight) await inflight;
    running = false;
    if (server.listening) {
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    }
  }

  return {
    start, stop, cycle, health, snapshot,
    get controlUrl() { return 'http://127.0.0.1:' + server.address().port; },
  };
}

export function optionsFromEnv(argv = process.argv.slice(2), env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      target: { type: 'string' },
      mode: { type: 'string' },
      interval: { type: 'string' },
      'control-port': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const config = env.COLLECTOR_CONFIG ? JSON.parse(fs.readFileSync(env.COLLECTOR_CONFIG, 'utf8')) : {};
  if (!isObject(config)) throw new Error('COLLECTOR_CONFIG 必须为 JSON 对象');
  return {
    help: values.help,
    cmdbInventory: true,
    cmdbCookie: env.COLLECTOR_CMDB_COOKIE,
    target: values.target ?? env.COLLECTOR_TARGET ?? 'http://127.0.0.1:8080',
    mode: values.mode ?? env.COLLECTOR_MODE ?? 'direct',
    intervalMs: values.interval ?? env.INTERVAL_MS ?? 2000,
    controlPort: values['control-port'] ?? env.CONTROL_PORT ?? 8095,
    controlHost: env.CONTROL_HOST ?? '127.0.0.1',
    hosts: env.COLLECTOR_HOSTS ? env.COLLECTOR_HOSTS.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_HOSTS,
    token: env.COLLECTOR_TOKEN ?? '',
    resetEpoch: env.COLLECTOR_RESET_EPOCH ?? 1,
    taskId: env.COLLECTOR_TASK_ID ?? 'TASK-COLLECTOR-SIM',
    dispatchBatch: env.COLLECTOR_DISPATCH_BATCH ?? 1,
    timeoutMs: env.COLLECTOR_TIMEOUT_MS ?? 3000,
    retryBaseMs: env.COLLECTOR_RETRY_BASE_MS ?? 1000,
    retryMaxMs: env.COLLECTOR_RETRY_MAX_MS ?? 30000,
    maxRetries: env.COLLECTOR_MAX_RETRIES ?? 3,
    stateFile: env.COLLECTOR_STATE_FILE,
    tasks: config.tasks ?? [],
  };
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    const options = optionsFromEnv();
    if (options.help) {
      console.log('用法：node infra/collector-sim/collector.mjs [--target URL] [--mode direct|dispatch] [--interval 毫秒] [--control-port 端口]');
    } else {
      const collector = createCollector({ ...options, log: (m) => console.error(formatTime(), m) });
      await collector.start();
      console.log('采集端已启动：' + resolveTarget(options.target).href + '；控制接口 ' + collector.controlUrl);
      for (const signal of ['SIGINT', 'SIGTERM']) {
        process.once(signal, () => { collector.stop().then(() => process.exit(0)); });
      }
    }
  } catch (err) {
    console.error('采集端启动失败：' + err.message);
    process.exit(1);
  }
}
