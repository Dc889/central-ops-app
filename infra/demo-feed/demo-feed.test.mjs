import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseTimeline, Scheduler, idempotencyKey } from './scheduler.mjs';

test('剧本为600秒且拒绝重复标识和越界时间', async () => {
  const raw = JSON.parse(await readFile(new URL('./timeline.json', import.meta.url), 'utf8'));
  assert.equal(parseTimeline(raw).duration_sec, 600);
  assert.throws(() => parseTimeline({ ...raw, events: [...raw.events, raw.events[0]] }));
  assert.throws(() => parseTimeline({ ...raw, events: [{ ...raw.events[0], at_sec: 600 }] }));
});
test('墙钟追赶保持事件顺序，同轮不重复，新轮可以运行', async () => {
  const seen = [];
  const scheduler = new Scheduler({ timeline: { duration_sec: 10, tick_sec: 2, events: [
    { id: 'b', minute: 4 / 60, at_sec: 4, kind: 'compute.hold', params: {}, duration_sec: 0 },
    { id: 'a', minute: 0, at_sec: 0, kind: 'compute.ramp', params: {}, duration_sec: 4 },
  ] }, feeds: { compute: { runEvent: async (_, e) => seen.push(e.id), tick: async () => {} } }, startAt: 1000 });
  await scheduler.advance(6000);
  await scheduler.advance(6000);
  assert.deepEqual(seen, ['a', 'b']);
  await scheduler.advance(11000);
  assert.deepEqual(seen, ['a', 'b', 'a']);
  assert.equal(scheduler.status(11000).cycle_second, 0);
});

test('持久化状态恢复后不重复调用，下一事件失败后允许重试', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'demo-feed-'));
  let calls = 0;
  const options = { timeline: { duration_sec: 10, tick_sec: 10, events: [
    { id: 'a', minute: 0, at_sec: 0, kind: 'compute.ramp', params: {}, duration_sec: 1 },
  ] }, startAt: 1000, statePath: join(dir, 'state.json'),
  feeds: { compute: { runEvent: async () => { calls++; }, tick: async () => {} } } };
  try {
    const first = new Scheduler(options);
    await first.advance(1000);
    const second = new Scheduler(options);
    await second.restore();
    await second.advance(1000);
    assert.equal(calls, 1);
    await second.advance(11000);
    assert.equal(calls, 2);
    let reject = true;
    options.feeds.compute.runEvent = async () => { if (reject) throw new Error('拒绝'); calls++; };
    await assert.rejects(second.advance(21000), /执行失败/);
    reject = false;
    await second.advance(21000);
    assert.equal(calls, 3);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('登录会话分离，JSON请求携带Cookie，拒绝复位和跨源请求', async () => {
  const { createAuth } = await import('./lib/auth.mjs');
  const seen = [];
  const auth = createAuth({ fetchImpl: async (url, init) => {
    seen.push({ path: url.pathname, init });
    const cookie = url.pathname.includes('/demo/') ? 'OPS_CONSOLE_SID=console' : 'OPS_SID=user';
    return new Response('{"data":{}}', { headers: { 'Set-Cookie': cookie } });
  } });
  await auth.login();
  await auth.loginConsole();
  await auth.http.request('/api/v1/auth/me');
  await auth.http.request('/api/v1/demo/reset/status');
  assert.equal(seen[2].init.headers.get('Cookie'), 'OPS_SID=user');
  assert.match(seen[3].init.headers.get('Cookie'), /OPS_CONSOLE_SID=console/);
  assert.equal(JSON.parse(seen[0].init.body).password, 'Mock@2026demo');
  await assert.rejects(auth.http.request('/api/v1/demo/reset', { method: 'POST' }), /禁止/);
  await assert.rejects(auth.http.request('http://127.0.0.1:1/'), /不属于/);
  const { createHttp } = await import('./lib/http.mjs');
  await assert.rejects(createHttp({ fetchImpl: async () => new Response('{}', { status: 403 }) }).request('/'), /状态码 403/);
});

test('全部占位模块可加载，状态接口返回计数且拒绝写入', async () => {
  const { startServer } = await import('./server.mjs');
  const feeds = {};
  for (const name of ['compute', 'logs', 'service', 'gateway', 'ai']) feeds[name] = await import(`./feeds/${name}.mjs`);
  const timeline = parseTimeline(JSON.parse(await readFile(new URL('./timeline.json', import.meta.url), 'utf8')));
  const scheduler = new Scheduler({ timeline, feeds, startAt: 0, once: true });
  await scheduler.advance(600000);
  assert.equal(scheduler.counts.compute.events, 4);
  assert.equal(scheduler.counts.compute.ticks, 57);
  const server = await startServer(scheduler, { port: 0 });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await (await fetch(`${base}/health`)).json()).ok, true);
    assert.equal((await (await fetch(`${base}/status`)).json()).cycle_second, 600);
    assert.equal((await fetch(`${base}/status`, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/missing`)).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('CLI默认循环，支持筛选和指定起点，拒绝无效参数', async () => {
  const { parseArgs } = await import('./index.mjs');
  assert.equal(parseArgs([]).once, false);
  assert.deepEqual(parseArgs(['--feeds=logs,ai', '--once', '--start-at=1000']).feeds, ['logs', 'ai']);
  assert.equal(parseArgs(['--start-at=1000']).startAt, 1000);
  assert.throws(() => parseArgs(['--feeds=unknown']));
  assert.throws(() => parseArgs(['--once', '--loop']));
});
test('幂等键稳定并区分循环和事件', () => {
  assert.equal(idempotencyKey('c', 'a'), idempotencyKey('c', 'a'));
  assert.notEqual(idempotencyKey('c', 'a'), idempotencyKey('d', 'a'));
  assert.notEqual(idempotencyKey('a:b', 'c'), idempotencyKey('a', 'b:c'));
});

test('CLI实际启动后可通过8096读取健康和循环起点', async () => {
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url)), '--feeds=compute,logs']);
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  const exited = new Promise(resolve => child.once('exit', resolve));
  try {
    for (let i = 0; i < 40 && !output.includes('8096/status') && child.exitCode === null; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.match(output, /8096\/status/);
    assert.equal((await (await fetch('http://127.0.0.1:8096/health')).json()).running, true);
    const status = await (await fetch('http://127.0.0.1:8096/status')).json();
    assert.deepEqual(Object.keys(status.feeds), ['compute', 'logs']);
    assert.equal(status.recent_events[0].kind, 'clock.reset');
  } finally { child.kill(); await exited; }
});
