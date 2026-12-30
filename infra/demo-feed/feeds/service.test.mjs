import test from 'node:test';
import assert from 'node:assert/strict';
import { ticket_flow, survey_submit, offboard_optional } from './service-core.mjs';

function context(handler) {
  const calls = [];
  return { cycleId: 1, stats: { skipped: [] }, calls,
    http: { async request(req) { calls.push(req); return handler(req); } } };
}
const ok = data => ({ status: 200, json: { code: 'OK', data } });
function ticketServer(r) {
  if (r.path.startsWith('/api/v1/portal/catalogs')) return ok({ nodes: [{ catalog_id: 'CAT1', flow_id: 'FL1', status: 'ONLINE', biz_scope: ['BIZ-001'] }] });
  if (r.path.startsWith('/api/v1/flows')) return ok({ items: [{ flow_id: 'FL1', flow_type: 'ENTRY', status: 'PUBLISHED' }] });
  if (r.path === '/api/v1/tickets') return ok({ ticket_no: 'TK1' });
  return ok({ ticket: { status: 'FINISHED' }, allowed_actions: [] });
}
test('creates one legal entry ticket per cycle, including concurrent calls', async () => {
  const ctx = context(ticketServer);
  await Promise.all([ticket_flow(ctx), ticket_flow(ctx)]);
  const writes = ctx.calls.filter(r => r.method === 'POST');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].username, 'apply01');
  assert.equal(writes[0].body.catalog_id, 'CAT1');
  assert.equal(writes[0].body.flow_id, 'FL1');
  assert.equal(writes[0].body.person_id, 'P000102');
  assert.ok(writes[0].body.plan_leave_date > writes[0].body.plan_entry_date);
  ctx.cycleId++;
  await ticket_flow(ctx);
  assert.equal(ctx.calls.filter(r => r.path === '/api/v1/tickets').length, 2);
});
test('business rejection and network failure are recorded without rejection', async () => {
  for (const failure of [() => ({ status: 422, json: { code: 'VALIDATION_FAILED' } }), () => { throw new Error('offline'); }]) {
    const ctx = context(failure);
    assert.match((await ticket_flow(ctx)).gap, /F03/);
    assert.equal(ctx.stats.skipped.length, 1);
  }
});
test('empty catalogs skip creation', async () => {
  const ctx = context(() => ok({ nodes: [], items: [] }));
  await ticket_flow(ctx);
  assert.equal(ctx.calls.filter(r => r.method === 'POST').length, 0);
  assert.equal(ctx.stats.skipped.length, 1);
});
test('survey uses answer id and actual dimensions with legal scores', async () => {
  const ctx = context(r => r.method === 'GET' ? ok({ items: [{ answer_id: 'ANS1', scale: 5, dimensions: [{ dim_id: 'X' }, { dim_id: 'Y' }, { dim_id: 'Z' }] }] }) : ok({}));
  await survey_submit(ctx);
  assert.deepEqual(ctx.calls[1], { username: 'apply01', method: 'POST', path: '/api/v1/surveys/ANS1/submit', body: { scores: { X: 5, Y: 5, Z: 5 }, suggestion: '服务处理及时' } });
});
test('empty or invalid pending surveys skip writes', async () => {
  for (const items of [[], [{ answer_id: 'A', scale: 0, dimensions: [] }]]) {
    const ctx = context(() => ok({ items }));
    await survey_submit(ctx);
    assert.equal(ctx.calls.filter(r => r.method === 'POST').length, 0);
    assert.equal(ctx.stats.skipped.length, 1);
  }
});
test('offboarding is opt in and skips without a reserved demonstration candidate', async () => {
  const ctx = context(() => { throw new Error('unexpected request'); });
  await offboard_optional(ctx, { kind: 'service.ticket' });
  await offboard_optional(ctx, { kind: 'service.offboard' });
  assert.equal(ctx.calls.length, 0);
  assert.equal(ctx.stats.skipped.length, 2);
});

test('advances with server action, stage and current version; catches approval rejection', async () => {
  let accepted = false;
  const ctx = context(r => {
    if (r.path.startsWith('/api/v1/flows')) assert.equal(r.username, 'desk01');
    if (r.path === '/api/v1/tickets/TK1') return ok({ ticket: { status: 'PROCESSING', row_version: accepted ? 8 : 7, current_stage_id: 'S1' }, allowed_actions: r.username === 'desk01' ? [accepted ? 'A09' : 'A07'] : [] });
    if (r.path.endsWith('/accept')) { accepted = true; return ok({}); }
    if (r.path.endsWith('/approve')) return { status: 422, json: { code: 'VALIDATION_FAILED' } };
    return ticketServer(r);
  });
  const result = await ticket_flow(ctx);
  assert.equal(result.ticket_no, 'TK1');
  assert.deepEqual(ctx.calls.find(r => r.path.endsWith('/accept')).body, { row_version: 7, stage_id: 'S1', action_code: 'A07' });
  assert.equal(ctx.calls.find(r => r.path.endsWith('/approve')).body.row_version, 8);
  assert.ok(ctx.stats.skipped.some(s => s.reason.includes('422')));
});

test('daily limit survives a new context with persisted service state', async () => {
  const ctx = context(ticketServer);
  ctx.now = () => '2026-12-30T12:00:00Z';
  for (let i = 0; i < 11; i++) { ctx.cycleId = i; await ticket_flow(ctx); }
  assert.equal(ctx.calls.filter(r => r.path === '/api/v1/tickets').length, 10);
  const restarted = context(ticketServer);
  Object.assign(restarted, { now: ctx.now, cycleId: 12, serviceState: JSON.parse(JSON.stringify(ctx.serviceState)) });
  assert.equal((await ticket_flow(restarted)).skipped, true);
  assert.equal(restarted.calls.length, 0);
});

test('reserved offboarding posts once even concurrently and across restart', async () => {
  const ctx = context(r => r.method === 'GET' ? ok({ items: [], total: 0 }) : ok({ offboard_id: 'OB1' }));
  ctx.offboardCandidate = { demo_reserved: true, person_id: 'P-DEMO', successor_user_id: 'U-DEMO' };
  await Promise.all([offboard_optional(ctx, { kind: 'service.offboard' }), offboard_optional(ctx, { kind: 'service.offboard' })]);
  assert.deepEqual(ctx.calls.find(r => r.method === 'POST'), { username: 'admin01', method: 'POST', path: '/api/v1/entry/offboarding', body: { person_id: 'P-DEMO', successor_user_id: 'U-DEMO', reason: '演示人员离场' } });
  assert.equal(ctx.calls.filter(r => r.method === 'POST').length, 1);
  const restarted = context(() => ok({ items: [{ person_id: 'P-DEMO' }], total: 1 }));
  restarted.offboardCandidate = ctx.offboardCandidate;
  await offboard_optional(restarted, { kind: 'service.offboard' });
  assert.equal(restarted.calls.filter(r => r.method === 'POST').length, 0);
});
