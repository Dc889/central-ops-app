import { createServer } from 'node:http';

export async function startServer(scheduler, { port = 8096 } = {}) {
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' }).end(JSON.stringify({ error: '仅支持 GET 请求' }));
    } else if (req.url === '/health') {
      res.end(JSON.stringify({ ok: true, service: 'central-ops-demo-feed', running: scheduler.running }));
    } else if (req.url === '/status') {
      res.end(JSON.stringify(scheduler.status()));
    } else res.writeHead(404).end(JSON.stringify({ error: '接口不存在' }));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}
