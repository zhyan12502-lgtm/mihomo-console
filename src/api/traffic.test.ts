import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../config/settings';
import { createContext, openTrafficStream } from './transport';
import { ApiError } from './errors';
class Socket {
  static all: Socket[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    Socket.all.push(this);
  }
  close() {
    this.onclose?.();
  }
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Socket.all = [];
});
it('WS token 正确编码，断线延迟重连，主动取消后不再连接', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ version: 'test' })));
  const context = createContext('real', {
    ...DEFAULT_SETTINGS,
    apiBase: 'http://phone:9090',
    secret: 'a+&?#',
  });
  const onTraffic = vi.fn();
  const onStatus = vi.fn();
  const stop = openTrafficStream({ onTraffic, onStatus }, context);
  expect(new URL(Socket.all[0].url).searchParams.get('token')).toBe('a+&?#');
  Socket.all[0].onmessage?.({ data: '{"up":1,"down":2}' });
  expect(onTraffic).toHaveBeenCalledWith({ up: 1, down: 2 });
  Socket.all[0].close();
  await vi.advanceTimersByTimeAsync(999);
  expect(Socket.all).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2);
  expect(Socket.all).toHaveLength(2);
  stop();
  await vi.advanceTimersByTimeAsync(30000);
  expect(Socket.all).toHaveLength(2);
});
it('诊断出 401 后停止重连，提供可操作的鉴权错误', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
  const onError = vi.fn();
  const stop = openTrafficStream(
    { onTraffic: vi.fn(), onStatus: vi.fn(), onError },
    createContext('real', { ...DEFAULT_SETTINGS, apiBase: 'http://phone:9090' }),
  );
  Socket.all[0].close();
  await vi.advanceTimersByTimeAsync(30000);
  expect(Socket.all).toHaveLength(1);
  expect(onError.mock.calls[0][0]).toBeInstanceOf(ApiError);
  expect(onError.mock.calls[0][0].status).toBe(401);
  stop();
});

it('连续失败后以到达时间差估算；首帧、计数回退与 WS 恢复后的迟到快照不产生尖峰', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  let count = 0;
  let late!: (value: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/version')) return Response.json({ version: 'ok' });
      expect(url).toMatch(/\/connections$/);
      ++count;
      if (count === 2) await new Promise((resolve) => setTimeout(resolve, 500));
      if (count === 4)
        return new Promise<Response>((resolve) => {
          late = resolve;
        });
      const total = [0, 10000, 12500, 5][count];
      return Response.json({ uploadTotal: total, downloadTotal: total * 2 });
    }),
  );
  const onTraffic = vi.fn(),
    onStatus = vi.fn();
  const stop = openTrafficStream(
    { onTraffic, onStatus },
    createContext('real', { ...DEFAULT_SETTINGS }),
  );
  Socket.all[0].close();
  await vi.advanceTimersByTimeAsync(1000);
  Socket.all[1].close();
  await vi.advanceTimersByTimeAsync(0);
  expect(count).toBe(1);
  expect(onTraffic).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2500);
  expect(onTraffic).toHaveBeenCalledWith({ up: 1000, down: 2000 }, 'estimated');
  await vi.advanceTimersByTimeAsync(2000);
  expect(onTraffic).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(count).toBe(4);
  Socket.all.at(-1)!.onmessage?.({ data: '{"up":9,"down":11}' });
  late(Response.json({ uploadTotal: 1e9, downloadTotal: 2e9 }));
  await vi.advanceTimersByTimeAsync(2500);
  expect(onTraffic).toHaveBeenLastCalledWith({ up: 9, down: 11 });
  expect(onStatus).toHaveBeenLastCalledWith('live');
  expect(count).toBe(4);
  stop();
});
