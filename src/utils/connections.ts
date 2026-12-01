import type { Connection, Proxies } from '../domain/types';
import { demoTopology, splitGroups, topology, isGroup } from '../config/topology';
export function connectionTarget(connection: Connection): string {
  if (connection.metadata.host) return connection.metadata.host;
  const ip = connection.metadata.destinationIP;
  if (!ip) return '未知目标';
  return connection.metadata.destinationPort
    ? `${ip.includes(':') ? `[${ip}]` : ip}:${connection.metadata.destinationPort}`
    : ip;
}
export function filterConnections(
  connections: Connection[],
  group: string,
  query: string,
): Connection[] {
  const text = query.trim().toLocaleLowerCase();
  return connections.filter(
    (connection) =>
      (!group || connection.chains?.includes(group)) &&
      (!text ||
        [
          connection.metadata.host,
          connection.metadata.destinationIP,
          connectionTarget(connection),
        ].some((value) => value?.toLocaleLowerCase().includes(text))),
  );
}
export function activeGroupFilters(
  connections: Connection[],
  proxies: Proxies,
  mock = false,
): string[] {
  const { core, secondary } = splitGroups(proxies, mock ? demoTopology : topology);
  const groups = Object.values(proxies).filter((proxy) => isGroup(proxy) && !proxy.hidden);
  const referenced = new Set(groups.flatMap((proxy) => proxy.all || []));
  const roots = groups.filter((proxy) => !referenced.has(proxy.name));
  return [
    ...new Map([...core, ...secondary, ...roots].map((proxy) => [proxy.name, proxy])).values(),
  ]
    .filter((group) => connections.some((c) => c.chains?.includes(group.name)))
    .map((group) => group.name);
}
