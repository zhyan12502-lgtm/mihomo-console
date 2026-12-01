import { describe, expect, it } from 'vitest';
import { decodeConnections, decodeProxies } from '../api/decode';
import { categoryOf, demoTopology, groupNodeMembers, splitGroups } from '../config/topology';
import { resolveFinalNode } from './proxyChain';
describe('嵌套策略解析与分类', () => {
  it('分别保留直接选择与叶子，并按时间选择最新延迟', () => {
    const proxies = decodeProxies({
      proxies: {
        app: { type: 'Selector', all: ['region'], now: 'region' },
        region: { type: 'Selector', all: ['香港/01'], now: '香港/01' },
        '香港/01': {
          type: 'SS',
          history: [
            { time: '2026-12-01', delay: 80 },
            { time: '2026-11-01', delay: 30 },
          ],
        },
      },
    });
    expect(resolveFinalNode('app', proxies)).toMatchObject({
      name: '香港/01',
      delay: 80,
      chain: ['app', 'region', '香港/01'],
    });
    expect(proxies.app.now).toBe('region');
    expect(splitGroups(proxies, demoTopology).core.map((p) => p.name)).toEqual(['app']);
  });
  it('循环、缺失引用、多出口均返回可显示的限制说明', () => {
    const proxies = decodeProxies({
      proxies: {
        a: { type: 'Selector', all: ['b'], now: 'b' },
        b: { type: 'Selector', all: ['a'], now: 'a' },
        multi: { type: 'LoadBalance', all: ['a'] },
      },
    });
    expect(resolveFinalNode('a', proxies).issue).toContain('循环');
    expect(resolveFinalNode('missing', proxies).issue).toContain('找不到');
    expect(resolveFinalNode('multi', proxies).issue).toContain('多出口');
  });
  it('最新延迟为 0 时不回退旧值，不显示 0ms', () => {
    const proxies = decodeProxies({
      proxies: {
        node: {
          type: 'SS',
          history: [
            { time: '2026-12-01', delay: 0 },
            { time: '2026-11-01', delay: 15 },
          ],
        },
      },
    });
    expect(resolveFinalNode('node', proxies).delay).toBeNull();
  });
  it.each([
    ['🔗 中转', '链式中转'],
    ['🏠 自建', '自建与保底'],
    ['✈️ 机场', '商业机场'],
    ['✈ 机场', '商业机场'],
    ['☁️ 商业', '商业机场'],
    ['☁ 商业', '商业机场'],
    ['🛡️ 商业', '商业机场'],
    ['🛡 商业', '商业机场'],
    ['🏠 🛡️ 直连主备', '自建与保底'],
    ['DIRECT', '基础与其他'],
    ['普通节点', '基础与其他'],
  ])('只根据 emoji 前缀分类 %s', (name, expected) => expect(categoryOf(name)).toBe(expected));
  it('规范化前导空白和所有变体选择符，只保留四类且不改变原名', () => {
    const names = [
      '  ☁️ ⚡ 云选',
      '\t🛡️ ⚡ 机场选',
      '🏠 🛡️ 直连主备',
      ' 🔗 🇺🇸 盐湖城中转',
      'literal%2Fname',
    ];
    const result = groupNodeMembers(names);
    expect(result.map((item) => item.label)).toEqual([
      '链式中转',
      '自建与保底',
      '商业机场',
      '基础与其他',
    ]);
    expect(result[2].members).toEqual(names.slice(0, 2));
    expect(result.flatMap((item) => item.members).sort()).toEqual([...names].sort());
    expect(categoryOf(' \uFE0F☁\uFE0F cloud')).toBe('商业机场');
    expect(categoryOf('REJECT')).toBe('基础与其他');
  });
  it('真实分层只保留现有入口，未知与非 select 组进入底池；隐藏组不展示', () => {
    const selector = { type: 'Selector', all: ['DIRECT'], now: 'DIRECT' };
    const proxies = decodeProxies({
      proxies: {
        '🎮 Steam': selector,
        '🤖 AI服务': selector,
        '🚀 节点测速': selector,
        '🇨🇳 国内网站': selector,
        '🏠 ⚡ 漏网自动优选': { ...selector, type: 'URLTest' },
        未分类手动组: selector,
        隐藏底池: { ...selector, hidden: true },
        DIRECT: { type: 'Direct' },
      },
    });
    const result = splitGroups(proxies);
    expect(result.core.map((group) => group.name)).toEqual(['🤖 AI服务', '🎮 Steam']);
    expect(result.secondary.map((group) => group.name)).toEqual(['🇨🇳 国内网站', '🚀 节点测速']);
    expect(result.background.map((group) => group.name)).toEqual([
      '🏠 ⚡ 漏网自动优选',
      '未分类手动组',
    ]);
    expect(result.core.some((group) => group.name === '🌐 日常代理')).toBe(false);
    expect(splitGroups({}).core).toEqual([]);
  });
  it('拒绝错误结构，兼容内核空连接 null', () => {
    expect(() => decodeProxies({ proxies: [] })).toThrow('格式');
    expect(() => decodeConnections({ connections: [{}] })).toThrow('格式');
    expect(decodeConnections({ connections: null }).connections).toEqual([]);
  });
});
