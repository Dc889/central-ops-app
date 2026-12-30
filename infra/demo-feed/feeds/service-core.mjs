// F03 邮件收件缺接口；不通过邮件配置或收件列表伪造邮件注入。
// 工单/问卷契约：verify-p3 P3-04（1-04、1-05、1-07）、7-04；离场：X-07～X-12。
// ctx.http.request({username, method, path, body}) 可注入已登录客户端，返回 {status,json}。
// 无注入客户端时使用 ctx.baseUrl、ctx.password 登录，写请求携带会话及复位轮次。
// ctx.cycleId 标识循环；ctx.serviceState 可由调度器持久化以保留限额与离场记录。
const GAP = 'F03 邮件收件缺接口';
const states = new WeakMap();
function state(ctx) {
  if (!states.has(ctx)) states.set(ctx, ctx.serviceState ??= { cycles: [], daily: {}, offboarded: [] });
  return states.get(ctx);
}
function skip(ctx, operation, reason) {
  ctx.stats ??= {};
  if (typeof ctx.stats.skipped === 'number') ctx.stats.skipped++;
  else (ctx.stats.skipped ??= []).push({ operation, reason });
  return { skipped: true, reason, gap: GAP };
}
function unwrap(response) {
  if (!response || response.status < 200 || response.status >= 300 || response.json?.code !== 'OK') {
    throw new Error(`HTTP ${response?.status ?? 'unknown'} ${response?.json?.code ?? 'INVALID_RESPONSE'}`);
  }
  return response.json.data;
}
async function request(ctx, username, method, path, body) {
  if (ctx.http?.request) return unwrap(await ctx.http.request({ username, method, path, ...(body === undefined ? {} : { body }) }));
  if (!ctx.baseUrl || !ctx.password) throw new Error('服务馈送缺少 baseUrl/password 或已登录 HTTP 客户端');
  async function raw(method, path, body, session) {
    const headers = { Accept: 'application/json', 'X-Request-Id': crypto.randomUUID() };
    if (session) headers.Cookie = session.cookie;
    if (session && method !== 'GET') headers['X-Reset-Epoch'] = String(session.epoch);
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(new URL(path, ctx.baseUrl), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(10000) });
    return { status: r.status, json: await r.json(), headers: r.headers };
  }
  // 每次建立短会话，避免重启或复位后复用旧轮次。
  const login = await raw('POST', '/api/v1/auth/login', { username, password: ctx.password });
  unwrap(login);
  const cookie = login.headers.get('set-cookie')?.match(/OPS_SID=[^;,]+/)?.[0];
  if (!cookie) throw new Error('登录未返回会话');
  const session = { cookie };
  try {
    session.epoch = unwrap(await raw('GET', '/api/v1/auth/me', undefined, session)).reset_epoch;
    if (!Number.isInteger(session.epoch)) throw new Error('登录未返回有效轮次');
    return unwrap(await raw(method, path, body, session));
  } finally {
    if (session.epoch !== undefined) await raw('POST', '/api/v1/auth/logout', {}, session).catch(() => {});
  }
}
function flatten(nodes) { return (nodes ?? []).flatMap(n => [n, ...flatten(n.children)]); }
const day = date => date.toISOString().slice(0, 10);

