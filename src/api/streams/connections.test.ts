import { afterEach, expect, it, vi } from 'vitest';
import { createContext } from '../transport';
import { DEFAULT_SETTINGS } from '../../config/settings';
import { openConnectionsStream } from './connections';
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
const context = () =>
  createContext('real', { ...DEFAULT_SETTINGS, apiBase: 'http://controller', secret: 'test +&?#' });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Socket.all = [];
});
it('WS 失败后两秒轮询，恢复有效 WS 帧后停止轮询；取消清理所有定时器', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const fetchMock = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({ connections: [], uploadTotal: 12, downloadTotal: 34 }),
    );
  vi.stubGlobal('fetch', fetchMock);
  const onSnapshot = vi.fn();
  const onStatus = vi.fn();
  const onError = vi.fn();
  const stop = openConnectionsStream({ onSnapshot, onStatus, onError }, context());
  expect(new URL(Socket.all[0].url).searchParams.get('token')).toBe('test +&?#');
  expect(new URL(Socket.all[0].url).pathname).toBe('/connections');
  Socket.all[0].close();
  await vi.advanceTimersByTimeAsync(0);
  expect(onStatus).toHaveBeenCalledWith('polling');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(13000);
  expect(Socket.all).toHaveLength(2);
  Socket.all[1].onmessage?.({ data: '{"connections":[],"uploadTotal":99,"downloadTotal":123}' });
  const count = fetchMock.mock.calls.length;
  await vi.advanceTimersByTimeAsync(2000);
  expect(fetchMock).toHaveBeenCalledTimes(count);
  expect(onStatus).toHaveBeenLastCalledWith('ws');
  stop();
  await vi.advanceTimersByTimeAsync(60000);
  expect(fetchMock).toHaveBeenCalledTimes(count);
  expect(Socket.all).toHaveLength(2);
});
it('降级轮询不重叠，停止后忽略未完成的响应', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  let resolve: (value: Response) => void = () => {};
  const fetchMock = vi.fn(
    () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const onSnapshot = vi.fn();
  const stop = openConnectionsStream(
    { onSnapshot, onStatus: vi.fn(), onError: vi.fn() },
    context(),
  );
  Socket.all[0].close();
  await vi.advanceTimersByTimeAsync(4000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  stop();
  resolve(Response.json({ connections: [] }));
  await vi.advanceTimersByTimeAsync(60000);
  expect(onSnapshot).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('401 停止实时连接和轮询重试', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);
  const onError = vi.fn();
  const stop = openConnectionsStream(
    { onSnapshot: vi.fn(), onStatus: vi.fn(), onError },
    context(),
  );
  Socket.all[0].close();
  await vi.advanceTimersByTimeAsync(60000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls[0][0].status).toBe(401);
  expect(Socket.all).toHaveLength(1);
  stop();
});
