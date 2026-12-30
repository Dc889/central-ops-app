#!/usr/bin/env node
// HTTP 冒烟证据不等同于完整故事线验收；默认保留业务数据。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const API = (process.env.API_BASE || 'http://127.0.0.1:18080').replace(/\/+$/, '');
const COLLECTOR = (process.env.COLLECTOR_BASE || 'http://127.0.0.1:18081').replace(/\/+$/, '');
const PASSWORD = process.env.VERIFY_PASSWORD || process.env.MOCK_PASSWORD || 'Mock@2026demo';
const allowReset = process.argv.includes('--allow-reset');
const story = process.argv.includes('--story');
const readiness = [];
const sessions = new Map();
const results = [];
let sampledHost;
class Skip extends Error {}
const skip = reason => { throw new Skip(reason); };
const need = user => {
  assert(sessions.has(user), `${user} 登录前置失败`);
  return sessions.get(user);
};

async function request(path, { user, session, method = 'GET', body, headers = {}, base = API, timeout = 5000 } = {}) {
  const s = session || (user ? need(user) : null);
  const requestId = randomUUID();
  const h = { Accept: 'application/json', 'X-Request-Id': requestId };
  if (s) h.Cookie = s.cookie;
  if (s && method !== 'GET') h['X-Reset-Epoch'] = String(s.epoch);
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const start = performance.now();
  const r = await fetch(base + path, { method, headers: { ...h, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { /* 非 JSON 响应由断言报告。 */ }
  return { status: r.status, json, headers: r.headers, ms: performance.now() - start, requestId };
}
function ok(r) {
  assert.equal(r.status, 200, `HTTP ${r.status}，期望 200`);
  assert.equal(r.json?.code, 'OK', '成功信封 code 必须为 OK');
  assert(r.json.data !== null && r.json.data !== undefined, '缺少 data');
  return r.json.data;
}
function rows(d) {
  const list = Array.isArray(d) ? d : d?.items;
  assert(Array.isArray(list), '缺少列表 items');
  return list;
}
async function get(path, user = 'admin01') { return ok(await request('/api/v1' + path, { user })); }
async function login(user) {
  const r = await request('/api/v1/auth/login', { method: 'POST', body: { username: user, password: PASSWORD } });
  ok(r);
  const cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => c.startsWith('OPS_SID=')).join('; ');
  assert(cookie, '未下发 OPS_SID');
  const s = { cookie, epoch: 0 };
  const me = ok(await request('/api/v1/auth/me', { session: s }));
  assert(Number.isInteger(me.reset_epoch), '缺少 reset_epoch');
  s.epoch = me.reset_epoch;
  sessions.set(user, s);
  return me;
}
async function test(id, name, run) {
  const start = performance.now();
  let status = 'PASS', reason = '';
  try { await run(); } catch (e) {
    status = e instanceof Skip ? 'SKIP' : 'FAIL';
    reason = String(e.message).replace(/[\r\n]+/g, ' ').slice(0, 400);
  }
  const ms = Math.round(performance.now() - start);
  results.push({ id, name, status, ms, reason });
  console.log(`${status} ${id} ${name} ${ms}ms${reason ? ' | ' + reason : ''}`);
}

console.log(`P6 HTTP 跨模块核验 API_BASE=${API} COLLECTOR_BASE=${COLLECTOR} allow-reset=${allowReset}`);
const unknown = process.argv.slice(2).filter(a => !['--allow-reset', '--story'].includes(a));
if (unknown.length) {
  console.error('未知参数：' + unknown.join(', '));
  process.exitCode = 1;
} else {
  await test('T-03/API-M01-008', '后端健康与两秒响应', async () => {
    const r = await request('/api/v1/health');
    assert.equal(ok(r).status, 'UP');
    assert(r.ms <= 2000, `健康响应 ${Math.round(r.ms)}ms 超过 2000ms`);
  });
  await test('T-03/collector', '采集器健康与两秒响应', async () => {
    const r = await request('/health', { base: COLLECTOR });
    assert.equal(r.status, 200);
    assert(['ok', 'UP'].includes(r.json?.status), '采集服务健康状态异常');
    if ('running' in r.json) assert.equal(r.json.running, true);
    if ('paused' in r.json) assert.equal(r.json.paused, false);
    assert(r.ms <= 2000, `采集器响应 ${Math.round(r.ms)}ms 超过 2000ms`);
  });
  for (const user of ['admin01', 'sec01', 'ops01', 'desk01', 'guest01']) {
    await test('T-01/API-M01-001~002', `${user} 登录及轮次`, () => login(user));
  }
  await test('T-01/API-M11-006', 'sec01 直接注入被拒绝', async () => {
    const r = await request('/api/v1/demo/inject/logs', { user: 'sec01', method: 'POST', body: { log_type: 'BASTION', records: [] } });
    assert.equal(r.status, 403);
    assert.equal(r.json?.code, 'FORBIDDEN');
  });
  await test('X-01/T-05/API-M02-004', 'CMDB 配置项及分页完整性', async () => {
    const ids = new Set();
    let hosts = 0;
    let total;
    for (let page = 1; page <= 10; page++) {
      const d = await get(`/cmdb/cis?page=${page}&page_size=100`);
      assert(Number.isInteger(d.total) && d.total >= 34, '配置项总数不足 34');
      if (total !== undefined) assert.equal(d.total, total, '分页总数不一致');
      total = d.total;
      for (const ci of rows(d)) {
        assert(ci.ci_id, '配置项缺少编号');
        assert(!ids.has(ci.ci_id), '分页出现重复主机');
        ids.add(ci.ci_id);
        if (ci.ci_type === 'HOST') hosts++;
      }
      if (ids.size >= total) break;
      assert(d.items.length > 0, '分页提前结束');
    }
    assert.equal(ids.size, total);
    assert(ids.has('HOST000003'));
    assert(hosts >= 20, 'HOST 配置项不足 20 台');
  });
  await test('X-01/X-04/mon-cards', '算力卡最新采样及双卡主机', async () => {
    const items = rows(await get('/mon/cards/latest?metric_code=accel_temp', 'ops01'));
    const cards = new Set();
    const slots = new Map();
    for (const item of items) {
      assert(item.ci_id && item.card_id, '采样缺少主机或算力卡编号');
      assert(Number.isInteger(item.slot_no) && item.slot_no >= 1 && item.slot_no <= 8, '采样卡槽无效');
      assert(Number.isFinite(item.value) && item.collected_at, '采样缺少时间或数值');
      assert(!cards.has(item.card_id), '最新采样存在重复算力卡');
      cards.add(item.card_id);
      if (!slots.has(item.ci_id)) slots.set(item.ci_id, new Set());
      slots.get(item.ci_id).add(item.slot_no);
    }
    assert(cards.size >= 100, '有采样的算力卡不足 100 张');
    sampledHost = [...slots].find(([, values]) => values.has(1) && values.has(2))?.[0];
    assert(sampledHost, '没有同时具备 1、2 号卡采样的主机');
  });
  await test('X-01/T-05/API-M02-005', '故事主机详情身份一致', async () => {
    const d = await get('/cmdb/cis/HOST000003');
    const h = d.ci;
    assert(h, '详情缺少 ci');
    assert.equal(h.ci_id, 'HOST000003');
    assert.equal(h.ci_type, 'HOST');
    assert(h.biz_id && h.ci_name, '主机缺少业务或名称');
  });
  for (const [id, name, path, user] of [
    ['X-04', '监控指标', '/mon/metrics?page_size=100', 'ops01'],
    ['X-04', '采集任务', '/mon/tasks?page_size=20', 'ops01'],
    ['X-04', '监控策略', '/mon/policies?page_size=20', 'admin01'],
    ['X-03', '日志清洗规则', '/log/clean-rules?page_size=100', 'sec01'],
    ['X-03', '日志脱敏规则', '/log/mask-rules?page_size=20', 'sec01'],
    ['X-03', '告警列表', '/alerts?scope=ALL&page_size=20', 'ops01'],
    ['X-06/T-01', '模型列表', '/llm/models?page_size=20', 'sec01'],
    ['X-06/T-01', '应用列表', '/apps?page_size=20', 'sec01'],
    ['X-06/T-01', '智能体列表', '/agents?page_size=20', 'sec01'],
    ['X-06/T-01', '知识库列表', '/kb?page_size=20', 'sec01'],
    ['X-05', '大屏模板', '/vis/templates?page_size=20', 'admin01'],
    ['X-05', '大屏实例', '/vis/screens?page_size=20', 'admin01'],
    ['X-05', '演示舱', '/vis/cockpits?page_size=20', 'admin01'],
    ['X-05', '报表目录', '/rpt/folders', 'sec01'],
  ]) await test(id, name + '只读冒烟', async () => { rows(await get(path, user)); });
  for (const slot of [1, 2]) await test('X-04/mon-series', `主机单卡曲线 slot_no=${slot}`, async () => {
    assert(sampledHost, '缺少双卡采样主机');
    const d = await get(`/mon/series?metric_code=accel_temp&ci_id=${encodeURIComponent(sampledHost)}&slot_no=${slot}`, 'ops01');
    assert.equal(d.ci_id, sampledHost);
    assert.equal(d.slot_no, slot);
    assert(Array.isArray(d.points) && d.points.length > 0, '曲线没有采样点');
    assert(d.points.every(p => Number.isFinite(p.value) && p.ts), '曲线点缺少时间或数值');
  });
  await test('X-04/mon-series', '非法卡槽拒绝', async () => {
    const r = await request('/api/v1/mon/series?metric_code=accel_temp&ci_id=HOST000003&slot_no=0', { user: 'ops01' });
    assert.equal(r.status, 422);
  });
  await test('X-03/log-search', '日志检索只读查询', async () => {
    rows(ok(await request('/api/v1/logs/search', { user: 'sec01', method: 'POST', body: { filter: {}, range: {}, page: 1, page_size: 20 } })));
  });
  await test('T-01/auth', '匿名查询工单被拒绝', async () => {
    assert.equal((await request('/api/v1/tickets')).status, 401);
  });
  async function probe(id, name, run) {
    await test(id, name, async () => {
      try { await run(); } catch (e) {
        if (e instanceof Skip) throw e;
        skip(`可选能力未就绪（不计入原有验收）：${e.message}`);
      }
    });
    readiness.push(results.at(-1));
  }
  async function optionalGet(path, user) {
    const r = await request('/api/v1' + path, { user });
    if ([404, 405].includes(r.status)) skip(`GET ${path} HTTP ${r.status}：接口未上线或未提供此查询方法，待后端提供`);
    return ok(r);
  }
  for (const user of ['apply01', 'super01']) {
    await probe('T-01/story-account', `${user} 故事线账号`, () => login(user));
  }
  for (const host of ['HOST000001', 'HOST000002', 'HOST000003']) {
    await probe('X-04/story-latest', `${host} 单卡实时采集`, async () => {
      const items = rows(await optionalGet(`/mon/cards/latest?metric_code=accel_temp&ci_ids=${host}`, 'ops01'));
      const card = items.find(p => p.ci_id === host && p.slot_no === 1);
      assert(card?.card_id && Number.isFinite(card.value), '缺少 1 号卡实时指标');
      const age = Date.now() - Date.parse(card.collected_at);
      assert(Number.isFinite(age) && age >= -60000 && age <= 120000, '采样时间无效或超过两分钟');
    });
    await probe('X-04/story-series', `${host} 单卡曲线`, async () => {
      const d = await optionalGet(`/mon/series?metric_code=accel_temp&ci_id=${host}&slot_no=1`, 'ops01');
      assert.equal(d.ci_id, host);
      assert.equal(d.slot_no, 1);
      assert(Array.isArray(d.points) && d.points.length > 0, '曲线没有采样点');
      assert(d.points.every(p => Number.isFinite(p.value) && Number.isFinite(Date.parse(p.ts))), '曲线点无有效时间或数值');
    });
  }
  await probe('C07/API-M11-005', '演示控制台复位状态', async () => {
    const r = await request('/api/v1/demo/reset/status', { user: 'admin01' });
    if ([404, 405].includes(r.status)) skip(`GET /demo/reset/status HTTP ${r.status}：查询接口未上线，待后端提供`);
    if ([401, 403].includes(r.status)) skip(`HTTP ${r.status}：需独立 OPS_CONSOLE_SID 会话；业务会话不能核实复位就绪度，请在控制台检查`);
    const d = ok(r);
    assert(Number.isInteger(d.reset_epoch), '状态缺少 reset_epoch');
    assert.equal(d.paused, false, '后台处于暂停状态');
  });
  for (const [name, path, user] of [
    ['待填问卷', '/surveys/pending', 'apply01'],
    ['离场交接', '/entry/offboarding', 'admin01'],
  ]) await probe('X-01/X-07/story', name + '查询就绪度', async () => {
    rows(await optionalGet(path, user));
  });
  if (story) {
    console.log('\n故事线关键前置检查（查询成功不替代完整闭环验收）');
    for (const user of ['admin01', 'sec01', 'ops01', 'desk01', 'apply01', 'super01']) {
      console.log(`${sessions.has(user) ? '已就绪' : '未就绪'} 账号 ${user}`);
    }
    console.log('人工前置 wanglei：入场后生成并激活；复位基线没有该账号，不尝试创建或激活');
    for (const r of readiness) console.log(`${r.status === 'PASS' ? '已就绪' : r.status === 'SKIP' ? '待核实/待后端提供' : '未就绪'} ${r.name}${r.reason ? '：' + r.reason : ''}`);
    console.log('待人工验证 POST /api/v1/demo/reset：只读模式不触发一键复位，需控制台会话、七步 SUCCESS、diff=[] 及三十秒证据');
    console.log('待人工验证 STORY-1 入场激活、STORY-2 问卷提交、STORY-3 限流；HTTP 查询不能证明业务闭环\n');
  }
  await test('T-04', '断网及本地模型备用路线', () => skip('需人工断开外网后执行完整路线并确认本地备用模型；HTTP 可达不证明断网可用'));
  for (let n = 1; n <= 14; n++) {
    const id = `X-${String(n).padStart(2, '0')}`;
    await test(id, '完整跨模块故事线', () => skip(n <= 7
      ? '需独立基线按 X-01～X-07 同轮执行入场、日志注入、对账及离场；只读冒烟不替代完整验收'
      : '需逐例独立复位及 FX 夹具，涉及账号、授权或交接状态变更'));
  }
  await test('T-01', '五分钟剧本与七次限流', () => skip('需人工逐项展示 34 项功能并计时，核对 STORY-3 七次 429 及后续调试'));
  await test('T-02', '十分钟剧本', () => skip('需独立复位后计时并核对 STORY-2 与低分回访'));
  await test('T-05', '五项激活断言及十五秒告警', () => skip('需完成 STORY-1 激活并注入 TEMP-1，不能由主机只读检查推定'));

  await test('C07/API-M11-004~005', '七步复位与三十秒时限', async () => {
    if (!allowReset) skip('未传 --allow-reset，保留现场；复位会清除当前演示数据');
    assert(!results.some(r => r.status === 'FAIL'), '前置检查失败，保留现场并拒绝复位');
    const old = need('admin01');
    const c = await request('/api/v1/demo/login', { user: 'admin01', method: 'POST', body: { username: 'admin01', password: PASSWORD } });
    assert.equal(ok(c).ok, true);
    const cookie = c.headers.getSetCookie().map(v => v.split(';')[0]).find(v => v.startsWith('OPS_CONSOLE_SID='));
    assert(cookie, '缺少控制台 Cookie');
    const consoleSession = { cookie, epoch: old.epoch };
    const start = performance.now();
    const deadline = start + 30000;
    const job = ok(await request('/api/v1/demo/reset', { session: consoleSession, method: 'POST', body: {}, timeout: 30000 }));
    assert(job.reset_job_id && job.task_cred, '缺少复位任务编号或凭据');
    let done;
    while (performance.now() < deadline) {
      done = ok(await request('/api/v1/demo/reset/' + encodeURIComponent(job.reset_job_id), {
        session: consoleSession, headers: { 'X-Reset-Cred': job.task_cred }, timeout: Math.max(1, Math.ceil(deadline - performance.now())),
      }));
      assert.notEqual(done.status, 'FAILED', '复位任务失败');
      if (done.status === 'SUCCESS') break;
      assert(['RUNNING', 'WAITING'].includes(done.status), '未知复位状态');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert(performance.now() <= deadline, '复位超过 30000ms');
    assert.equal(done?.status, 'SUCCESS');
    assert.equal(done.step, 7);
    assert.deepEqual(done.diff, []);
    assert.equal((await request('/api/v1/auth/me', { session: old })).status, 401);
    const me = await login('admin01');
    assert.equal(me.reset_epoch, old.epoch + 1);
  });
  await test('C07', '复位后三次路线一致及重启恢复', () => skip('需连续三次完整路线及服务重启证据；单次七步复位不替代此项'));
  for (const [user, session] of sessions) await test('cleanup', `${user} 注销验证会话`, async () => {
    const me = await request('/api/v1/auth/me', { session });
    if (me.status === 401) return;
    ok(me);
    ok(await request('/api/v1/auth/logout', { session, method: 'POST', body: {} }));
    assert.equal((await request('/api/v1/auth/me', { session })).status, 401);
  });
  const count = status => results.filter(r => r.status === status).length;
  console.log(`P6 汇总 PASS=${count('PASS')} FAIL=${count('FAIL')} SKIP=${count('SKIP')} TOTAL=${results.length}`);
  process.exitCode = count('FAIL') ? 1 : 0;
}
