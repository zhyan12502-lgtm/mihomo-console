import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

// 独立临时上游，不使用真实 9090，不改变真实节点。
const received = [];
const sockets = new Set();
let upgradeUrl;
const upstream = createHttpServer((req, res) => {
  received.push(req.url);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ url: req.url, method: req.method }));
});
upstream.on('connection', (socket) => {
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
});
upstream.on('upgrade', (req, socket) => {
  upgradeUrl = req.url;
  const accept = createHash('sha1')
    .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const body = Buffer.from(JSON.stringify({ up: 123, down: 456 }));
  socket.write(Buffer.concat([Buffer.from([0x81, body.length]), body]));
  socket.on('data', () => socket.end());
});
await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
process.env.MIHOMO_CONTROLLER_URL = `http://127.0.0.1:${upstream.address().port}`;
process.env.MIHOMO_ALLOW_SELF_SIGNED = 'false'; // 独立 HTTP 测试上游不继承本机 HTTPS 设置。
let vite;
try {
  vite = await createViteServer({
    configLoader: 'runner',
    cacheDir: '.cache/proxy-test',
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    server: { port: 0, strictPort: false },
    logLevel: 'silent',
  });
  const guard = vite.config.server.proxy['^/mihomo(?:/|\\?|$)'].bypass;
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '192.0.2.9', undefined]) {
    for (const res of [{}, undefined]) {
      const allowed = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
      const req = {
        url: '/mihomo/version',
        socket: { remoteAddress: address },
        headers: { 'x-forwarded-for': '127.0.0.1' },
      };
      assert.equal(guard(req, res) !== false, allowed, '仅允许回环 HTTP 与 WS');
    }
  }
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  for (const name of ['🚀 总出口 / A&B #1? 50%', '香港/01', 'literal%2Fname', '中文 + &']) {
    const path = `/proxies/${encodeURIComponent(name)}?${new URLSearchParams({ url: 'https://example.com/a?b=c&d=e', timeout: '5000' })}`;
    const response = await fetch(`${origin}/mihomo${path}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).url, path);
    for (const route of ['proxies', 'group']) {
      const delayPath = `/${route}/${encodeURIComponent(name)}/delay?${new URLSearchParams({ timeout: '5000', url: 'https://example.com/a?b=c&d=e' })}`;
      const delayResponse = await fetch(`${origin}/mihomo${delayPath}`);
      assert.equal((await delayResponse.json()).url, delayPath);
    }
  }
  const before = received.length;
  const page = await fetch(`${origin}/`);
  assert.match(await page.text(), /src\/main.tsx/);
  assert.equal(received.length, before, '页面不得被代理到 controller');
  for (const streamPath of ['/traffic', '/connections']) {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(
        `${origin.replace('http:', 'ws:')}/mihomo${streamPath}?${new URLSearchParams({ token: 'test-only+&?#' })}`,
      );
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('WS proxy timeout'));
      }, 5000);
      ws.addEventListener(
        'message',
        (event) => {
          clearTimeout(timeout);
          assert.deepEqual(JSON.parse(event.data), { up: 123, down: 456 });
          ws.close();
          resolve();
        },
        { once: true },
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timeout);
          reject(new Error('WS proxy failed'));
        },
        { once: true },
      );
    });
    assert.ok(
      upgradeUrl === `${streamPath}?${new URLSearchParams({ token: 'test-only+&?#' })}`,
      'WS 鉴权查询转发不匹配',
    );
  }
  console.log('PASS: 回环访问控制、HTTP 编码路径、query、页面与 WS 鉴权转发（独立临时上游）');
} finally {
  for (const socket of sockets) socket.destroy();
  await vite?.close();
  upstream.closeAllConnections();
  await new Promise((resolve) => upstream.close(resolve));
}
