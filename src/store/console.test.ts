import { afterEach, expect, it, vi } from 'vitest';
import { useConsole } from './console';
afterEach(() => {
  useConsole.getState().context.controller.abort();
  vi.unstubAllGlobals();
});
it('丢弃旧会话迟到的真实响应，避免覆盖新的 mock 会话', async () => {
  const pending: { url: string; resolve: (response: Response) => void }[] = [];
  // 故意忽略 signal，验证除了取消外还有会话隔离保护。
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => new Promise<Response>((resolve) => pending.push({ url, resolve }))),
  );
  const real = useConsole.getState().changeMode('real');
  expect(pending).toHaveLength(3);
  await useConsole.getState().changeMode('mock');
  for (const item of pending)
    item.resolve(
      Response.json(item.url.endsWith('/version') ? { version: 'stale-real' } : { proxies: {} }),
    );
  await real;
  expect(useConsole.getState().mode).toBe('mock');
  expect(useConsole.getState().version).toContain('demo');
  expect(useConsole.getState().proxies['🌐 默认出口']).toBeTruthy();
});
