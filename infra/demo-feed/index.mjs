import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { Scheduler, loadTimeline } from './scheduler.mjs';
import { createAuth } from './lib/auth.mjs';
import { createHttp } from './lib/http.mjs';
import { startServer } from './server.mjs';

async function createUserRequest(base, password = 'Mock@2026demo') {
  const sessions = new Map();
  async function ensure(username) {
    if (sessions.has(username)) return sessions.get(username);
    const loginRes = await fetch(new URL('/api/v1/auth/login', base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username, password }),
      redirect: 'manual',
    });
    const loginJson = await loginRes.json().catch(() => ({}));
    if (!loginRes.ok || loginJson.code !== 'OK') throw new Error('登录失败: ' + username);
    const raw = typeof loginRes.headers.getSetCookie === 'function' ? loginRes.headers.getSetCookie() : [];
    const cookieHeader = loginRes.headers.get('set-cookie') || '';
    const cookie = [...raw, cookieHeader].map(c => String(c).split(';')[0]).filter(Boolean).find(c => c.startsWith('OPS_SID='));
    if (!cookie) throw new Error('登录未返回会话: ' + username);
    const meRes = await fetch(new URL('/api/v1/auth/me', base), { headers: { Accept: 'application/json', Cookie: cookie } });
    const meJson = await meRes.json();
    const epoch = meJson?.data?.reset_epoch;
    const session = { cookie, epoch };
    sessions.set(username, session);
    return session;
  }
  return async function request(username, method, path, body) {
    const session = await ensure(username);
    const headers = { Accept: 'application/json', Cookie: session.cookie, 'X-Request-Id': crypto.randomUUID() };
    if (method !== 'GET' && method !== 'HEAD') headers['X-Reset-Epoch'] = String(session.epoch ?? 0);
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(new URL(path, base), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, data: json.data, json };
  };
}


export function parseArgs(args) {
  const options = { feeds: ['compute', 'logs', 'service', 'gateway', 'ai'], base: 'http://127.0.0.1:18080',
    gateway: 'http://127.0.0.1:18081', control: 'http://127.0.0.1:8095', once: false, startAt: Date.now() };
  let mode;
  for (let i = 0; i < args.length; i++) {
    const [key, ...parts] = args[i].split('=');
    if (key === '--once' || key === '--loop') {
      if (parts.length || (mode && mode !== key)) throw new Error('循环参数冲突');
      mode = key; options.once = key === '--once'; continue;
    }
    if (!['--feeds', '--base', '--gateway', '--control', '--start-at', '--state'].includes(key)) throw new Error('命令行参数无效');
    const value = parts.length ? parts.join('=') : args[++i];
    if (!value || value.startsWith('--')) throw new Error('命令行参数缺少值');
    if (key === '--feeds') {
      options.feeds = [...new Set(value.split(','))];
      if (options.feeds.some(n => !['compute', 'logs', 'service', 'gateway', 'ai'].includes(n))) throw new Error('馈送模块名称无效');
    } else if (key === '--start-at') {
      options.startAt = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
      if (!Number.isFinite(options.startAt) || Math.abs(options.startAt) > 8.64e15) throw new Error('启动时间无效');
    } else if (key === '--state') options.statePath = resolve(value);
    else {
      let url;
      try { url = new URL(value); } catch { throw new Error('服务地址无效'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('服务地址无效');
      options[key.slice(2)] = url.href;
    }
  }
  return options;
}

export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  const feeds = {};
  for (const name of options.feeds) {
    feeds[name] = await import(`./feeds/${name}.mjs`);
    if (typeof feeds[name].runEvent !== 'function' || typeof feeds[name].tick !== 'function') throw new Error('馈送模块缺少入口');
  }
  const auth = createAuth({ base: options.base });
  const request = await createUserRequest(options.base);
  const ctx = { base: options.base, baseUrl: options.base, password: 'Mock@2026demo', gateway: options.gateway, control: options.control, auth, http: auth.http, request,
    gatewayHttp: createHttp({ base: options.gateway }), controlHttp: createHttp({ base: options.control }) };
  const scheduler = new Scheduler({ ...options, timeline: await loadTimeline(), feeds, ctx });
  await scheduler.restore();
  const server = await startServer(scheduler);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  console.log('演示馈送服务已启动，状态地址：http://127.0.0.1:8096/status');
  try { await scheduler.run({ signal: controller.signal }); }
  finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await new Promise(resolveClose => server.close(resolveClose));
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(() => { console.error('馈送服务启动或运行失败，请检查参数、状态文件及服务端口'); process.exitCode = 1; });
}
