import type { Proxies } from '../domain/types';
export type ResolvedNode = {
  name: string | null;
  delay: number | null;
  time: string | null;
  chain: string[];
  issue?: string;
};
export function resolveFinalNode(groupName: string, proxies: Proxies): ResolvedNode {
  const visited = new Set<string>();
  const chain: string[] = [];
  let name = groupName;
  for (let depth = 0; depth < 16; depth++) {
    if (visited.has(name))
      return { name: null, delay: null, time: null, chain, issue: '策略组存在循环引用' };
    visited.add(name);
    chain.push(name);
    const proxy = proxies[name];
    if (!proxy) return { name: null, delay: null, time: null, chain, issue: `找不到成员：${name}` };
    if (!proxy.all) {
      const history = [...proxy.history].sort(
        (a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0),
      )[0];
      return {
        name,
        delay: history && history.delay > 0 ? history.delay : null,
        time: history?.time || null,
        chain,
      };
    }
    if (proxy.type.toLowerCase() === 'loadbalance')
      return { name: null, delay: null, time: null, chain, issue: '负载均衡 · 多出口' };
    if (!proxy.now || !proxy.all.includes(proxy.now))
      return { name: null, delay: null, time: null, chain, issue: '当前选择不可解析' };
    name = proxy.now;
  }
  return { name: null, delay: null, time: null, chain, issue: '嵌套超过 16 层' };
}
