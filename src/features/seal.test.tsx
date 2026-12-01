// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { ActionResult } from '../components/Feedback';
import { HealthCheckSheet } from './health/HealthCheckSheet';
import { NodePickerSheet } from './proxies/NodePickerSheet';
import { ConnectionsPage } from './connections/ConnectionsPage';
import { useConsole } from '../store/console';
import { cachedNode, healthKey, readHealthCache, useHealth } from '../store/health';
import { createContext } from '../api/transport';
import { getProxies, deleteConnection, testProxyDelay } from '../api/mihomo';
import { DEFAULT_SETTINGS, readSettings, saveSettings, validateSettings } from '../config/settings';
import { probeTargets, parseExitProbe } from '../api/probe';

const initial = useConsole.getState();
function connect(secret = '') {
  const settings = { ...DEFAULT_SETTINGS, secret };
  const context = createContext('real', settings);
  useConsole.setState({ ...initial, settings, context, mode: 'real', status: 'connected' });
  return context;
}
afterEach(() => {
  cleanup();
  useConsole.getState().context.controller.abort();
  useConsole.setState(initial);
  useHealth.setState({ open: false, broughtNode: null, caches: {} });
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['旧成员', '新成员'])(
  '写响应丢失且首次回读失败，刷新核实为%s后限定清理权限',
  async (actual) => {
    connect();
    const deleted: string[] = [];
    let reads = 0;
    let puts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const path = new URL(url).pathname;
        if (init.method === 'PUT') {
          puts++;
          throw new TypeError('lost response');
        }
        if (init.method === 'DELETE') {
          deleted.push(path);
          return new Response(null, { status: 204 });
        }
        if (path.endsWith('/providers/proxies')) return Response.json({ providers: {} });
        if (path.endsWith('/proxies')) {
          if (++reads === 2) throw new TypeError('offline');
          return Response.json({
            proxies: {
              g: {
                type: 'Selector',
                now: reads === 1 ? '旧成员' : actual,
                all: ['旧成员', '新成员'],
              },
            },
          });
        }
        if (path.endsWith('/connections'))
          return Response.json({
            connections: [
              { id: 'owned', chains: ['g'] },
              { id: 'unrelated', chains: ['other'] },
            ],
          });
        return Response.json({ version: 'test' });
      }),
    );
    useConsole.getState().selectGroup('g');
    await useConsole.getState().selectNode('新成员');
    render(
      <HashRouter>
        <ActionResult />
      </HashRouter>,
    );
    expect(useConsole.getState().blocked).toBe(true);
    expect(deleted).toEqual([]);
    fireEvent.click(screen.getByText('刷新核验选择'));
    await waitFor(() => expect(useConsole.getState().blocked).toBe(false));
    expect(screen.queryByText('重试连接清理')).toBeNull();
    await act(async () => {
      await useConsole.getState().refresh();
      await useConsole.getState().retryCleanup();
    });
    expect(puts).toBe(1);
    expect(deleted).toEqual(actual === '旧成员' ? [] : ['/mihomo/connections/owned']);
  },
);

it('从选点抽屉体检 provider 专属节点，单项 504 独立返回，401 保留有效缓存', async () => {
  const context = connect();
  const group = '🤖 AI服务';
  const name = '🏠 节点/一';
  const provider = '订阅/A';
  const route =
    '/mihomo/providers/proxies/' +
    encodeURIComponent(provider) +
    '/proxies/' +
    encodeURIComponent(name) +
    '/healthcheck';
  const targets: string[] = [];
  let denied = false;
  const unexpected: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const { pathname, searchParams, hostname } = new URL(url);
      if (hostname === 'api.ipapi.is') return Response.json({ ip: '192.0.2.1' });
      if (pathname === '/mihomo/proxies')
        return Response.json({
          proxies: { [group]: { type: 'Selector', now: name, all: [name] } },
        });
      if (pathname === '/mihomo/providers/proxies')
        return Response.json({ providers: { [provider]: { proxies: [{ name, type: 'SS' }] } } });
      if (pathname === route) {
        const target = searchParams.get('url')!;
        targets.push(target);
        expect(searchParams.get('timeout')).toBe('5000');
        if (denied) return new Response(null, { status: 401 });
        if (target === probeTargets[2].url) return new Response(null, { status: 504 });
        return Response.json({ delay: 41 });
      }
      unexpected.push(pathname);
      return new Response(null, { status: 404 });
    }),
  );
  useConsole.setState({ proxies: await getProxies(context), selectedGroup: group });
  function Sheets() {
    const selected = useConsole((s) => s.selectedGroup);
    const open = useHealth((s) => s.open);
    return (
      <>
        {selected && <NodePickerSheet />}
        {open && <HealthCheckSheet />}
      </>
    );
  }
  render(<Sheets />);
  fireEvent.click(screen.getByRole('button', { name: '体检当前落地' }));
  await screen.findByText('超时/不可达');
  const cache = () => cachedNode(useHealth.getState().caches[healthKey(context)], name);
  await waitFor(() =>
    expect(cache()?.results.map((item) => item.status)).toEqual(['ok', 'ok', 'unreachable', 'ok']),
  );
  const before = cache();
  const stored = localStorage.getItem(healthKey(context));
  expect(targets).toEqual(probeTargets.map((t) => t.url));
  denied = true;
  fireEvent.click(screen.getByRole('button', { name: '检测四项目标' }));
  await screen.findByText(/检测失败.*鉴权失败/);
  expect(targets.slice(4)).toEqual(probeTargets.map((t) => t.url));
  expect(unexpected).toEqual([]);
  expect(cache()).toBe(before);
  expect(localStorage.getItem(healthKey(context))).toBe(stored);
});

