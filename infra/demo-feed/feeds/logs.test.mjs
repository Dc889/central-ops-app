import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, createLogsFeed } from './logs-core.mjs';

test('BASTION 清洗字段与 +08:00 时间；批次限制', () => {
  const p = buildPayload({ event: 'error_burst', now: 0 });
  assert.equal(p.records.length, 6);
  assert.deepEqual(p.records[0], { log_time: '1970-01-01T08:00:00.000+08:00', level: 'ERROR', account: 'rank01', src_ip: '10.99.0.33', dst_ip: '10.10.1.1', action: 'login', result: 'failed', content: 'login failed' });
  for (const count of [0, 51, 1.5]) assert.throws(() => buildPayload({ count }), RangeError);
  assert.throws(() => buildPayload({ logType: 'OTHER' }), RangeError);
  for (const logType of ['BASTION', 'APP_ACCESS', 'NGINX']) {
    const p = buildPayload({ logType, count: 2 });
    assert.equal(p.log_type, logType);
    assert.ok(p.records.every(r => r.level === 'INFO' && r.result === 'success'));
  }
});

function harness() {
  let now = 0;
  const writes = [];
  const fetch = async (url, options) => {
    if (url.endsWith('/auth/me')) return Response.json({ code: 'OK', data: { reset_epoch: 1 } });
    writes.push({ body: JSON.parse(options.body), headers: options.headers });
    return Response.json({ code: 'OK', data: { accepted: writes.at(-1).body.records.length, failed: 0, quarantined: 0 } });
  };
  return { writes, fetch, clock: () => now, advance: ms => { now += ms; } };
}

test('burst 同账号六条，重复/并发事件只发送一次，窗口计数过期', async () => {
  const h = harness();
  const feed = createLogsFeed({ fetch: h.fetch, now: h.clock });
  const ctx = { cookies: { sec01: 'OPS_SID=test' } };
  await Promise.all([feed.error_burst(ctx, { eventId: 'one' }), feed.error_burst(ctx, { eventId: 'one' })]);
  assert.equal(h.writes.length, 1);
  assert.equal(feed.stats().failedInWindow, 6);
  assert.ok(h.writes[0].body.records.every(r => r.account === 'rank01' && r.result === 'failed'));
  assert.equal(h.writes[0].headers.Cookie, 'OPS_SID=test');
  assert.equal(h.writes[0].headers['X-Reset-Epoch'], '1');
  h.advance(300001);
  assert.equal(feed.stats().failedInWindow, 0);
});

test('background 每30秒1至2条；长时间运行内存有界', async () => {
  const h = harness();
  const feed = createLogsFeed({ fetch: h.fetch, now: h.clock });
  const ctx = { cookies: { sec01: 'OPS_SID=test' } };
  for (let i = 0; i < 150; i++) {
    await feed.background(ctx);
    await feed.background(ctx);
    h.advance(30000);
  }
  assert.equal(h.writes.length, 150);
  assert.ok(h.writes.every(w => w.body.records.length >= 1 && w.body.records.length <= 2));
  assert.ok(feed.stats().retainedEvents <= 128);
});

test('拒绝响应不计成功，不自动重发；新实例可继续发送', async () => {
  const h = harness();
  const ctx = { cookies: { sec01: 'OPS_SID=test' } };
  let calls = 0;
  const feed = createLogsFeed({ fetch: async (url, options) => {
    if (url.endsWith('/auth/me')) return h.fetch(url, options);
    calls++;
    return Response.json({ code: 'FORBIDDEN' }, { status: 403 });
  } });
  await assert.rejects(feed.error_burst(ctx, { eventId: 'denied' }));
  await assert.rejects(feed.error_burst(ctx, { eventId: 'denied' }));
  assert.equal(calls, 1);
  assert.equal(feed.stats().failedInWindow, 0);
  await createLogsFeed({ fetch: h.fetch }).error_burst(ctx);
  assert.equal(h.writes.length, 1);
});

test('自行登录保留Cookie，复位后刷新写入轮次；部分接收不计成功', async () => {
  let epoch = 1;
  let logins = 0;
  const epochs = [];
  const feed = createLogsFeed({ fetch: async (url, options) => {
    if (url.endsWith('/auth/login')) {
      logins++;
      assert.equal(JSON.parse(options.body).username, 'sec01');
      return Response.json({ code: 'OK', data: {} }, { headers: { 'Set-Cookie': 'OPS_SID=local; HttpOnly; Path=/' } });
    }
    assert.equal(options.headers.Cookie, 'OPS_SID=local');
    if (url.endsWith('/auth/me')) return Response.json({ code: 'OK', data: { reset_epoch: epoch } });
    epochs.push(options.headers['X-Reset-Epoch']);
    return Response.json({ code: 'OK', data: { accepted: epoch === 3 ? 5 : 6, failed: epoch === 3 ? 1 : 0, quarantined: 0 } });
  } });
  await feed.error_burst();
  epoch = 2;
  await feed.error_burst();
  epoch = 3;
  await assert.rejects(feed.error_burst());
  assert.equal(logins, 1);
  assert.deepEqual(epochs, ['1', '2', '3']);
  assert.equal(feed.stats().failedInWindow, 12);
});
