/** request(user, method, path, body) owns session, reset epoch and request ID headers. */
export function createAiFeed({ request, user = 'ops01', kbIds = ['KB000001'],
  trial = false, modelId = 'llm-private-chat', appId = 'APP000001' } = {}) {
  if (typeof request !== 'function') throw new TypeError('request required');
  if (!['ops01', 'sec01'].includes(user)) throw new RangeError('invalid user');
  if (!Array.isArray(kbIds) || !kbIds.length) throw new TypeError('kbIds required');
  const ids = [...kbIds];
  let active = false, closed = false;
  async function invoke(action, path, body, optional = false) {
    const start = performance.now();
    let status = optional ? 'skipped' : 'failed', http_status;
    try {
      const r = await request(user, 'POST', path, body);
      http_status = r.status;
      if (http_status >= 200 && http_status < 300 && (!r.json?.code || r.json.code === 'OK')) status = 'success';
    } catch { /* Events contain no response payloads or session secrets. */ }
    return { feed: 'ai', action, status, ...(http_status === undefined ? {} : { http_status }),
      latency_ms: performance.now() - start };
  }
  return {
    async runCycle({ alert_id } = {}) {
      if (closed || active) return [{ feed: 'ai', status: 'skipped', reason: closed ? 'closed' : 'busy' }];
      active = true;
      try {
        const events = [await invoke('agent_run', '/api/v1/agents/high-risk-review/versions/1.0.0/runs',
          alert_id ? { alert_id } : { logs: 'demo host: high risk command detected' })];
        events.push(await invoke('kb_search', '/api/v1/kb/search', { kb_ids: [...ids], query: '高危命令' }));
        if (trial) events.push(await invoke('model_trial', '/api/v1/llm/models/' + encodeURIComponent(modelId) + '/trial',
          { app_id: appId, input: '演示告警处置分析', declared_safe: true }, true));
        return events;
      } finally { active = false; }
    },
    async close() { closed = true; return []; },
  };
}

export default createAiFeed;
