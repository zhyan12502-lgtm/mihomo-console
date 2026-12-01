import type { RequestContext } from '../domain/types';
import { ApiError } from './errors';

function segment(value: string): string {
  if (!value || value === '.' || value === '..')
    throw new ApiError('名称或连接 ID 缺少有效路径段', 400);
  return encodeURIComponent(value);
}
export const paths = {
  providers: '/providers/proxies',
  groupDelay: (name: string) => `/group/${segment(name)}/delay`,
  proxyDelay: (name: string) => `/proxies/${segment(name)}/delay`,
  providerDelay: (provider: string, name: string, compact = false) =>
    `/providers/proxies/${segment(provider)}/${compact ? '' : 'proxies/'}${segment(name)}/healthcheck`,
  version: '/version',
  proxies: '/proxies',
  connections: '/connections',
  traffic: '/traffic',
  proxy: (name: string) => `/proxies/${segment(name)}`,
  connection: (id: string) => `/connections/${segment(id)}`,
};
const pageOrigin = () =>
  typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
export function controllerUrl(base: string, origin = pageOrigin()): URL {
  const invalid = () =>
    new ApiError('API Base 应为同源绝对路径或完整 http(s) 地址，不含凭据、查询或片段', 400);
  if (!base || base.trim() !== base || /[\\\x00-\x1f\x7f-\x9f?#]/.test(base)) throw invalid();
  const relative = base.startsWith('/');
  if (relative ? base.startsWith('//') : !/^https?:\/\//i.test(base)) throw invalid();
  let url: URL;
  try {
    url = new URL(base, origin);
  } catch {
    throw invalid();
  }
  if ((relative && url.origin !== origin) || url.username || url.password) throw invalid();
  return url;
}
export function controllerKey(base: string): string {
  const url = controllerUrl(base);
  const key = url.href.replace(/\/+$/, '');
  if (
    url.origin === pageOrigin() &&
    /^\/mihomo(?:\/|$)/.test(url.pathname) &&
    typeof __CONTROLLER_TARGET__ !== 'undefined'
  )
    return JSON.stringify([key, __CONTROLLER_TARGET__]);
  return key;
}
export function boundSecret(context: RequestContext): string {
  return context.credentialOwner === controllerKey(context.settings.apiBase)
    ? context.settings.secret
    : '';
}
export function buildApiUrl(base: string, path: string, origin = pageOrigin()): string {
  return new URL(controllerUrl(base, origin).href.replace(/\/+$/, '') + path).href;
}
export function buildWSUrl(
  base: string,
  path: string,
  secret: string,
  origin = pageOrigin(),
): string {
  const url = new URL(buildApiUrl(base, path, origin));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  if (secret) url.searchParams.set('token', secret);
  return url.href;
}
