import test from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayFeed } from './gateway-core.mjs';

test('gateway reuses one credential, mixes rejected calls and revokes on close', async () => {
  const requests = [], calls = [];
  const feed = createGatewayFeed({
    request: async (...args) => { requests.push(args); return { status: 200, data: { secret: 'temporary', credential_id: 'C1' } }; },
    fetch: async (url, options) => { calls.push({ url, ...options }); return { status: options.headers['X-App-Secret'] === 'temporary' ? 200 : 401 }; },
  });
  const a = await feed.runCycle();
  const b = await feed.runCycle({ mode: 'mixed' });
  assert.equal(a[0].status, 'success');
  assert.deepEqual(b.map(e => e.status), ['success', 'rejected']);
  assert.ok([...a, ...b].every(e => e.latency_ms >= 0));
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], ['sec01', 'POST', '/api/v1/gw/apps/GWAPP000001/credentials', {}]);
  assert.equal(calls[0].url, 'http://127.0.0.1:18081/gw/hosts');
  assert.equal(calls[0].headers['X-App-Code'], 'duty-assistant');
  assert.equal(calls.length, 3);
  await feed.close();
  await feed.close();
  assert.equal(requests[1][2], '/api/v1/gw/credentials/C1/revoke');
  assert.equal(requests.length, 2);
  assert.deepEqual(await feed.runCycle(), [{ feed: 'gateway', status: 'skipped', reason: 'closed' }]);
});

test('gateway falls back only on transport failure and caps credential attempts', async () => {
  const urls = [];
  const feed = createGatewayFeed({ request: async () => ({ status: 200, data: { secret: 'temporary', credential_id: 'C1' } }),
    fetch: async url => { urls.push(url); if (urls.length === 1) throw new Error('offline'); return { status: 200 }; } });
  assert.equal((await feed.runCycle())[0].status, 'success');
  assert.equal(urls[1], 'http://127.0.0.1:18080/gw/hosts');
  let attempts = 0;
  const denied = createGatewayFeed({ request: async () => { attempts++; return { status: 403 }; } });
  assert.equal((await denied.runCycle())[0].status, 'failed');
  assert.equal((await denied.runCycle())[0].status, 'skipped');
  assert.equal(attempts, 1);
});

test('gateway prevents overlapping issuance and does not retry HTTP refusal', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  let issued = 0, invoked = 0;
  const options = {
    request: async () => { issued++; await gate; return { status: 200, data: { secret: 'temporary', credential_id: 'C1' } }; },
    fetch: async () => { invoked++; return { status: 403 }; },
  };
  const feed = createGatewayFeed(options);
  const first = feed.runCycle();
  assert.equal((await feed.runCycle())[0].reason, 'busy');
  release();
  assert.equal((await first)[0].status, 'failed');
  assert.equal(issued, 1);
  assert.equal(invoked, 1);
  const restarted = createGatewayFeed(options);
  await restarted.runCycle();
  assert.equal(issued, 2);
});
