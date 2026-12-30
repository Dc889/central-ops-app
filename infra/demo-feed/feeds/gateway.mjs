import createGatewayFeed from './gateway-core.mjs';

let feed;

function ensure(ctx) {
  if (!feed) {
    const request = ctx.request || (async () => { throw new Error('缺少 request'); });
    feed = createGatewayFeed({
      request,
      gatewayUrls: [ctx.gateway || 'http://127.0.0.1:18081', ctx.base || 'http://127.0.0.1:18080'],
    });
  }
  return feed;
}

export async function runEvent(ctx, event) {
  try {
    const f = ensure(ctx);
    if (event.kind === 'gateway.mixed') return await f.runCycle({ mode: 'mixed' });
    if (event.kind === 'background') return await f.runCycle({ mode: 'background' });
    return { demo_feed: true, skipped: true };
  } catch (error) {
    return { demo_feed: true, status: 'error', message: String(error?.message || error) };
  }
}

export async function tick(ctx, t) {
  const active = (ctx.activeEvents || []).some((e) => e.kind === 'background');
  if (!active || t % 30 !== 0) return { demo_feed: true, tick: true };
  try {
    return await ensure(ctx).runCycle({ mode: 'background' });
  } catch (error) {
    return { demo_feed: true, status: 'error', message: String(error?.message || error) };
  }
}
