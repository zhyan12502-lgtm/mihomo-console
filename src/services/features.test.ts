import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeProxies, mergeProviderProxies, decodeConnections } from '../api/decode';
import { createContext } from '../api/transport';
import { getProxies, testGroupDelay, testProxyDelay } from '../api/mihomo';
import { DEFAULT_SETTINGS } from '../config/settings';
import { switchAndClean } from './switchProxy';
import { applyScene } from './scenes';
import { delayColor, nodeDelay, sortByDelay } from '../utils/delay';
import { activeGroupFilters, connectionTarget, filterConnections } from '../utils/connections';
const context = () => createContext('real', { ...DEFAULT_SETTINGS, apiBase: 'http://controller' });
afterEach(() => vi.unstubAllGlobals());
describe('provider 合并与无元数据容错', () => {
  it('保留主列表组信息、合并 provider 节点历史/类型/alive；无元数据成员可选', async () => {
    const raw = {
      proxies: {
        g: { type: 'Selector', all: ['provider/node', 'unlisted'], now: 'provider/node' },
      },
    };
    const providers = {
      providers: {
        airport: {
          proxies: [
            {
              name: 'provider/node',
              type: 'Trojan',
              alive: true,
              history: [{ time: '2026-12-01', delay: 45 }],
            },
            { name: 'broken' },
          ],
        },
      },
    };
    const merged = mergeProviderProxies(decodeProxies(raw), providers);
    expect(merged['provider/node']).toMatchObject({
      type: 'Trojan',
      alive: true,
      history: [{ time: '2026-12-01', delay: 45 }],
    });
    expect(merged.unlisted.metadataMissing).toBe(true);
    expect(nodeDelay('unlisted', merged).delay).toBeNull();
    let selected = 'provider/node';
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (path === '/providers/proxies') throw new TypeError('optional failed');
      if (path === '/proxies')
        return Response.json({ proxies: { g: { ...raw.proxies.g, now: selected } } });
      if (init.method === 'PUT') {
        selected = JSON.parse(String(init.body)).name;
        return new Response(null, { status: 204 });
      }
      return Response.json({ connections: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await switchAndClean('g', 'unlisted', context());
    expect(result.status).toBe('success');
    expect(selected).toBe('unlisted');
    expect(fetchMock.mock.calls.find(([, init]) => init.method === 'PUT')?.[1].body).toBe(
      '{"name":"unlisted"}',
    );
  });
  it('主列表与 provider 请求并行，provider 不可用仍可读取主列表', async () => {
    const started: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        started.push(new URL(url).pathname);
        if (url.endsWith('/providers/proxies')) return new Response(null, { status: 404 });
        return Response.json({
          proxies: { g: { type: 'Selector', all: ['only-in-all'], now: 'only-in-all' } },
        });
      }),
    );
    const result = await getProxies(context());
    expect(started).toEqual(['/proxies', '/providers/proxies']);
    expect(result['only-in-all']).toMatchObject({ name: 'only-in-all', metadataMissing: true });
  });
});
describe('场景并发与一次去重清理', () => {
  it('跳过无效映射，并发 PUT；重叠链只删除一次且不删除失败组的独立连接', async () => {
    const selected: Record<string, string> = { a: 'old', b: 'old', c: 'old' };
    let running = 0;
    let max = 0;
    const deleted: string[] = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (path === '/proxies')
        return Response.json({
          proxies: Object.fromEntries(
            Object.keys(selected).map((name) => [
              name,
              { type: 'Selector', now: selected[name], all: ['old', 'new'] },
            ]),
          ),
        });
      if (path === '/providers/proxies') return new Response(null, { status: 404 });
      if (init.method === 'PUT') {
        const name = decodeURIComponent(path.slice('/proxies/'.length));
        max = Math.max(max, ++running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        if (name === 'c') return new Response(null, { status: 400 });
        selected[name] = 'new';
        return new Response(null, { status: 204 });
      }
      if (path === '/connections')
        return Response.json({
          connections: [
            { id: 'overlap/1', chains: ['a', 'b'] },
            { id: 'overlap/1', chains: ['a'] },
            { id: 'b-only', chains: ['b'] },
            { id: 'failed-group', chains: ['c'] },
            { id: 'direct', chains: ['DIRECT'] },
          ],
        });
      deleted.push(decodeURIComponent(path.slice('/connections/'.length)));
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await applyScene(
      {
        id: 'test',
        label: '批量',
        bindings: [
          ...['a', 'b', 'c'].map((groupName) => ({ groupName, memberName: 'new' })),
          { groupName: 'missing', memberName: 'new' },
          { groupName: 'a', memberName: 'invalid' },
        ],
      },
      context(),
    );
    expect(max).toBe(3);
    expect(result).toMatchObject({ changed: 2, skipped: 2, failed: 1, uncertain: 0 });
    expect(
      fetchMock.mock.calls.filter(([url]) => new URL(url).pathname === '/connections'),
    ).toHaveLength(1);
    expect(deleted.sort()).toEqual(['b-only', 'overlap/1']);
    expect(result.cleanup?.processed).toBe(2);
    expect(result.message).toContain('部分完成');
  });
});
describe('延迟与审计筛选', () => {
  it('测速路径段与 query 各自编码，排序将超时/未知沉底且稳定', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      Response.json(
        new URL(url).pathname.startsWith('/group/') ? { 'node/a': 120 } : { delay: 45 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    await testGroupDelay('🚀 group/a?#%', context());
    await testProxyDelay(' node/+&', context());
    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe(
      `/group/${encodeURIComponent('🚀 group/a?#%')}/delay`,
    );
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('url')).toBe(
      DEFAULT_SETTINGS.testUrl,
    );
    const proxies = decodeProxies({
      proxies: Object.fromEntries(
        [
          ['unknown', null],
          ['timeout', 0],
          ['slow', 301],
          ['fast', 119],
          ['amber', 120],
        ].map(([name, delay]) => [
          name,
          { type: 'SS', history: delay === null ? [] : [{ time: '2026-12-01', delay }] },
        ]),
      ),
    });
    expect(sortByDelay(['unknown', 'timeout', 'slow', 'fast', 'amber'], proxies)).toEqual([
      'fast',
      'amber',
      'slow',
      'unknown',
      'timeout',
    ]);
    expect([
      delayColor(119),
      delayColor(120),
      delayColor(300),
      delayColor(301),
      delayColor(null, true),
    ]).toEqual(['#10B981', '#F59E0B', '#F59E0B', '#EF4444', '#EF4444']);
  });
  it('组名全等筛选与域名/IP搜索取交集；显示规则、IPv6端口', () => {
    const snapshot = decodeConnections({
      connections: [
        {
          id: '1',
          chains: ['🤖 AI服务'],
          metadata: { host: 'API.Example.com', destinationIP: '1.2.3.4' },
          rule: 'DOMAIN',
          rulePayload: 'example.com',
        },
        { id: '2', chains: ['🤖 AI服务 copy'], metadata: { host: 'other.com' } },
        {
          id: '3',
          chains: ['DIRECT'],
          metadata: { destinationIP: '2001:db8::1', destinationPort: '443' },
        },
      ],
    });
    expect(
      filterConnections(snapshot.connections, '🤖 AI服务', 'example').map((c) => c.id),
    ).toEqual(['1']);
    expect(filterConnections(snapshot.connections, '', '1.2.3').map((c) => c.id)).toEqual(['1']);
    expect(filterConnections(snapshot.connections, 'DIRECT', 'example')).toEqual([]);
    expect(connectionTarget(snapshot.connections[2])).toBe('[2001:db8::1]:443');
    expect(snapshot.connections[0].rulePayload).toBe('example.com');
    const proxies = decodeProxies({
      proxies: { '🤖 AI服务': { type: 'Selector', all: ['n'], now: 'n' } },
    });
    expect(activeGroupFilters(snapshot.connections, proxies)).toEqual(['🤖 AI服务']);
  });
});
