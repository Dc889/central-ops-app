import { randomUUID } from 'node:crypto';

export function createHttp({ base = 'http://127.0.0.1:18080', fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const origin = new URL(base).origin;
  const cookies = new Map();
  let csrfToken;
  let resetEpoch;
  return {
    cookies,
    setSecurity(values = {}) { csrfToken = values.csrfToken; resetEpoch = values.resetEpoch; },
    async request(path, { method = 'GET', body, headers = {}, idempotencyKey, signal, ...rest } = {}) {
      const url = new URL(path, `${base}/`);
      if (url.origin !== origin) throw new Error('请求地址不属于当前服务');
      if (method.toUpperCase() !== 'GET' && /\/demo\/reset\/?$/.test(url.pathname)) {
        throw new Error('馈送服务禁止调用演示复位');
      }
      const outgoing = new Headers(headers);
      outgoing.set('Accept', 'application/json');
      outgoing.set('X-Request-Id', idempotencyKey ?? randomUUID());
      if (idempotencyKey) outgoing.set('Idempotency-Key', idempotencyKey);
      const cookie = [...cookies].filter(([name]) => name !== 'OPS_CONSOLE_SID' || url.pathname.startsWith('/api/v1/demo/'))
        .map(([k, v]) => `${k}=${v}`).join('; ');
      if (cookie) outgoing.set('Cookie', cookie);
      if (body !== undefined) outgoing.set('Content-Type', 'application/json');
      if (csrfToken) outgoing.set('X-CSRF-Token', csrfToken);
      if (resetEpoch !== undefined) outgoing.set('X-Reset-Epoch', String(resetEpoch));
      let response;
      try {
        const timeout = AbortSignal.timeout(timeoutMs);
        response = await fetchImpl(url, { ...rest, method, headers: outgoing,
          body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      } catch { throw new Error('请求失败：服务不可达、请求超时或连接中断'); }
      for (const item of response.headers.getSetCookie?.() ?? []) {
        const pair = item.split(';', 1)[0];
        const index = pair.indexOf('=');
        if (index > 0) cookies.set(pair.slice(0, index), pair.slice(index + 1));
      }
      if (response.headers.has('X-CSRF-Token')) csrfToken = response.headers.get('X-CSRF-Token');
      if (response.headers.has('X-Reset-Epoch')) resetEpoch = response.headers.get('X-Reset-Epoch');
      if (!response.ok) throw new Error(`请求被拒绝：状态码 ${response.status}`);
      if (response.status === 204) return null;
      try { return await response.json(); }
      catch { throw new Error('响应无效：服务未返回合法 JSON'); }
    },
  };
}