it('异步关闭和迟到轮询跨重连、后台、换 Secret、手动暂停与卸载均被隔离', async () => {
  vi.useFakeTimers();
  connect('first');
  class Socket {
    static all: Socket[] = [];
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    closed = false;
    constructor(public url: string) {
      Socket.all.push(this);
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      const callback = this.onclose;
      setTimeout(() => callback?.(), 20);
    }
    frame(total: number) {
      this.onmessage?.({ data: JSON.stringify({ connections: [], downloadTotal: total }) });
    }
  }
  vi.stubGlobal('WebSocket', Socket);
  const pending: ((r: Response) => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/connections'))
        return new Promise<Response>((resolve) => pending.push(resolve));
      return Response.json(url.endsWith('/version') ? { version: 'test' } : { proxies: {} });
    }),
  );
  let hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  const view = render(
    <HashRouter>
      <ConnectionsPage />
    </HashRouter>,
  );
  const old = Socket.all[0];
  const queuedClose = old.onclose!;
  const queuedMessage = old.onmessage!;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  expect(old.closed).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000);
  });
  expect(Socket.all).toHaveLength(2);
  const live = Socket.all[1];
  act(() => live.frame(42));
  await act(async () => {
    setTimeout(queuedClose, 10);
    queuedMessage({ data: '{"connections":[],"downloadTotal":777}' });
    pending.splice(0).forEach((resolve) => resolve(new Response(null, { status: 401 })));
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(useConsole.getState().snapshot?.downloadTotal).toBe(42);
  expect(useConsole.getState().connectionError).toBeNull();
  expect(screen.getByText('WebSocket 实时')).toBeTruthy();
  // A retired socket's close must not disarm the new socket's watchdog.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  expect(live.closed).toBe(true);
  expect(screen.getByText(/每 2 秒轮询/)).toBeTruthy();
  hidden = true;
  fireEvent(document, new Event('visibilitychange'));
  hidden = false;
  fireEvent(document, new Event('visibilitychange'));
  expect(Socket.all).toHaveLength(3);
  const queuedBeforeSettings = Socket.all[2].onclose!;
  await act(async () => {
    await useConsole.getState().applySettings({ ...DEFAULT_SETTINGS, secret: 'second' });
  });
  expect(Socket.all[2].closed).toBe(true);
  expect(Socket.all).toHaveLength(4);
  expect(new URL(Socket.all[3].url).searchParams.get('token')).toBe('second');
  fireEvent.click(screen.getByRole('button', { name: '暂停实时刷新' }));
  await act(async () => {
    queuedBeforeSettings();
    pending
      .splice(0)
      .forEach((resolve) => resolve(Response.json({ connections: [], downloadTotal: 888 })));
    await useConsole.getState().recover();
    await vi.advanceTimersByTimeAsync(20000);
  });
  expect(Socket.all).toHaveLength(4);
  expect(screen.getByText('已暂停 · 保留快照')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '恢复实时刷新' }));
  const final = Socket.all[4];
  const lateFrame = final.onmessage!;
  view.unmount();
  await act(async () => {
    lateFrame({ data: '{"connections":[],"downloadTotal":999}' });
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(Socket.all.every((s) => s.closed)).toBe(true);
  expect(Socket.all).toHaveLength(5);
  expect(useConsole.getState().snapshot).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('场景核验只扫描新证实的组，重试只删除冻结的失败 ID', async () => {
  connect();
  let reads = 0;
  let snapshots = 0;
  const deleted: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (init.method === 'PUT') {
        if (path.endsWith('/b')) throw new TypeError('response lost');
        return new Response(null, { status: 204 });
      }
      if (init.method === 'DELETE') {
        const id = path.split('/').at(-1)!;
        deleted.push(id);
        return new Response(null, {
          status: id === 'retry' && deleted.filter((x) => x === id).length === 1 ? 500 : 204,
        });
      }
      if (path.endsWith('/providers/proxies')) return Response.json({ providers: {} });
      if (path.endsWith('/proxies')) {
        if (++reads === 2) throw new TypeError('readback offline');
        const group = { type: 'Selector', all: ['old', 'new'], now: reads === 1 ? 'old' : 'new' };
        return Response.json({ proxies: { a: group, b: group } });
      }
      if (path.endsWith('/connections')) {
        snapshots++;
        return Response.json({
          connections: [
            { id: 'shared', chains: ['a', 'b'] },
            { id: 'retry', chains: ['a'] },
            { id: 'b1', chains: ['b'] },
            ...(snapshots > 1 ? [{ id: 'new-a', chains: ['a'] }] : []),
          ],
        });
      }
      return Response.json({ version: 'test' });
    }),
  );
  await useConsole.getState().runScene({
    id: 's',
    label: 's',
    bindings: ['a', 'b'].map((groupName) => ({ groupName, memberName: 'new' })),
  });
  expect(deleted).toEqual(['shared', 'retry']);
  await useConsole.getState().refresh();
  await useConsole.getState().refresh();
  expect(deleted).toEqual(['shared', 'retry', 'b1']);
  await useConsole.getState().retryCleanup();
  expect(deleted).toEqual(['shared', 'retry', 'b1', 'retry']);
  expect(snapshots).toBe(2);
  expect(useConsole.getState().sceneResult).toMatchObject({
    changed: 2,
    uncertain: 0,
    cleanup: { processed: 3, failedIds: [] },
  });
});

