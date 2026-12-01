import type { Proxies } from '../domain/types';
import { resolveFinalNode } from './proxyChain';
export type DelayInfo = { delay: number | null; time: string | null; timedOut: boolean };
export function nodeDelay(name: string, proxies: Proxies): DelayInfo {
  const latest = [...(proxies[name]?.history || [])].sort(
    (a, b) => Date.parse(b.time) - Date.parse(a.time),
  )[0];
  if (latest)
    return {
      delay: latest.delay > 0 ? latest.delay : null,
      time: latest.time,
      timedOut: latest.delay <= 0,
    };
  const resolved = resolveFinalNode(name, proxies);
  return {
    delay: resolved.delay,
    time: resolved.time,
    timedOut: resolved.delay === null && resolved.time !== null,
  };
}
export function sortByDelay(names: string[], proxies: Proxies): string[] {
  return [...names].sort(
    (a, b) => (nodeDelay(a, proxies).delay ?? Infinity) - (nodeDelay(b, proxies).delay ?? Infinity),
  );
}
export function delayColor(delay: number | null, timedOut = false): string {
  if (timedOut || (delay !== null && delay > 300)) return '#EF4444';
  if (delay === null) return '#98A6BB';
  return delay < 120 ? '#10B981' : '#F59E0B';
}
