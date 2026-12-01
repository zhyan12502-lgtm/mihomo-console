import { formatMismatch } from './errors';
import type { Connection, ConnectionSnapshot, Proxies, Traffic } from '../domain/types';

const record = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const strings = (x: unknown): x is string[] =>
  Array.isArray(x) && x.every((v) => typeof v === 'string');
const number = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
export function decodeVersion(data: unknown): string {
  if (!record(data) || typeof data.version !== 'string') throw formatMismatch();
  return data.version;
}
export function decodeProxies(data: unknown): Proxies {
  if (!record(data) || !record(data.proxies)) throw formatMismatch();
  const result: Proxies = Object.create(null) as Proxies;
  const referenced = new Set<string>();
  for (const entry of Object.values(data.proxies))
    if (record(entry) && typeof entry.type === 'string' && strings(entry.all))
      for (const member of entry.all) referenced.add(member);
  for (const [name, value] of Object.entries(data.proxies)) {
    if (!record(value) || typeof value.type !== 'string' || !value.type) {
      if (!referenced.has(name) || (record(value) && ('all' in value || 'now' in value)))
        throw formatMismatch();
      result[name] = { name, type: 'Unknown', history: [], metadataMissing: true };
      continue;
    }
    if (['selector', 'select'].includes(value.type.toLowerCase()) && !strings(value.all))
      throw formatMismatch();
    if (value.all !== undefined && !strings(value.all)) throw formatMismatch();
    result[name] = {
      name,
      type: value.type,
      all: strings(value.all) ? value.all : undefined,
      now: typeof value.now === 'string' ? value.now : undefined,
      hidden: value.hidden === true,
      alive: typeof value.alive === 'boolean' ? value.alive : undefined,
      udp: typeof value.udp === 'boolean' ? value.udp : undefined,
      history: Array.isArray(value.history)
        ? value.history.flatMap((h: unknown) =>
            record(h) &&
            typeof h.time === 'string' &&
            typeof h.delay === 'number' &&
            Number.isFinite(h.delay)
              ? [{ time: h.time, delay: h.delay }]
              : [],
          )
        : [],
    };
  }
  return result;
}
export function mergeProviderProxies(base: Proxies, data?: unknown): Proxies {
  const merged: Proxies = Object.assign(Object.create(null), base);
  if (record(data) && record(data.providers)) {
    for (const [providerName, provider] of Object.entries(data.providers)) {
      if (!record(provider) || !Array.isArray(provider.proxies)) continue;
      for (const node of provider.proxies) {
        if (!record(node) || typeof node.name !== 'string' || typeof node.type !== 'string')
          continue;
        try {
          const decoded = decodeProxies({ proxies: { [node.name]: node } })[node.name];
          const existing = merged[node.name];
          merged[node.name] =
            existing && !existing.metadataMissing
              ? {
                  ...decoded,
                  ...existing,
                  alive: existing.alive ?? decoded.alive,
                  udp: existing.udp ?? decoded.udp,
                  history: [...existing.history, ...decoded.history].sort(
                    (a, b) => Date.parse(a.time) - Date.parse(b.time),
                  ),
                }
              : decoded;
          const proxy = merged[node.name];
          proxy.providerOnly = !Object.hasOwn(base, node.name);
          proxy.providerName = providerName;
          proxy.providerAmbiguous =
            existing?.providerAmbiguous ||
            (existing?.providerName !== undefined && existing.providerName !== providerName);
        } catch {
          /* 单个 provider 项不兼容不影响主列表。 */
        }
      }
    }
  }
  for (const proxy of Object.values(merged)) {
    for (const name of proxy.all || []) {
      if (!Object.hasOwn(merged, name))
        merged[name] = { name, type: 'Unknown', history: [], metadataMissing: true };
    }
  }
  return merged;
}
export function decodeDelay(data: unknown): number {
  if (
    !record(data) ||
    typeof data.delay !== 'number' ||
    !Number.isFinite(data.delay) ||
    data.delay < 0
  )
    throw formatMismatch();
  return data.delay;
}
export function decodeGroupDelays(data: unknown): Record<string, number> {
  if (!record(data)) throw formatMismatch();
  const values: Record<string, number> = Object.create(null);
  for (const [name, delay] of Object.entries(data)) {
    if (typeof delay !== 'number' || !Number.isFinite(delay) || delay < 0) throw formatMismatch();
    values[name] = delay;
  }
  return values;
}
export function decodeConnections(data: unknown): ConnectionSnapshot {
  if (!record(data) || !(data.connections === null || Array.isArray(data.connections)))
    throw formatMismatch();
  const connections: Connection[] = (data.connections || []).map((c: unknown) => {
    if (!record(c) || typeof c.id !== 'string' || !c.id) throw formatMismatch();
    const m = record(c.metadata) ? c.metadata : {};
    const text = (key: string) => (typeof m[key] === 'string' ? m[key] : undefined);
    return {
      id: c.id,
      chains: strings(c.chains) ? c.chains : undefined,
      metadata: {
        host: text('host'),
        destinationIP: text('destinationIP'),
        destinationPort: text('destinationPort'),
        network: text('network'),
        process: text('process'),
      },
      upload: number(c.upload),
      download: number(c.download),
      rule: typeof c.rule === 'string' ? c.rule : undefined,
      rulePayload: typeof c.rulePayload === 'string' ? c.rulePayload : undefined,
    };
  });
  return {
    connections,
    uploadTotal: number(data.uploadTotal),
    downloadTotal: number(data.downloadTotal),
  };
}
export function decodeTraffic(data: unknown): Traffic {
  if (
    !record(data) ||
    typeof data.up !== 'number' ||
    typeof data.down !== 'number' ||
    !Number.isFinite(data.up) ||
    !Number.isFinite(data.down) ||
    data.up < 0 ||
    data.down < 0
  )
    throw formatMismatch();
  return { up: data.up, down: data.down };
}
