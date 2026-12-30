import { setTimeout } from 'node:timers/promises';
import { createLogsFeed } from './feeds/logs-core.mjs';

// node infra/demo-feed/logs-cli.mjs background [BASTION|APP_ACCESS|NGINX]
// node infra/demo-feed/logs-cli.mjs error_burst
// background 持续每30秒发送；error_burst 单次发送6条，Ctrl+C 停止。
const [event = 'background', logType = 'BASTION'] = process.argv.slice(2);
const controller = new AbortController();
process.once('SIGINT', () => controller.abort());
process.once('SIGTERM', () => controller.abort());
try {
  if (!['background', 'error_burst'].includes(event)) throw new RangeError('事件须为 background 或 error_burst');
  const feed = createLogsFeed();
  const ctx = { cookies: { sec01: process.env.DEMO_FEED_COOKIE } };
  do {
    const result = await feed[event](ctx, { logType });
    console.log(JSON.stringify(result));
    if (event === 'error_burst' || controller.signal.aborted) break;
    await setTimeout(30000, undefined, { signal: controller.signal });
  } while (!controller.signal.aborted);
} catch (error) {
  if (error.name !== 'AbortError') {
    console.error(error.message);
    process.exitCode = 1;
  }
}
