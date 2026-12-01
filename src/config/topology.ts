import type { Proxies, Proxy } from '../domain/types';

export type Topology = { core: string[]; secondary: string[] };
// 使用内核中的原始完整名称；不存在、隐藏或类型不适用的入口自动跳过。
export const topology: Topology = {
  core: ['🤖 AI服务', '🌐 日常代理', '🎮 Steam', '🐟 漏网之鱼'],
  secondary: ['🇨🇳 国内网站', '🚀 节点测速', '🎬 影院/Emby'],
};
export const demoTopology: Topology = { core: [], secondary: [] };
export type Scene = {
  id: string;
  label: string;
  bindings: { groupName: string; memberName: string }[];
};
// 默认预设；自定义副本按真实/演示空间分别持久化。
export const scenes: Scene[] = [
  {
    id: 'daily-ai-hk-jp',
    label: '日常 AI + 港日',
    bindings: [
      { groupName: '🤖 AI服务', memberName: '🔗 🇺🇸 盐湖城中转' },
      { groupName: '🌐 日常代理', memberName: '✈️ ⚡ iKuuu优选' },
      { groupName: '🇨🇳 国内网站', memberName: 'DIRECT' },
      { groupName: '🐟 漏网之鱼', memberName: '🏠 ⚡ 漏网自动优选' },
    ],
  },
  {
    id: 'direct-low-latency',
    label: '直连低延迟',
    bindings: [
      { groupName: '🤖 AI服务', memberName: '🏠 🇺🇸 盐湖城直连' },
      { groupName: '🌐 日常代理', memberName: '🏠 🛡️ 直连主备' },
      { groupName: '🎮 Steam', memberName: '🏠 🇭🇰 香港直连' },
    ],
  },
  {
    id: 'salt-lake-clean',
    label: '全局盐湖城纯净',
    bindings: ['🤖 AI服务', '🌐 日常代理', '🐟 漏网之鱼'].map((groupName) => ({
      groupName,
      memberName: '🔗 🇺🇸 盐湖城中转',
    })),
  },
  {
    id: 'emergency-fallback',
    label: '紧急保底',
    bindings: ['🤖 AI服务', '🌐 日常代理'].map((groupName) => ({
      groupName,
      memberName: '🏠 🆘 最终保底SS',
    })),
  },
];
export const nodeCategories = [
  { prefixes: ['🔗'], label: '链式中转' },
  { prefixes: ['🏠'], label: '自建与保底' },
  { prefixes: ['✈', '☁', '🛡'], label: '商业机场' },
  { prefixes: [], label: '基础与其他' },
] as const;
export function categoryOf(name: string): string {
  const normalized = name.trimStart().replace(/\uFE0F/g, '');
  return (
    nodeCategories.find(({ prefixes }) => prefixes.some((prefix) => normalized.startsWith(prefix)))
      ?.label || '基础与其他'
  );
}
export function groupNodeMembers(names: string[]) {
  return nodeCategories.flatMap(({ label }) => {
    const members = names.filter((name) => categoryOf(name) === label);
    return members.length ? [{ label, members }] : [];
  });
}
export const isGroup = (proxy: Proxy) => Array.isArray(proxy.all);
export const isSelector = (proxy: Proxy) =>
  ['selector', 'select'].includes(proxy.type.toLowerCase()) && isGroup(proxy);
export function splitGroups(
  proxies: Proxies,
  config: Topology = topology,
): {
  core: Proxy[];
  secondary: Proxy[];
  background: Proxy[];
  missing: string[];
} {
  const groups = Object.values(proxies).filter((p) => isGroup(p) && !p.hidden);
  const referenced = new Set(groups.flatMap((p) => p.all || []));
  const configured = new Set([...config.core, ...config.secondary]);
  const core = config.core.length
    ? config.core.flatMap((name) =>
        proxies[name] && isSelector(proxies[name]) && !proxies[name].hidden ? [proxies[name]] : [],
      )
    : groups.filter(
        (p) => isSelector(p) && !referenced.has(p.name) && !config.secondary.includes(p.name),
      );
  if (!core.length && !config.core.length) core.push(...groups.filter(isSelector).slice(0, 4));
  const coreNames = new Set(core.map((p) => p.name));
  const secondary = config.secondary.flatMap((name) =>
    proxies[name] && isSelector(proxies[name]) && !proxies[name].hidden && !coreNames.has(name)
      ? [proxies[name]]
      : [],
  );
  const entryNames = new Set([...coreNames, ...secondary.map((p) => p.name)]);
  return {
    core,
    secondary,
    background: groups.filter((p) => !entryNames.has(p.name)),
    missing: [...configured].filter((name) => !proxies[name] || !isGroup(proxies[name])),
  };
}
