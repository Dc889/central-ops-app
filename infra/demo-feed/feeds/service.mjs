import * as core from './service-core.mjs';

export async function runEvent(ctx, event) {
  const next = {
    ...ctx,
    baseUrl: ctx.baseUrl || ctx.base || 'http://127.0.0.1:18080',
    password: ctx.password || 'Mock@2026demo',
    event,
  };
  try {
    if (event.kind === 'service.ticket_flow') return await core.ticket_flow(next);
    if (event.kind === 'service.survey_submit') return await core.survey_submit(next);
    if (event.kind === 'service.offboard') return await core.offboard_optional(next, event);
    if (event.kind === 'background') return { demo_feed: true, skipped: true };
    return { demo_feed: true, skipped: true, reason: event.kind };
  } catch (error) {
    return { demo_feed: true, status: 'error', message: String(error?.message || error) };
  }
}

export async function tick() {
  return { demo_feed: true, tick: true };
}

export const ticket_flow = core.ticket_flow;
export const survey_submit = core.survey_submit;
export const offboard_optional = core.offboard_optional;