export async function ticket_flow(ctx) {
  try {
    const s = state(ctx);
    const now = new Date(ctx.now?.() ?? Date.now());
    const today = day(now);
    const cycle = String(ctx.cycleId ?? today);
    if (s.cycles.includes(cycle) || (s.daily[today] ?? 0) >= 10) return skip(ctx, 'ticket_flow', '工单创建达到循环或每日上限');
    // 请求前占用额度；网络结果未知时不重试创建。
    s.cycles.push(cycle);
    s.daily[today] = (s.daily[today] ?? 0) + 1;
    const catalogs = await request(ctx, 'apply01', 'GET', '/api/v1/portal/catalogs');
    const flows = await request(ctx, 'desk01', 'GET', '/api/v1/flows?flow_type=ENTRY&page_size=100');
    const catalog = flatten(catalogs.nodes).find(c => c.catalog_id && c.status === 'ONLINE' && flows.items?.some(f => f.flow_id === c.flow_id && f.flow_type === 'ENTRY' && f.status === 'PUBLISHED'));
    if (!catalog) return skip(ctx, 'ticket_flow', '没有可申请的已发布入场服务');
    const end = new Date(now); end.setUTCDate(end.getUTCDate() + 180);
    const created = await request(ctx, 'apply01', 'POST', '/api/v1/tickets', {
      ticket_type: 'ENTRY', catalog_id: catalog.catalog_id, flow_id: catalog.flow_id,
      biz_id: catalog.biz_scope?.[0] ?? 'BIZ-001', person_id: 'P000102',
      plan_entry_date: today, plan_leave_date: day(end), reason: '演示入场申请',
    });
    if (!created?.ticket_no) throw new Error('创建结果缺少工单编号');
    const path = '/api/v1/tickets/' + encodeURIComponent(created.ticket_no);
    for (let step = 0; step < 16; step++) {
      let moved = false;
      for (const role of ['desk01', 'audit01', 'audit02', 'ops01', 'ops03']) {
        try {
          const d = await request(ctx, role, 'GET', path);
          if (['FINISHED', 'CLOSED', 'ABORTED'].includes(d.ticket?.status)) return { ticket_no: created.ticket_no, status: d.ticket.status, gap: GAP };
          const action = ['A05', 'A07', 'A09'].find(a => d.allowed_actions?.includes(a));
          if (!action) continue;
          await request(ctx, role, 'POST', `${path}/${action === 'A09' ? 'approve' : 'accept'}`, {
            row_version: d.ticket.row_version, stage_id: d.ticket.current_stage_id, action_code: action,
            ...(action === 'A09' ? { comment: '演示材料审核通过' } : {}),
          });
          moved = true;
          break;
        } catch (error) { skip(ctx, 'ticket_flow.advance', error.message); }
      }
      if (!moved) { skip(ctx, 'ticket_flow.advance', '没有可推进的授权动作'); break; }
    }
    return { ticket_no: created.ticket_no, gap: GAP };
  } catch (error) { return skip(ctx, 'ticket_flow', error.message); }
}

export async function survey_submit(ctx) {
  try {
    const pending = await request(ctx, 'apply01', 'GET', '/api/v1/surveys/pending');
    const answer = pending.items?.[0];
    if (!answer) return skip(ctx, 'survey_submit', '没有待填写问卷');
    const dims = answer.dimensions;
    if (!answer.answer_id || !Number.isInteger(answer.scale) || answer.scale < 1 || !Array.isArray(dims) || dims.length < 3 || dims.some(d => !d.dim_id) || new Set(dims.map(d => d.dim_id)).size !== dims.length) return skip(ctx, 'survey_submit', '问卷维度或评分范围无效');
    await request(ctx, 'apply01', 'POST', `/api/v1/surveys/${encodeURIComponent(answer.answer_id)}/submit`, {
      scores: Object.fromEntries(dims.map(d => [d.dim_id, answer.scale])), suggestion: '服务处理及时',
    });
    return { answer_id: answer.answer_id, gap: GAP };
  } catch (error) { return skip(ctx, 'survey_submit', error.message); }
}

export async function offboard_optional(ctx, event = ctx.event) {
  if (event?.kind !== 'service.offboard') return skip(ctx, 'offboard_optional', '当前事件不触发离场');
  // 仅使用调度器明确预留的演示对象；不自动离场种子登录账号。
  const candidate = ctx.offboardCandidate;
  if (!candidate?.demo_reserved || !candidate.person_id || !candidate.successor_user_id) return skip(ctx, 'offboard_optional', '没有预留的可离场演示对象');
  try {
    const s = state(ctx);
    if (s.offboarded.includes(candidate.person_id)) return skip(ctx, 'offboard_optional', '该对象已处理或请求结果未知');
    s.offboarded.push(candidate.person_id);
    for (let page = 1; ; page++) {
      const records = await request(ctx, 'admin01', 'GET', `/api/v1/entry/offboarding?page=${page}&page_size=100`);
      if (records.items?.some(r => r.person_id === candidate.person_id)) return skip(ctx, 'offboard_optional', '该对象已有离场记录');
      if (!Array.isArray(records.items) || !Number.isInteger(records.total)) throw new Error('离场记录响应无效');
      if (page * 100 >= records.total) break;
      if (page >= 100) return skip(ctx, 'offboard_optional', '离场记录超出安全查询范围');
    }
    const result = await request(ctx, 'admin01', 'POST', '/api/v1/entry/offboarding', {
      person_id: candidate.person_id, successor_user_id: candidate.successor_user_id, reason: '演示人员离场',
    });
    return { offboard_id: result.offboard_id, gap: GAP };
  } catch (error) { return skip(ctx, 'offboard_optional', error.message); }
}

export default { ticket_flow, survey_submit, offboard_optional };
