import { defineConfig, loadEnv } from 'vite';
import type { IncomingMessage } from 'node:http';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'MIHOMO_');
  const target = env.MIHOMO_CONTROLLER_URL || 'http://127.0.0.1:9090';
  const url = new URL(target);
  const allowSelfSigned = env.MIHOMO_ALLOW_SELF_SIGNED === 'true';
  if (
    allowSelfSigned &&
    (url.protocol !== 'https:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
  ) {
    throw new Error('MIHOMO_ALLOW_SELF_SIGNED 只允许用于本机 HTTPS controller');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('MIHOMO_CONTROLLER_URL 必须是 http/https origin，不含路径或凭据');
  }
  const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
  const wsTargets = new WeakMap<IncomingMessage, string>();
  const upstreamPath = (path: string) => path.replace(/^\/mihomo(?=\/|\?|$)/, '') || '/';
  function logSafePath(path: string) {
    const query = path.indexOf('?');
    if (query < 0 || !new URLSearchParams(path.slice(query + 1)).has('token')) return path;
    return path.slice(0, query);
  }
  return {
    cacheDir: '.cache/vite',
    plugins: [react()],
    define: { __CONTROLLER_TARGET__: JSON.stringify(url.origin) },
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      proxy: {
        '^/mihomo(?:/|\\?|$)': {
          target: url.origin,
          changeOrigin: true,
          ws: true,
          secure: !allowSelfSigned,
          bypass(req, res) {
            const path = req.url || '/';
            const safe = logSafePath(path);
            req.url = safe;
            if (!loopback.has(req.socket.remoteAddress || '')) return false;
            if (path !== safe) {
              if (res) return false;
              wsTargets.set(req, upstreamPath(path));
            }
          },
          // Vite logs the rewritten upgrade URL. Restore the query only on the outgoing handshake.
          rewrite: (path) => logSafePath(upstreamPath(path)),
          configure(proxy) {
            proxy.on('proxyReqWs', (outgoing, req) => {
              const original = wsTargets.get(req);
              if (original) {
                outgoing.path = original;
                wsTargets.delete(req);
              }
            });
          },
        },
      },
    },
  };
});
