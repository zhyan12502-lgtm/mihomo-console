import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { createContext, externalRequest, request } from './transport';
import { DEFAULT_SETTINGS } from '../config/settings';
import { paths } from './paths';

const bridge = vi.hoisted(() => vi.fn());
vi.mock('@capacitor/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@capacitor/core')>()),
  CapacitorHttp: { request: bridge },
}));
const base = 'http://127.0.0.1:9090';
const context = () =>
  createContext('real', { ...DEFAULT_SETTINGS, apiBase: base, secret: 'fixture' });
beforeEach(() => {
  bridge.mockReset();
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('Web 继续使用 Vite 基址和 fetch', async () => {
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  vi.mocked(fetch).mockResolvedValue(Response.json({ version: 'web' }));
  await expect(
    request(paths.version, {}, createContext('real', { ...DEFAULT_SETTINGS, apiBase: '/mihomo' })),
  ).resolves.toEqual({ version: 'web' });
  expect(vi.mocked(fetch).mock.calls[0][0]).toMatch(/\/mihomo\/version$/);
  expect(CapacitorHttp.request).not.toHaveBeenCalled();
});
it.each([JSON.stringify({ version: 'v' }), { version: 'v' }])('原生响应归一化 %j', async (data) => {
  bridge.mockResolvedValue({ status: 200, data });
  await expect(request(paths.version, {}, context(), 350)).resolves.toEqual({ version: 'v' });
  expect(bridge).toHaveBeenCalledWith(
    expect.objectContaining({
      url: base + '/version',
      connectTimeout: 350,
      readTimeout: 350,
      disableRedirects: true,
      headers: { authorization: 'Bearer fixture' },
    }),
  );
  expect(fetch).not.toHaveBeenCalled();
});
it('原生 PUT 保留编码路径、JSON 成员与 204 空响应', async () => {
  bridge.mockResolvedValue({ status: 204, data: '' });
  const group = '🎬 影院/Emby';
  await expect(
    request(
      paths.proxy(group),
      { method: 'PUT', body: JSON.stringify({ name: 'a/b' }) },
      context(),
    ),
  ).resolves.toBeUndefined();
  expect(bridge.mock.calls[0][0]).toMatchObject({
    method: 'PUT',
    url: base + '/proxies/' + encodeURIComponent(group),
    data: { name: 'a/b' },
  });
});
it('外部探测永不带凭据，控制器错误保留 HTTP 状态', async () => {
  bridge
    .mockResolvedValueOnce({ status: 200, data: '{"ok":true}' })
    .mockResolvedValueOnce({ status: 401, data: 'private message' });
  await expect(
    externalRequest('https://example.invalid', {
      headers: { AUTHORIZATION: 'fixture', cookie: 'fixture' },
    }),
  ).resolves.toEqual({ ok: true });
  expect(bridge.mock.calls[0][0].headers).toEqual({});
  await expect(request(paths.version, {}, context())).rejects.toMatchObject({
    status: 401,
    message: expect.not.stringContaining('private message'),
  });
});
it('原生请求调用后取消，忽略迟到成功；已取消不会发出请求', async () => {
  let finish!: (value: unknown) => void;
  bridge.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const ctx = context();
  const call = request(paths.version, {}, ctx);
  ctx.controller.abort();
  await expect(call).rejects.toMatchObject({ kind: 'cancelled' });
  finish({ status: 200, data: { version: 'late' } });
  await expect(request(paths.version, {}, ctx)).rejects.toMatchObject({ kind: 'cancelled' });
  expect(bridge).toHaveBeenCalledTimes(1);
});
it('外部原生探测总截止时间独立于桥接的迟到失败', async () => {
  vi.useFakeTimers();
  let fail!: (error: Error) => void;
  bridge.mockImplementation(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  const done = expect(
    externalRequest('https://example.invalid', { timeoutMs: 75 }),
  ).rejects.toMatchObject({ kind: 'timeout' });
  await vi.advanceTimersByTimeAsync(75);
  await done;
  fail(new Error('late timeout'));
});

it('原生读超时明确标记；外部 204 保留空响应', async () => {
  bridge
    .mockRejectedValueOnce({ code: 'SocketTimeoutException' })
    .mockResolvedValueOnce({ status: 204, data: null });
  await expect(request(paths.version, {}, context())).rejects.toMatchObject({ kind: 'timeout' });
  await expect(externalRequest('https://example.invalid')).resolves.toBeUndefined();
});
