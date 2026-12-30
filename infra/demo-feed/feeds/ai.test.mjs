import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiFeed } from './ai-core.mjs';

test('AI sends bounded agent/search/trial payloads and skips trial refusal', async () => {
  const calls = [];
  const feed = createAiFeed({ trial: true, request: async (...args) => { calls.push(args); return { status: args[2].endsWith('/trial') ? 403 : 200 }; } });
  const events = await feed.runCycle({ alert_id: 'AL-DEMO-001' });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], ['ops01', 'POST', '/api/v1/agents/high-risk-review/versions/1.0.0/runs', { alert_id: 'AL-DEMO-001' }]);
  assert.deepEqual(calls[1][3], { kb_ids: ['KB000001'], query: '高危命令' });
  assert.deepEqual(calls[2][3], { app_id: 'APP000001', input: '演示告警处置分析', declared_safe: true });
  assert.deepEqual(events.map(e => e.status), ['success', 'success', 'skipped']);
  assert.ok(events.every(e => e.latency_ms >= 0));
  calls.length = 0;
  await feed.runCycle();
  assert.deepEqual(calls[0][3], { logs: 'demo host: high risk command detected' });
  assert.equal(calls.filter(c => c[2].endsWith('/runs')).length, 1);
});

test('AI failures do not suppress search and overlapping cycles do not double agent runs', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const calls = [];
  const feed = createAiFeed({ user: 'sec01', request: async (...args) => { calls.push(args); if (args[2].endsWith('/runs')) { await gate; throw new Error('offline'); } return { status: 200 }; } });
  const first = feed.runCycle();
  assert.equal((await feed.runCycle())[0].status, 'skipped');
  release();
  assert.deepEqual((await first).map(e => e.status), ['failed', 'success']);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c[0] === 'sec01'));
});

test('AI closes without requests and a new instance can run again', async () => {
  let calls = 0;
  const options = { request: async () => { calls++; return { status: 200 }; } };
  const feed = createAiFeed(options);
  await feed.close();
  assert.equal((await feed.runCycle())[0].reason, 'closed');
  assert.equal(calls, 0);
  const restarted = createAiFeed(options);
  assert.deepEqual((await restarted.runCycle()).map(e => e.status), ['success', 'success']);
  assert.equal(calls, 2);
});
