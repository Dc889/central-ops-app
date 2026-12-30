// 算力温度剧本：经采集端控制口逐步升温/回落。
const BASE = 'http://127.0.0.1:8095';

async function control(ctx, path, body) {
  const base = (ctx.control || ctx.controlUrl || BASE).replace(/\/+$/, '');
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!res.ok) throw new Error('采集控制口 ' + path + ' HTTP ' + res.status);
  return json;
}

function hostSlot(event) {
  const p = event?.params || {};
  return {
    host_id: p.host || p.ci_id || p.host_id || 'HOST000004',
    card_no: Number(p.slot ?? p.slot_no ?? p.card_no ?? 2),
  };
}

export async function runEvent(ctx, event) {
  try {
    const { host_id, card_no } = hostSlot(event);
    const p = event.params || {};
    if (event.kind === 'compute.ramp') {
      const from = Number(p.from ?? 60);
      const to = Number(p.to ?? 92);
      const sec = Math.max(1, Math.round(Number(event.duration_sec ?? p.duration_sec ?? 120)));
      await control(ctx, '/control/temp', { host_id, card_no, ramp_from: from, ramp_to: to, ramp_sec: sec });
      return { demo_feed: true, action: 'ramp', host_id, card_no, from, to, sec };
    }
    if (event.kind === 'compute.hold') {
      const temperature = Number(p.temperature ?? p.temp ?? 92);
      await control(ctx, '/control/temp', { host_id, card_no, temperature });
      return { demo_feed: true, action: 'hold', host_id, card_no, temperature };
    }
    if (event.kind === 'compute.cool') {
      const from = Number(p.from ?? 92);
      const to = Number(p.to ?? 60);
      const sec = Math.max(1, Math.round(Number(event.duration_sec ?? p.duration_sec ?? 90)));
      await control(ctx, '/control/temp', { host_id, card_no, ramp_from: from, ramp_to: to, ramp_sec: sec });
      return { demo_feed: true, action: 'cool', host_id, card_no, from, to, sec };
    }
    if (event.kind === 'background' || event.kind === 'clock.reset' || event.kind === 'status.snapshot') {
      return { demo_feed: true, skipped: true, reason: event.kind };
    }
    return { demo_feed: true, skipped: true, reason: 'unknown_kind' };
  } catch (error) {
    return { demo_feed: true, status: 'error', message: String(error?.message || error) };
  }
}

export async function tick() {
  return { demo_feed: true, tick: true };
}
