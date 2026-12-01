import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContext, request } from './transport';
import { buildApiUrl, buildWSUrl, paths } from './paths';
import { closeAffectedConnections, deleteConnection, switchProxy } from './mihomo';
import { DEFAULT_SETTINGS } from '../config/settings';
import { switchAndClean } from '../services/switchProxy';

const context = () =>
  createContext('real', { ...DEFAULT_SETTINGS, apiBase: 'http://127.0.0.1:9090' });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('URL 与统一 transport', () => {
  it.each(['🚀 总出口 / A&B #1? 50%', '香港/01', 'literal%2Fname', '中文 + &'])(
    '原名只编码一次：%s',
    async (name) => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
      vi.stubGlobal('fetch', fetchMock);
      await switchProxy(name, name, context());
      const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(`http://127.0.0.1:9090/proxies/${encodeURIComponent(name)}`);
      expect(JSON.parse(String(options.body))).toEqual({ name });
      expect(paths.connection(name)).toBe(`/connections/${encodeURIComponent(name)}`);
    },
  );
  it('拼接基址并为 WS 查询单独编码 token', () => {
    expect(buildApiUrl('/mihomo/', paths.proxies, 'http://phone:5173')).toBe(
      'http://phone:5173/mihomo/proxies',
    );
    const url = new URL(buildWSUrl('/mihomo', '/traffic', 'token+&?# 空格', 'https://phone:5173'));
    expect(url.protocol).toBe('wss:');
    expect(url.searchParams.get('token')).toBe('token+&?# 空格');
  });
  it('注入非空 secret，204 不调用 JSON 解析', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const ctx = context();
    ctx.settings.secret = 'test-only';
    expect(await request('/version', {}, ctx)).toBeUndefined();
    expect((fetchMock.mock.calls[0][1].headers as Headers).get('Authorization')).toBe(
      'Bearer test-only',
    );
  });
  it('区分 401 与错误 JSON，不暴露服务器响应内容', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('private data', { status: 401 })),
    );
    await expect(request('/version', {}, context())).rejects.toMatchObject({
      status: 401,
      message: expect.stringContaining('Secret'),
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>not api</html>')));
    await expect(request('/version', {}, context())).rejects.toMatchObject({ kind: 'format' });
  });
  it('超时中止请求，区别于主动取消', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal?.addEventListener('abort', () => reject(new Error('abort'))),
          ),
      ),
    );
    const pending = expect(request('/version', {}, context(), 50)).rejects.toMatchObject({
      kind: 'timeout',
    });
    await vi.advanceTimersByTimeAsync(51);
    await pending;
    const ctx = context();
    const cancelled = expect(request('/version', {}, ctx)).rejects.toMatchObject({
      kind: 'cancelled',
    });
    ctx.controller.abort();
    await cancelled;
  });
});
describe('连接精确清理', () => {
  it('仅匹配完整组名，去重、并发不超过 4，并记录失败 ID', async () => {
    const group = '业务/组';
    let running = 0;
    let max = 0;
    const deleted: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === '/connections')
          return Response.json({
            connections: [
              ...Array.from({ length: 7 }, (_, i) => ({
                id: `id/${i}`,
                chains: ['shared-leaf', group],
              })),
              { id: 'id/0', chains: [group] },
              { id: 'unrelated', chains: ['shared-leaf', `${group} extra`] },
              { id: 'missing' },
              { id: 'direct', chains: ['DIRECT'] },
            ],
          });
        deleted.push(decodeURIComponent(path.slice('/connections/'.length)));
        max = Math.max(max, ++running);
        await new Promise((resolve) => setTimeout(resolve, 8));
        running--;
        return new Response(null, { status: path.endsWith('6') ? 503 : 204 });
      }),
    );
    const result = await closeAffectedConnections(group, context());
    expect(result).toEqual({ matched: 7, processed: 6, failedIds: ['id/6'], unknown: 1 });
    expect(max).toBe(4);
    expect(deleted).not.toContain('unrelated');
    expect(deleted).not.toContain('direct');
    expect(deleted).toHaveLength(7);
  });
  it('已消失的连接按幂等结果处理', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    await expect(deleteConnection('gone', context())).resolves.toBeUndefined();
  });
});
describe('切换编排', () => {
  function backend({
    timeout = false,
    cleanupFail = false,
    initial = 'old',
    uncertain = false,
  } = {}) {
    let selected = initial;
    let reads = 0;
    return vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (path === '/proxies') {
        if (uncertain && ++reads > 1) throw new TypeError('network');
        return Response.json({
          proxies: {
            group: { type: 'Selector', now: selected, all: ['old', 'new'] },
            old: { type: 'Direct' },
            new: { type: 'Direct' },
          },
        });
      }
      if (init.method === 'PUT') {
        selected = 'new';
        if (timeout) throw new TypeError('lost response');
        return new Response(null, { status: 204 });
      }
      if (path === '/connections')
        return Response.json({ connections: [{ id: 'c1', chains: ['old', 'group'] }] });
      return new Response(null, { status: cleanupFail ? 503 : 204 });
    });
  }
  it('相同选择不发 PUT，也不清理', async () => {
    const fetchMock = backend({ initial: 'new' });
    vi.stubGlobal('fetch', fetchMock);
    const result = await switchAndClean('group', 'new', context());
    expect(result.status).toBe('success');
    expect(
      fetchMock.mock.calls.filter(([url]) => new URL(url).pathname === '/proxies'),
    ).toHaveLength(1);
    expect(fetchMock.mock.calls.some(([, init]) => init.method === 'PUT')).toBe(false);
  });
  it('PUT 响应丢失时回读，不重发，并清理已生效选择', async () => {
    const fetchMock = backend({ timeout: true });
    vi.stubGlobal('fetch', fetchMock);
    const result = await switchAndClean('group', 'new', context());
    expect(result.status).toBe('success');
    expect(result.cleanup?.processed).toBe(1);
    expect(fetchMock.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1);
  });
  it('清理失败保留已切换状态，并可重试失败 ID', async () => {
    vi.stubGlobal('fetch', backend({ cleanupFail: true }));
    const result = await switchAndClean('group', 'new', context());
    expect(result.status).toBe('partial');
    expect(result.proxies?.group.now).toBe('new');
    expect(result.cleanup?.failedIds).toEqual(['c1']);
  });
  it('得到 204 但核验失败时仍尝试清理，同时锁住不确定结果', async () => {
    vi.stubGlobal('fetch', backend({ uncertain: true }));
    const result = await switchAndClean('group', 'new', context());
    expect(result.status).toBe('uncertain');
    expect(result.cleanup?.processed).toBe(1);
  });
  it('自动清理开关关闭后不读取或删除连接', async () => {
    const fetchMock = backend();
    vi.stubGlobal('fetch', fetchMock);
    const ctx = context();
    ctx.settings.autoClearConnections = false;
    const result = await switchAndClean('group', 'new', ctx);
    expect(result.status).toBe('success');
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/connections'))).toBe(false);
  });
});
