/** request(user, method, path, body) returns { status, data } or { status, json }. */
export function createGatewayFeed({ request, fetch: fetchGateway = globalThis.fetch,
  gatewayUrls = ['http://127.0.0.1:18081', 'http://127.0.0.1:18080'],
  appCode = 'duty-assistant', timeoutMs = 15000 } = {}) {
  if (typeof request !== 'function' || typeof fetchGateway !== 'function') throw new TypeError('request and fetch required');
  if (!Array.isArray(gatewayUrls) || !gatewayUrls.length) throw new TypeError('gatewayUrls required');
  let credential, attempted = false, closed = false, active;
  const skipped = reason => [{ feed: 'gateway', status: 'skipped', reason }];
  async function cycle({ mode = 'background' } = {}) {
    if (!['background', 'mixed'].includes(mode)) throw new RangeError('invalid mode');
    if (!credential) {
      if (attempted) return skipped('credential_limit');
      attempted = true;
      try {
        const r = await request('sec01', 'POST', '/api/v1/gw/apps/GWAPP000001/credentials', {});
        const data = r.data ?? r.json?.data;
        if (r.status < 200 || r.status >= 300 || (r.json?.code && r.json.code !== 'OK') || !data?.secret || !data?.credential_id) {
          return [{ feed: 'gateway', status: 'failed', reason: 'credential_unavailable' }];
        }
        credential = data;
      } catch { return [{ feed: 'gateway', status: 'failed', reason: 'credential_unavailable' }]; }
    }
    const events = [];
    for (const invalid of mode === 'mixed' ? [false, true] : [false]) {
      const start = performance.now();
      let status = 'failed', http_status;
      for (const base of gatewayUrls) {
        try {
          const response = await fetchGateway(base.replace(/\/+$/, '') + '/gw/hosts', {
            method: 'GET', headers: { 'X-App-Code': appCode,
              'X-App-Secret': invalid ? credential.secret + '-invalid' : credential.secret },
            signal: AbortSignal.timeout(timeoutMs), redirect: 'manual',
          });
          http_status = response.status;
          await response.body?.cancel();
          status = invalid ? ([401, 403].includes(http_status) ? 'rejected' : 'failed')
            : (http_status >= 200 && http_status < 300 ? 'success' : 'failed');
          break;
        } catch { /* Transport failure permits the next configured endpoint. */ }
      }
      events.push({ feed: 'gateway', action: invalid ? 'invalid_secret' : 'hosts', status,
        ...(http_status === undefined ? {} : { http_status }), latency_ms: performance.now() - start });
    }
    return events;
  }
  return {
    runCycle(options) {
      if (closed) return Promise.resolve(skipped('closed'));
      if (active) return Promise.resolve(skipped('busy'));
      active = cycle(options).finally(() => { active = undefined; });
      return active;
    },
    async close() {
      closed = true;
      await active;
      if (!credential) return [];
      const r = await request('sec01', 'POST', '/api/v1/gw/credentials/' + encodeURIComponent(credential.credential_id) + '/revoke', {});
      if (!(r.status >= 200 && r.status < 300) || (r.json?.code && r.json.code !== 'OK')) {
        return [{ feed: 'gateway', action: 'revoke', status: 'failed' }];
      }
      credential = undefined;
      return [{ feed: 'gateway', action: 'revoke', status: 'success' }];
    },
  };
}

export default createGatewayFeed;
