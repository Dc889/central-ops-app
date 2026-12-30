import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {
  createCollector, createSystemSampler, resolveTarget, optionsFromEnv, DEFAULT_HOSTS,
} from './collector.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(predicate, timeout = 4000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return;
    await sleep(10);
  }
  throw new Error('等待条件超时');
}

async function fixture(t, handler = () => ({})) {
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    const entry = {
      method: req.method, url: req.url, headers: req.headers, raw,
      body: raw ? JSON.parse(raw) : null,
    };
    received.push(entry);
    const result = (await handler(entry, received)) ?? {};
    res.writeHead(result.status ?? 200, { 'Content-Type': 'application/json', ...(result.headers ?? {}) });
    res.end(JSON.stringify(result.body ?? { code: 'OK', data: {} }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const collectors = [];
  t.after(async () => {
    for (const c of collectors) await c.stop();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  async function start(options = {}, periodic = false) {
    const c = createCollector({ target: url, controlPort: 0, intervalMs: 40, retryBaseMs: 20, ...options });
    collectors.push(c);
    await c.start({ periodic });
    return c;
  }
  return { received, url, start };
}

async function control(c, pathname, body) {
  const res = await fetch(c.controlUrl + pathname, pathname === '/health' ? {} : {
    method: 'POST',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

function point(batch, host, card, metric = 'sim_card_temp') {
  return batch.points.find((p) => p.ci_id === host && p.slot_no === card && p.metric_code === metric);
}

test('TEMP-1..6 时间剧本：线性升温、保持、回落清除及多卡隔离', async (t) => {
  const f = await fixture(t);
  const c = await f.start();
  const host_id = 'HOST000004';
  const body = { host_id, card_no: 2, ramp_from: 60, ramp_to: 96, ramp_sec: 60 };
  assert.equal((await control(c, '/control/temp', body)).status, 200);
  const status = await fetch(c.controlUrl + '/control/status').then(r => r.json());
  const start = status.ramps[0].startMs;
  const temp = (ms, card = 2) => c.snapshot(ms).hosts.find(h => h.host_id === host_id).cards.find(c => c.card_no === card).sim_card_temp;
  assert.equal(temp(start - 1000), 60);
  assert.equal(temp(start + 30000), 78);
  assert.equal(temp(start + 60000), 96);
  assert.equal(temp(start + 90000), 96);
  assert.equal(temp(start + 30000, 1), 60);
  assert.equal((await control(c, '/control/temp', { host_id, card_no: 1, temperature: 88 })).status, 200);
  assert.equal((await control(c, '/control/temp', { ...body, ramp_from: 96, ramp_to: 60 })).status, 200);
  const cooling = await fetch(c.controlUrl + '/control/status').then(r => r.json());
  assert.equal(temp(cooling.ramps[0].startMs + 30000), 78);
  assert.equal(temp(cooling.ramps[0].startMs + 60000), 60);
  assert.equal(temp(Date.now(), 1), 88);
  const done = await fetch(c.controlUrl + '/control/status').then(r => r.json());
  assert.deepEqual(done.ramps, []);
  assert.equal(done.overrides[host_id + ':2'], undefined);
});

test('时间剧本拒绝无效参数且保持原曲线，复位和重启清空曲线', async (t) => {
  const f = await fixture(t);
  const c = await f.start();
  const body = { host_id: 'HOST000004', card_no: 2, ramp_from: 60, ramp_to: 92, ramp_sec: 60 };
  await control(c, '/control/temp', body);
  for (const extra of [{ ramp_sec: 0 }, { ramp_to: 151 }, { ramp_from: null }, { ramp_from: undefined }, { temperature: 80 }, { reset: true }, { ramp_sec: '60' }]) {
    assert.equal((await control(c, '/control/temp', { ...body, ...extra })).status, 422);
  }
  assert.equal(c.health().ramps.length, 1);
  await control(c, '/control/temp', { host_id: body.host_id, reset: true });
  assert.deepEqual(c.health().ramps, []);
  await control(c, '/control/temp', body);
  await control(c, '/control/pause', { reset: true });
  assert.deepEqual(c.health().ramps, []);
  await control(c, '/control/resume', {});
  await control(c, '/control/temp', body);
  await control(c, '/control/resume', { reset_epoch: 2 });
  assert.deepEqual(c.health().ramps, []);
  await control(c, '/control/temp', body);
  await c.stop();
  const restarted = await f.start();
  assert.deepEqual(restarted.health().ramps, []);
});

test('不同主机和卡槽的曲线独立，瞬时覆写和 COOL 仅清除指定卡', async (t) => {
  const f = await fixture(t);
  const c = await f.start();
  for (const [host_id, card_no] of [['HOST000004', 1], ['HOST000004', 2], ['HOST000005', 2]]) {
    assert.equal((await control(c, '/control/temp', { host_id, card_no, ramp_from: 60, ramp_to: 92, ramp_sec: 60 })).status, 200);
  }
  assert.equal(c.health().ramps.length, 3);
  await control(c, '/control/temp', { host_id: 'HOST000004', card_no: 1, temperature: 88 });
  assert.equal(c.health().ramps.length, 2);
  await control(c, '/control/temp', { ci_id: 'HOST000004', slot_no: 2, op: 'COOL', scenario: 'TEMP-2' });
  assert.deepEqual(c.health().ramps.map(r => [r.host_id, r.card_no]), [['HOST000005', 2]]);
  await c.cycle();
  assert.equal(point(f.received.at(-1).body, 'HOST000004', 1).value, 88);
  assert.equal(point(f.received.at(-1).body, 'HOST000004', 2).value, 60);
});

test('默认清单包含 19 台主机、124 张卡及故事线主机全部指标', async (t) => {
  const expected = [
    'HOST000001', 'HOST000002', 'HOST000003', 'HOST000004', 'HOST000005', 'HOST000006', 'HOST000007',
    ...Array.from({ length: 12 }, (_, i) => 'HOST' + String(101 + i).padStart(6, '0')),
  ];
  assert.deepEqual([...DEFAULT_HOSTS].sort(), expected);
  assert.deepEqual(optionsFromEnv([], {}).hosts, DEFAULT_HOSTS);
  const f = await fixture(t);
  const c = await f.start();
  await c.cycle();
  const batch = f.received.at(-1).body;
  assert.deepEqual(batch.hosts.map(h => h.host_id).sort(), expected);
  assert.equal(batch.hosts.reduce((n, h) => n + h.cards.length, 0), 124);
  assert.equal(batch.points.length, 496);
  for (const host of batch.hosts) {
    const count = Number(host.host_id.slice(4)) >= 101 ? 8 : 4;
    assert.deepEqual(host.cards.map(c => c.slot_no), Array.from({ length: count }, (_, i) => i + 1));
    assert.deepEqual(host.system, batch.system);
    for (const metric of ['cpu_util', 'mem_util']) {
      assert.ok(Number.isFinite(host.system[metric]) && host.system[metric] >= 0 && host.system[metric] <= 100);
    }
    for (const card of host.cards) {
      for (const metric of ['sim_card_temp', 'sim_card_util', 'sim_card_mem', 'sim_card_power']) {
        const p = point(batch, host.host_id, card.slot_no, metric);
        assert.equal(p.card_id, card.card_id);
        assert.equal(p.value, card[metric]);
        assert.ok(Number.isFinite(p.value));
        if (metric === 'sim_card_temp') assert.ok(count === 4 ? p.value === 60 : p.value >= 58 && p.value <= 67);
        if (metric === 'sim_card_util' || metric === 'sim_card_mem') assert.ok(p.value >= 0 && p.value <= 100);
        if (metric === 'sim_card_power') assert.ok(p.value > 0);
      }
    }
  }
});

test('HOST000003 各卡槽支持升温、独立恢复、拒绝非法卡槽及重启采集', async (t) => {
  const f = await fixture(t);
  const c = await f.start();
  for (const slot of [1, 2, 3, 4]) {
    assert.equal((await control(c, '/control/temp', {
      ci_id: 'HOST000003', slot_no: slot, op: 'HEAT',
    })).status, 200);
    await c.cycle();
    const batch = f.received.at(-1).body;
    for (const host of batch.hosts.filter(h => ['HOST000001', 'HOST000002', 'HOST000003'].includes(h.host_id))) {
      for (const card of host.cards) {
        assert.equal(point(batch, host.host_id, card.slot_no).value,
          host.host_id === 'HOST000003' && card.slot_no === slot ? 92 : 60);
      }
    }
    assert.equal((await control(c, '/control/temp', {
      host_id: 'HOST000003', card_no: 5, temperature: 99,
    })).status, 422);
    assert.deepEqual(c.health().hosts.HOST000003.temperature_overrides, { [slot]: 92 });
    assert.equal((await control(c, '/control/temp', {
      ci_id: 'HOST000003', slot_no: slot, op: 'COOL',
    })).status, 200);
    await c.cycle();
    assert.equal(point(f.received.at(-1).body, 'HOST000003', slot).value, 60);
  }
  await c.stop();
  const restarted = await f.start();
  await restarted.cycle();
  assert.equal(f.received.at(-1).body.hosts.reduce((n, h) => n + h.cards.length, 0), 124);
  for (const slot of [1, 2, 3, 4]) assert.equal(point(f.received.at(-1).body, 'HOST000003', slot).value, 60);
});

test('系统采样读取 CPU 时间差、内存与负载均值', () => {
  let times = { user: 100, nice: 0, sys: 50, idle: 350, irq: 0 };
  const sample = createSystemSampler({
    cpus: () => [{ times: { ...times } }],
    totalmem: () => 1000,
    freemem: () => 250,
    loadavg: () => [1.25, 2.5, 3.75],
    uptime: () => 120.8,
  });
  times = { user: 160, nice: 0, sys: 70, idle: 370, irq: 0 };
  assert.deepEqual(sample(), {
    cpu_util: 80,
    mem_util: 75,
    mem_total_bytes: 1000,
    mem_free_bytes: 250,
    cpu_count: 1,
    load_avg: { '1m': 1.25, '5m': 2.5, '15m': 3.75 },
    uptime: 120,
  });

  const actual = createSystemSampler()();
  assert.ok(actual.cpu_util >= 0 && actual.cpu_util <= 100);
  assert.ok(actual.mem_util >= 0 && actual.mem_util <= 100);
  assert.equal(actual.mem_total_bytes, os.totalmem());
  assert.equal(actual.cpu_count, os.cpus().length);
  for (const value of Object.values(actual.load_avg)) assert.ok(Number.isFinite(value) && value >= 0);
});

test('上报地址与启动参数', () => {
  assert.equal(resolveTarget('http://127.0.0.1:8080').href, 'http://127.0.0.1:8080/api/v1/ingest/metrics');
  assert.equal(resolveTarget('http://127.0.0.1:4010/api/v1').href, 'http://127.0.0.1:4010/api/v1/ingest/metrics');
  assert.equal(resolveTarget('http://127.0.0.1:4010/test').href, 'http://127.0.0.1:4010/test');
  assert.throws(() => resolveTarget('file:///tmp/data'));
  const env = { COLLECTOR_TARGET: 'http://127.0.0.1:4010', INTERVAL_MS: '500' };
  assert.equal(optionsFromEnv([], env).target, env.COLLECTOR_TARGET);
  assert.equal(optionsFromEnv(['--target', 'http://127.0.0.1:8080'], env).target, 'http://127.0.0.1:8080');
  assert.equal(Number(optionsFromEnv([], {}).intervalMs), 2000);
  assert.throws(() => createCollector({ intervalMs: 0 }));
});

test('周期推送两批数据，升温仅影响指定算力卡，复温恢复 60℃', async (t) => {
  const f = await fixture(t);
  const hosts = ['HOST000004', 'HOST000005', 'HOST000006', 'HOST000007'];
  const c = await f.start({ hosts, token: 'test-service-token', intervalMs: 60 }, true);
  await until(() => c.health().reported_batches >= 1);
  await control(c, '/control/temp', { host_id: 'HOST000004', card_no: 2, temperature: 92 });
  const hotStart = f.received.length;
  await until(() => f.received.length >= hotStart + 2);
  await control(c, '/control/pause', {});

  const baseline = f.received[0];
  assert.equal(baseline.method, 'POST');
  assert.equal(baseline.url, '/api/v1/ingest/metrics');
  assert.equal(baseline.headers.authorization, 'Bearer test-service-token');
  assert.equal(baseline.headers['x-reset-epoch'], '1');
  assert.match(baseline.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  assert.deepEqual(baseline.body.hosts.map((h) => h.host_id), hosts);
  assert.equal(baseline.body.points.length, 64);
  assert.ok(baseline.body.points.filter((p) => p.metric_code === 'sim_card_temp').every((p) => p.value === 60));
  assert.equal(baseline.body.system.mem_total_bytes, os.totalmem());

  const hot = f.received.slice(hotStart, hotStart + 2);
  assert.ok(hot[1].body.sequence > hot[0].body.sequence);
  assert.notEqual(hot[0].body.batch_id, hot[1].body.batch_id);
  for (const { body, headers } of hot) {
    assert.equal(headers['x-request-id'], body.batch_id);
    assert.match(body.collected_at, /^\d{4}-\d{2}-\d{2}T.*\+08:00$/);
    for (const host of body.hosts) {
      assert.equal(host.cards.length, 4);
      assert.deepEqual(host.system, body.system);
      for (const card of host.cards) {
        const expected = host.host_id === 'HOST000004' && card.card_no === 2 ? 92 : 60;
        assert.equal(card.sim_card_temp, expected);
        const p = point(body, host.host_id, card.card_no);
        assert.deepEqual(p, {
          task_id: 'TASK-COLLECTOR-SIM',
          dispatch_batch: 1,
          ci_id: host.host_id,
          card_id: host.host_id + '-' + card.card_no,
          slot_no: card.card_no,
          metric_code: 'sim_card_temp',
          collected_at: body.collected_at,
          value: expected,
        });
        for (const metric of ['sim_card_util', 'sim_card_mem']) {
          const value = point(body, host.host_id, card.card_no, metric).value;
          assert.ok(value >= 0 && value <= 100);
        }
        assert.ok(point(body, host.host_id, card.card_no, 'sim_card_power').value > 0);
      }
    }
  }

  let health = (await control(c, '/health')).body;
  assert.equal(health.running, true);
  assert.equal(health.paused, true);
  assert.equal(health.reported_batches, f.received.length);
  assert.deepEqual(health.hosts.HOST000004.temperature_overrides, { '2': 92 });

  await control(c, '/control/temp', { host_id: 'HOST000005', card_no: 1, temperature: 88 });
  await control(c, '/control/temp', { host_id: 'HOST000004', card_no: 2, reset: true });
  health = c.health();
  assert.deepEqual(health.hosts.HOST000004.temperature_overrides, {});
  assert.deepEqual(health.hosts.HOST000005.temperature_overrides, { '1': 88 });

  await control(c, '/control/temp', { reset: true });
  await control(c, '/control/resume', {});
  await until(() => {
    const last = f.received.at(-1)?.body;
    return last && last.sequence > hot[1].body.sequence
      && last.points.filter((p) => p.metric_code === 'sim_card_temp').every((p) => p.value === 60);
  });
});

test('控制接口拒绝非法参数并保持原状态', async (t) => {
  const f = await fixture(t);
  const c = await f.start();
  assert.equal((await control(c, '/control/temp', { host_id: 'HOST999999', card_no: 2, temperature: 92 })).status, 404);
  assert.equal((await control(c, '/control/temp', { host_id: 'HOST000004', card_no: 5, temperature: 92 })).status, 422);
  assert.equal((await control(c, '/control/temp', { host_id: 'HOST000004', card_no: 2, temperature: '92' })).status, 422);
  assert.equal((await control(c, '/control/temp', { temperature: 92 })).status, 422);
  const bad = await fetch(c.controlUrl + '/control/temp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(bad.status, 400);
  const cross = await fetch(c.controlUrl + '/control/pause', { method: 'POST', headers: { Origin: 'http://example.invalid' } });
  assert.equal(cross.status, 403);
  assert.equal((await fetch(c.controlUrl + '/control/pause')).status, 405);
  await control(c, '/control/temp', { scenario: 'TEMP-2', ci_id: 'HOST000004', slot_no: 2, op: 'HEAT' });
  assert.deepEqual(c.health().hosts.HOST000004.temperature_overrides, { '2': 92 });
  await control(c, '/control/temp', { scenario: 'TEMP-2', ci_id: 'HOST000004', slot_no: 2, op: 'COOL' });
  assert.deepEqual(c.health().hosts.HOST000004.temperature_overrides, {});
});

test('暂停等待在途上报，暂停期间不上报，恢复后切换轮次', async (t) => {
  let release;
  let hold = true;
  const gate = new Promise((resolve) => { release = resolve; });
  const f = await fixture(t, async () => {
    if (hold) await gate;
    return {};
  });
  t.after(() => release());
  const c = await f.start({ intervalMs: 30 }, true);
  await until(() => f.received.length === 1);
  let pauseDone = false;
  const pausing = control(c, '/control/pause', { reset: true }).then((r) => { pauseDone = true; return r; });
  await until(() => c.health().paused);
  await sleep(50);
  assert.equal(pauseDone, false);
  hold = false;
  release();
  assert.equal((await pausing).status, 200);

  const count = f.received.length;
  await control(c, '/control/pause');
  await c.cycle();
  await sleep(120);
  assert.equal(f.received.length, count);

  await control(c, '/control/temp', { host_id: 'HOST000004', card_no: 2, temperature: 92 });
  assert.equal((await control(c, '/control/resume', { reset_epoch: 0 })).status, 422);
  assert.equal(c.health().paused, true);
  const resumed = await control(c, '/control/resume', { reset_epoch: 2 });
  assert.equal(resumed.body.paused, false);
  await until(() => f.received.length > count);
  const last = f.received.at(-1);
  assert.equal(last.headers['x-reset-epoch'], '2');
  assert.equal(point(last.body, 'HOST000004', 2).value, 60);
});

test('上报失败后按原报文退避重试，接收端恢复后继续上报', async (t) => {
  let fail = true;
  const f = await fixture(t, () => fail ? { status: 503, body: { code: 'SERVICE_UNAVAILABLE' } } : {});
  const c = await f.start({ retryBaseMs: 100, retryMaxMs: 400, maxRetries: 2, intervalMs: 30 }, true);
  await until(() => f.received.length >= 4);
  assert.equal(c.health().running, true);
  assert.equal(c.health().status, 'degraded');
  assert.equal(c.health().reported_batches, 0);
  assert.equal(f.received[0].raw, f.received[1].raw);
  assert.equal(f.received[0].headers['x-request-id'], f.received[1].headers['x-request-id']);
  assert.equal(f.received[1].raw, f.received[2].raw);
  assert.notEqual(f.received[2].body.batch_id, f.received[3].body.batch_id);
  assert.equal(c.health().discarded_batches, 1);

  fail = false;
  await until(() => c.health().reported_batches >= 1);
  assert.equal(c.health().status, 'ok');
});

test('连接失败与请求超时不会使采集端退出', async (t) => {
  const f = await fixture(t, async () => {
    await sleep(120);
    return {};
  });
  const c = await f.start({ timeoutMs: 30, retryBaseMs: 10 });
  await c.cycle();
  assert.equal(c.health().running, true);
  assert.equal(c.health().last_error, '指标上报失败：请求超时');

  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const port = closed.address().port;
  await new Promise((resolve) => closed.close(resolve));
  const other = await f.start({ target: 'http://127.0.0.1:' + port });
  await other.cycle();
  assert.equal(other.health().status, 'degraded');
  assert.equal((await control(other, '/health')).status, 200);
});

test('dispatch 模式执行下发、回执、映射与停止，并在重启后恢复任务', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-sim-'));
  const stateFile = path.join(dir, 'state.json');
  let commands = {
    HOST000004: [{
      task_id: 'TASK-A', dispatch_batch: 1, op: 'START', interval_sec: 2,
      plugin_id: 'PL000001', plugin_version: '1.0.0',
      params: { obj_model: 'CARD', metric_map: [
        { raw_metric: 'sim_card_temp', metric_code: 'gpu_temp' },
        { raw_metric: 'sim_card_util', metric_code: 'accel_util' },
        { raw_metric: 'sim_card_mem', metric_code: 'accel_mem' },
        { raw_metric: 'sim_card_power', metric_code: 'accel_power' },
      ] },
    }],
    HOST000006: [{
      task_id: 'TASK-CPU', dispatch_batch: 1, op: 'START', interval_sec: 2,
      plugin_id: 'PLG000003', plugin_version: '1.0.0', params: {},
    }],
    HOST000007: [{
      task_id: 'TASK-BAD', dispatch_batch: 1, op: 'START', interval_sec: 2,
      plugin_id: 'PL000002', params: { metric_map: [{ raw_metric: 'unknown', metric_code: 'unknown' }] },
    }],
  };
  const f = await fixture(t, (entry) => {
    const url = new URL(entry.url, 'http://localhost');
    if (url.pathname === '/api/v1/ingest/dispatches') {
      return { body: { code: 'OK', data: { items: commands[url.searchParams.get('ci_id')] ?? [] } } };
    }
    if (url.pathname === '/api/v1/ingest/dispatch-acks') {
      commands[entry.body.ci_id] = (commands[entry.body.ci_id] ?? []).filter((x) => x.task_id !== entry.body.task_id);
      return { body: { code: 'OK', data: { accepted: true } } };
    }
    return {};
  });
  let restarted;
  try {
    const c = await f.start({ mode: 'dispatch', stateFile, intervalMs: 2000 });
    await c.cycle();
    const metrics = () => f.received.filter((r) => r.url === '/api/v1/ingest/metrics');
    const acks = f.received.filter((r) => r.url === '/api/v1/ingest/dispatch-acks');
    assert.equal(acks.length, 3);
    assert.equal(acks.find((a) => a.body.task_id === 'TASK-BAD').body.result, 'FAILED');
    assert.equal(metrics().length, 2);

    const cardBatch = metrics().find((m) => m.body.points[0].task_id === 'TASK-A').body;
    assert.equal(cardBatch.points.length, 16);
    assert.equal(point(cardBatch, 'HOST000004', 2, 'gpu_temp').value, 60);
    const cpu = metrics().find((m) => m.body.points[0].task_id === 'TASK-CPU').body.points;
    assert.deepEqual(cpu.map((p) => [p.metric_code, p.card_id]), [['cpu_util', '-'], ['mem_util', '-']]);
    await c.stop();

    restarted = await f.start({ mode: 'dispatch', stateFile, intervalMs: 2000 });
    await control(restarted, '/control/temp', { host_id: 'HOST000004', card_no: 2, temperature: 92 });
    await restarted.cycle();
    assert.equal(metrics().length, 4);
    const hot = metrics().slice(2).find((m) => m.body.points[0].task_id === 'TASK-A').body;
    assert.equal(point(hot, 'HOST000004', 2, 'gpu_temp').value, 92);

    commands.HOST000004 = [{ task_id: 'TASK-A', dispatch_batch: 1, op: 'STOP' }];
    await restarted.cycle();
    assert.equal(metrics().length, 4);
    assert.deepEqual(restarted.health().active_tasks.map((x) => x.task_id), ['TASK-CPU']);

    await control(restarted, '/control/pause', { reset: true });
    await control(restarted, '/control/resume', { reset_epoch: 2 });
    assert.equal(restarted.health().reset_epoch, 2);
  } finally {
    if (restarted) await restarted.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('按登记卡号采集八号槽并独立复温', async (t) => {
  const host = 'HOST000101';
  const cards = [{ slot_no: 8, card_id: 'CARD-DEMO-8' }];
  const f = await fixture(t, e => e.method === 'GET' ? { body: { code: 'OK', data: { cards } } } : {});
  const c = await f.start({ hosts: [host], cmdbInventory: true });
  await c.cycle();
  await control(c, '/control/temp', { ci_id: host, slot_no: 8, temperature: 89 });
  await c.cycle();
  const hot = f.received.at(-1).body;
  assert.equal(hot.points.length, 4);
  assert.equal(point(hot, host, 8).card_id, cards[0].card_id);
  assert.equal(point(hot, host, 8).value, 89);
  await control(c, '/control/temp', { host_id: host, card_no: 8, reset: true });
  await c.cycle();
  assert.ok(point(f.received.at(-1).body, host, 8).value < 80);
});
