import createLogsFeed from './logs-core.mjs';

let feed;

function ensure(ctx) {
  if (!feed) {
    feed = createLogsFeed({
      baseUrl: ctx.base || ctx.baseUrl || 'http://127.0.0.1:18080',
      endpoint: '/api/v1/demo/inject/logs',
    });
  }
  return feed;
}

function soft(fn) {
  return fn().catch((error) => ({ demo_feed: true, status: 'error', message: String(error?.message || error) }));
}

export async function runEvent(ctx, event) {
  const f = ensure(ctx);
  if (event.kind === 'logs.error_burst') {
    return soft(() => f.error_burst({
      ...ctx,
      cookies: ctx.cookies,
      auth: ctx.auth,
    }, { account: event.params?.account || 'rank01', count: event.params?.count || 6 }));
  }
  if (event.kind === 'background') {
    return soft(() => f.background({ ...ctx }));
  }
  return { demo_feed: true, skipped: true };
}

export async function tick(ctx, t) {
  const active = (ctx.activeEvents || []).some((e) => e.kind === 'background');
  if (!active) return { demo_feed: true, tick: true };
  if (t % 30 !== 0) return { demo_feed: true, tick: true };
  return soft(() => ensure(ctx).background({ ...ctx }));
}

export { buildPayload, createLogsFeed } from './logs-core.mjs';
