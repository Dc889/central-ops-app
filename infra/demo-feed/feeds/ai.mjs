import createAiFeed from './ai-core.mjs';

let feed;

function ensure(ctx) {
  if (!feed) {
    feed = createAiFeed({
      request: ctx.request || (async () => { throw new Error('缺少 request'); }),
      user: 'ops01',
      trial: true,
    });
  }
  return feed;
}

export async function runEvent(ctx, event) {
  try {
    if (event.kind === 'ai.agent_run') {
      return await ensure(ctx).runCycle({ alert_id: event.params?.alert_id });
    }
    return { demo_feed: true, skipped: true };
  } catch (error) {
    return { demo_feed: true, status: 'error', message: String(error?.message || error) };
  }
}

export async function tick() {
  return { demo_feed: true, tick: true };
}