it('异常路径段在创建请求前失败，合法连接 ID 保留单段编码', async () => {
  const context = connect();
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  for (const id of ['', '.', '..']) await expect(deleteConnection(id, context)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  const name = '🎬 影院/Emby literal%2F';
  await deleteConnection(name, context);
  expect(new URL(fetch.mock.calls[0][0]).pathname).toBe(
    '/mihomo/connections/' + encodeURIComponent(name),
  );
});
it('凭据只随已绑定控制器读取，地址改变或不合法时不复用', async () => {
  const context = connect('bound');
  saveSettings(context.settings);
  expect(readSettings().secret).toBe('bound');
  localStorage.setItem('apiBase', '/another-controller');
  expect(readSettings().secret).toBe('');
  for (const apiBase of ['//example.invalid', '/m\\ihomo', '/m\nihomo'])
    expect(validateSettings({ ...DEFAULT_SETTINGS, apiBase })).toBeTruthy();
  const headers: Headers[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      headers.push(new Headers(init.headers));
      return Response.json(url.endsWith('/version') ? { version: 'ok' } : { proxies: {} });
    }),
  );
  await useConsole
    .getState()
    .applySettings({ ...context.settings, apiBase: '/another-controller' });
  expect(headers.length).toBeGreaterThan(0);
  expect(headers.every((h) => !h.has('Authorization'))).toBe(true);
  expect(readSettings().secret).toBe('');
});
it('顶层匿名地区可展示，缺 company.type 不评分', () => {
  const input = {
    ip: '192.0.2.1',
    country: 'France',
    region: 'Brittany',
    city: 'Rennes',
    is_tor: false,
    is_abuser: false,
    is_proxy: false,
    is_vpn: false,
    is_datacenter: false,
  };
  const legacy = parseExitProbe({ ...input, company: { type: 'isp' } }, 'ipapi.is');
  localStorage.setItem(
    'legacy-health',
    JSON.stringify({ exit: { ...legacy, companyType: '' }, nodes: {} }),
  );
  expect(readHealthCache('legacy-health').exit?.purity).toBeNull();
  expect(parseExitProbe(input, 'ipapi.is')).toMatchObject({
    country: 'France',
    region: 'Brittany',
    city: 'Rennes',
    purity: null,
  });
});
it('残缺全局叶子优先补元数据，测速沿用全局路由，特殊名称安全读写缓存', async () => {
  const context = connect();
  let path = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      path = new URL(url).pathname;
      if (path.endsWith('/providers/proxies'))
        return Response.json({
          providers: { p: { proxies: [{ name: 'constructor', type: 'SS' }] } },
        });
      if (path.endsWith('/proxies'))
        return Response.json({
          proxies: {
            g: { type: 'Selector', all: ['constructor'], now: 'constructor' },
            constructor: {},
          },
        });
      return Response.json({ delay: 23 });
    }),
  );
  const proxies = await getProxies(context);
  expect(proxies.constructor).toMatchObject({ type: 'SS', providerName: 'p', providerOnly: false });
  await testProxyDelay('constructor', context, proxies['constructor']);
  expect(path).toBe('/mihomo/proxies/constructor/delay');
  const key = healthKey(context);
  useHealth.getState().hydrate(context);
  expect(cachedNode(useHealth.getState().caches[key], 'constructor')).toBeUndefined();
  for (const nodeName of ['constructor', '__proto__'])
    useHealth.getState().saveNode(context, { nodeName, checkedAt: 1, results: [] });
  const cache = useHealth.getState().caches[key];
  expect(Object.getPrototypeOf(cache.nodes)).toBeNull();
  expect(cachedNode(cache, 'constructor')?.nodeName).toBe('constructor');
  expect(cachedNode(cache, '__proto__')?.nodeName).toBe('__proto__');
});
