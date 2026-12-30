import { createHttp } from './http.mjs';

export function createAuth({ base, username = 'admin01', consoleUsername = 'admin01', password = 'Mock@2026demo', fetchImpl } = {}) {
  const http = createHttp({ base, fetchImpl });
  const pending = new Map();
  async function login(consoleSession = false) {
    const cookieName = consoleSession ? 'OPS_CONSOLE_SID' : 'OPS_SID';
    if (http.cookies.has(cookieName)) return http;
    if (!pending.has(cookieName)) {
      pending.set(cookieName, (async () => {
        await http.request(consoleSession ? '/api/v1/demo/login' : '/api/v1/auth/login', {
          method: 'POST', body: { username: consoleSession ? consoleUsername : username, password },
        });
        if (!http.cookies.has(cookieName)) throw new Error('登录失败：服务未返回所需会话');
        return http;
      })().finally(() => pending.delete(cookieName)));
    }
    return pending.get(cookieName);
  }
  return { http, login: () => login(false), loginConsole: () => login(true) };
}

export async function login(options) { return createAuth(options).login(); }
export async function loginConsole(options) { return createAuth(options).loginConsole(); }
