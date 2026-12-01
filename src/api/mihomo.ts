import type { Proxy, CleanupResult, RequestContext } from '../domain/types';
import {
  decodeConnections,
  decodeProxies,
  decodeVersion,
  mergeProviderProxies,
  decodeDelay,
  decodeGroupDelays,
} from './decode';
import { ApiError } from './errors';
import { paths, buildApiUrl } from './paths';
import { createContext, openTrafficStream, request } from './transport';
import type { TrafficListeners } from './transport';

export const getVersion = async (context?: RequestContext) =>
  decodeVersion(await request(paths.version, {}, context));
export async function getProxies(context = createContext()) {
  const [data, providers] = await Promise.all([
    request(paths.proxies, {}, context),
    request(paths.providers, {}, context, 4000).catch(() => undefined),
  ]);
  return mergeProviderProxies(decodeProxies(data), providers);
}
const delayQuery = (context: RequestContext) =>
  new URLSearchParams({ timeout: '5000', url: context.settings.testUrl });
export async function testProxyDelay(
  name: string,
  context = createContext(),
  proxy?: Proxy,
  url = context.settings.testUrl,
) {
  const query = new URLSearchParams({ timeout: '5000', url });
  const readDelay = async (path: string) =>
    decodeDelay(await request(`${path}?${query}`, {}, context));
  if (!proxy?.providerOnly) return readDelay(paths.proxyDelay(name));
  if (proxy.providerAmbiguous || !proxy.providerName)
    throw new ApiError('检测失败：无法唯一确定该成员所属的 provider', 400);
  try {
    return await readDelay(paths.providerDelay(proxy.providerName, name));
  } catch (error) {
    // Mihomo versions mounting the proxy router at the provider root use the shorter route.
    if (!(error instanceof ApiError && error.status === 404) || context.controller.signal.aborted)
      throw error;
    return readDelay(paths.providerDelay(proxy.providerName, name, true));
  }
}
export const testGroupDelay = async (name: string, context = createContext()) =>
  decodeGroupDelays(await request(`${paths.groupDelay(name)}?${delayQuery(context)}`, {}, context));
export async function deleteAllConnections(context: RequestContext) {
  await request(paths.connections, { method: 'DELETE' }, context);
}
export const switchProxy = async (group: string, proxy: string, context?: RequestContext) => {
  await request(
    paths.proxy(group),
    { method: 'PUT', body: JSON.stringify({ name: proxy }) },
    context,
  );
};
export const getConnections = async (context?: RequestContext) =>
  decodeConnections(await request(paths.connections, {}, context));
export async function deleteConnection(connectionId: string, context = createContext()) {
  const path = paths.connection(connectionId);
  const collection = new URL(buildApiUrl(context.settings.apiBase, paths.connections)).pathname;
  const finalPath = new URL(buildApiUrl(context.settings.apiBase, path)).pathname;
  if (finalPath !== collection + '/' + encodeURIComponent(connectionId))
    throw new ApiError('连接 ID 未形成独立路径段', 400);
  try {
    await request(path, { method: 'DELETE' }, context);
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
}
export async function deleteConnectionBatch(
  ids: string[],
  context = createContext(),
): Promise<CleanupResult> {
  const queue = [...new Set(ids)];
  const failedIds: string[] = [];
  let cursor = 0;
  let processed = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (cursor < queue.length) {
        const id = queue[cursor++];
        try {
          await deleteConnection(id, context);
          processed++;
        } catch {
          failedIds.push(id);
        }
      }
    }),
  );
  return { matched: queue.length, processed, failedIds, unknown: 0 };
}
export async function closeAffectedConnections(
  groupName: string,
  context = createContext(),
): Promise<CleanupResult> {
  return closeAffectedGroups(new Set([groupName]), context);
}
export async function closeAffectedGroups(
  groups: Set<string>,
  context = createContext(),
  frozen = new Set<string>(),
): Promise<CleanupResult> {
  if (!groups.size) return { matched: 0, processed: 0, failedIds: [], unknown: 0 };
  const snapshot = await getConnections(context);
  const affectedIds = snapshot.connections
    .filter((conn) => conn.chains?.some((name) => groups.has(name)))
    .map((conn) => conn.id)
    .filter((id) => !frozen.has(id));
  for (const id of affectedIds) frozen.add(id);
  const result = await deleteConnectionBatch(affectedIds, context);
  result.unknown = snapshot.connections.filter((conn) => !conn.chains).length;
  return result;
}
export const connectTrafficWS = (listeners: TrafficListeners, context?: RequestContext) =>
  openTrafficStream(listeners, context);
