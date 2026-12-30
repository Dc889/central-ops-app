import { randomUUID } from 'node:crypto';

// API-M11-006 / POST ingest/logs；用例 2-03、3-02、3-03。
export function buildPayload({ event = 'background', logType = 'BASTION', count = event === 'error_burst' ? 6 : 1, now = Date.now(), account = 'rank01' } = {}) {
  if (!['background', 'error_burst'].includes(event) || !['BASTION', 'APP_ACCESS', 'NGINX'].includes(logType)) throw new RangeError('不支持的日志事件或类型');
  if (!Number.isInteger(count) || count < 1 || count > 50) throw new RangeError('单批日志数量须为1至50');
  if (event === 'error_burst' && (logType !== 'BASTION' || count < 6)) throw new RangeError('异常事件须包含至少6条堡垒机日志');
  const failed = event === 'error_burst';
  const log_time = new Date(Number(now) + 8 * 3600000).toISOString().replace('Z', '+08:00');
  return { log_type: logType, source_addr: '10.99.0.33', records: Array.from({ length: count }, () => ({
    log_time, level: failed ? 'ERROR' : 'INFO', account,
    src_ip: '10.99.0.33', dst_ip: '10.10.1.1',
    action: logType === 'BASTION' ? 'login' : 'access',
    result: failed ? 'failed' : 'success',
    content: failed ? 'login failed' : logType === 'BASTION' ? 'login success' : 'request success',
    ...(logType === 'BASTION' ? {} : { method: 'GET', path: '/health', status: 200 }),
  })) };
}

export function createLogsFeed({ baseUrl = 'http://127.0.0.1:18080', fetch: request = globalThis.fetch, now = Date.now, endpoint = '/api/v1/ingest/logs' } = {}) {
  if (!['/api/v1/ingest/logs', '/api/v1/demo/inject/logs'].includes(endpoint)) throw new RangeError('不支持的日志接口');
  const base = new URL(baseUrl);
  if (base.hostname !== '127.0.0.1' || base.protocol !== 'http:') throw new RangeError('日志馈送仅支持本机 HTTP 服务');
  // 固定128槽环形计数，不保存日志正文，避免长期运行无限堆积。
  // 去重仅限当前进程最近128个事件；服务端无接入幂等契约，重启不保证去重。
  // 网络结果不确定时不自动重发，防止同一批日志重复入库。
  const ring = Array(128);
  let cursor = 0;
  let lastBackground = -Infinity;
  let sequence = 0;
  let tail = Promise.resolve();
  let ownCookie;

  async function call(path, { method = 'GET', body, cookie, epoch, id = randomUUID() } = {}) {
    const headers = { Accept: 'application/json', 'X-Request-Id': id };
    if (cookie) headers.Cookie = cookie;
    if (epoch !== undefined) headers['X-Reset-Epoch'] = String(epoch);
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await request(new URL(path, base).href, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000) });
    const json = await response.json();
    if (!response.ok || json.code !== 'OK') throw new Error(`日志请求失败：HTTP ${response.status} ${json.code ?? ''}`);
    return { data: json.data, headers: response.headers };
  }

  async function session(ctx) {
    let cookie = ctx.cookies?.sec01 || ownCookie;
    if (!cookie) {
      const login = await call('/api/v1/auth/login', { method: 'POST', body: { username: 'sec01', password: process.env.DEMO_FEED_PASSWORD || 'Mock@2026demo' } });
      const cookies = login.headers.getSetCookie?.() || [login.headers.get('set-cookie') || ''];
      cookie = cookies.map(c => c.match(/(?:^|,\s*)(OPS_SID=[^; ,]+)/)?.[1]).find(Boolean);
      if (!cookie) throw new Error('登录响应缺少会话');
      ownCookie = cookie;
    }
    // 每次写入前读取轮次；复位后使用调用方更新的会话，或重新登录。
    const me = await call('/api/v1/auth/me', { cookie });
    const epoch = me.data?.reset_epoch;
    if (!Number.isInteger(epoch) || epoch < 0) throw new Error('会话缺少有效复位轮次');
    return { cookie, epoch };
  }

  function send(event, ctx = {}, options = {}) {
    const run = tail.then(async () => {
      const time = now();
      const eventId = options.eventId ?? (event === 'background' ? `background:${Math.floor(time / 30000)}` : randomUUID());
      const key = `${event}:${eventId}`;
      const existing = ring.find(e => e?.key === key);
      if (existing) {
        if (existing.error) throw existing.error;
        return { skipped: true, reason: 'duplicate' };
      }
      if (event === 'background' && time - lastBackground < 30000) return { skipped: true, reason: 'interval' };
      const payload = buildPayload({ ...options, event, now: time, count: event === 'background' ? 1 + sequence % 2 : options.count ?? 6 });
      const auth = await session(ctx);
      const entry = { key, time, failed: 0 };
      ring[cursor] = entry;
      cursor = (cursor + 1) % ring.length;
      if (event === 'background') lastBackground = time;
      try {
        const { data } = await call(endpoint, { method: 'POST', body: payload, ...auth });
        if (data?.accepted !== payload.records.length || data.failed !== 0 || data.quarantined !== 0) throw new Error('日志批次未全部接收');
        entry.failed = event === 'error_burst' ? payload.records.length : 0;
        sequence++;
        return { event, count: payload.records.length, data };
      } catch (error) {
        entry.error = error;
        throw error;
      }
    });
    tail = run.catch(() => {});
    return run;
  }

  return {
    background: (ctx, options) => send('background', ctx, options),
    error_burst: (ctx, options) => send('error_burst', ctx, options),
    stats: () => ({ retainedEvents: ring.filter(Boolean).length, failedInWindow: ring.reduce((sum, e) => sum + (e && now() - e.time <= 300000 ? e.failed : 0), 0) }),
  };
}

export default createLogsFeed;
