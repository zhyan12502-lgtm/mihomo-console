import { readItem, writeItem, storageKeys } from '../utils/storage';
import { assessPurity } from '../api/probe';
import { create } from 'zustand';
import type { RequestContext } from '../domain/types';
import type { ExitProbe, NodeProbe } from '../api/probe';
type HealthCache = { exit: ExitProbe | null; nodes: Record<string, NodeProbe> };
export const EMPTY_HEALTH_CACHE: HealthCache = { exit: null, nodes: Object.create(null) };
export function cachedNode(cache: HealthCache | undefined, name: string | null) {
  return name && cache && Object.hasOwn(cache.nodes, name) ? cache.nodes[name] : undefined;
}
export const healthKey = (context: RequestContext) =>
  `mihomo.health.${context.mode}.${encodeURIComponent(context.settings.apiBase)}.v1`;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export function readHealthCache(key: string): HealthCache {
  try {
    const raw: unknown = JSON.parse(readItem(key) || 'null');
    if (!object(raw)) return EMPTY_HEALTH_CACHE;
    let exit: ExitProbe | null = null;
    const candidate = raw.exit;
    if (
      object(candidate) &&
      typeof candidate.ip === 'string' &&
      typeof candidate.checkedAt === 'number' &&
      ['ipapi.is', 'ipwho.is', 'demo'].includes(String(candidate.source)) &&
      object(candidate.signals) &&
      [
        'country',
        'countryCode',
        'region',
        'city',
        'asn',
        'org',
        'isp',
        'companyType',
        'abuserScore',
        'note',
      ].every((name) => typeof candidate[name] === 'string')
    ) {
      if (
        candidate.purity === null ||
        (object(candidate.purity) &&
          typeof candidate.purity.score === 'number' &&
          typeof candidate.purity.label === 'string' &&
          Array.isArray(candidate.purity.deductions) &&
          candidate.purity.deductions.every(
            (item) =>
              object(item) && typeof item.label === 'string' && typeof item.points === 'number',
          ))
      ) {
        exit = candidate as unknown as ExitProbe;
        if (exit.purity) {
          const purity =
            exit.source === 'ipwho.is'
              ? null
              : assessPurity({ ...exit.signals, companyType: exit.companyType });
          exit = { ...exit, purity, note: purity ? exit.note : '基础信息（纯净度字段不完整）' };
        }
      }
    }
    const nodes: Record<string, NodeProbe> = Object.create(null);
    if (object(raw.nodes))
      for (const [name, probe] of Object.entries(raw.nodes)) {
        if (
          object(probe) &&
          probe.nodeName === name &&
          typeof probe.checkedAt === 'number' &&
          Array.isArray(probe.results) &&
          probe.results.every(
            (item) =>
              object(item) &&
              typeof item.id === 'string' &&
              typeof item.label === 'string' &&
              (item.delay === null || typeof item.delay === 'number') &&
              ['ok', 'unreachable'].includes(String(item.status)),
          )
        )
          nodes[name] = probe as unknown as NodeProbe;
      }
    return { exit, nodes };
  } catch {
    return EMPTY_HEALTH_CACHE;
  }
}
type HealthState = {
  exitEpoch: number;
  clearExits: () => Promise<void>;
  open: boolean;
  broughtNode: string | null;
  caches: Record<string, HealthCache>;
  show: (node?: string) => void;
  close: () => void;
  hydrate: (context: RequestContext) => void;
  saveExit: (context: RequestContext, exit: ExitProbe) => Promise<boolean>;
  saveNode: (context: RequestContext, probe: NodeProbe) => Promise<boolean>;
};
export const useHealth = create<HealthState>((set, get) => {
  async function save(
    context: RequestContext,
    transform: (cache: HealthCache) => HealthCache,
  ): Promise<boolean> {
    const key = healthKey(context);
    const cache = transform(get().caches[key] || readHealthCache(key));
    set({ caches: { ...get().caches, [key]: cache } });
    try {
      await writeItem(key, JSON.stringify(cache));
      return true;
    } catch {
      return false;
    }
  }
  return {
    exitEpoch: 0,
    clearExits: async () => {
      const caches = { ...get().caches };
      const keys = new Set(
        [...Object.keys(caches), ...storageKeys()].filter((key) =>
          key.startsWith('mihomo.health.'),
        ),
      );
      const writes: Promise<void>[] = [];
      for (const key of keys) {
        const cache = caches[key] || readHealthCache(key);
        caches[key] = { ...cache, exit: null };
        writes.push(writeItem(key, JSON.stringify(caches[key])));
      }
      set({ caches, exitEpoch: get().exitEpoch + 1 });
      await Promise.all(writes);
    },
    open: false,
    broughtNode: null,
    caches: {},
    show: (node) => set({ open: true, broughtNode: node || null }),
    close: () => set({ open: false, broughtNode: null }),
    hydrate: (context) => {
      const key = healthKey(context);
      if (!get().caches[key]) set({ caches: { ...get().caches, [key]: readHealthCache(key) } });
    },
    // 出口只缓存为 browser-default，不把浏览器出口误归属到某个指定节点。
    saveExit: (context, exit) => save(context, (cache) => ({ ...cache, exit })),
    saveNode: (context, probe) =>
      save(context, (cache) => ({
        ...cache,
        nodes: Object.assign(
          Object.create(null),
          Object.fromEntries(
            Object.entries({ ...cache.nodes, [probe.nodeName]: probe })
              .sort(([, a], [, b]) => b.checkedAt - a.checkedAt)
              .slice(0, 60),
          ),
        ),
      })),
  };
});
