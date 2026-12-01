import type { Proxy, RequestContext } from '../domain/types';
import { ApiError } from './errors';
import { externalRequest } from './transport';
import { testProxyDelay } from './mihomo';

export type RiskSignals = {
  is_tor?: boolean;
  is_abuser?: boolean;
  is_proxy?: boolean;
  is_vpn?: boolean;
  is_datacenter?: boolean;
  companyType?: string;
};
export type Purity = {
  score: number;
  label: string;
  deductions: { label: string; points: number }[];
};
export function purityLabel(score: number): string {
  return score >= 90
    ? '住宅/商宽纯净'
    : score >= 70
      ? '机房干净'
      : score >= 45
        ? '中风控'
        : '高风控/滥用';
}
export function scorePurity(signals: RiskSignals): Purity {
  const deductions: Purity['deductions'] = [];
  for (const [flag, points, label] of [
    [signals.is_tor, 45, 'Tor 标记'],
    [signals.is_abuser, 35, '滥用标记'],
    [signals.is_proxy, 20, '代理标记'],
    [signals.is_vpn, 20, 'VPN 标记'],
    [signals.is_datacenter || signals.companyType === 'hosting', 18, '机房/托管网络'],
  ] as const)
    if (flag) deductions.push({ label, points });
  const score = Math.max(
    0,
    Math.min(100, 100 - deductions.reduce((sum, item) => sum + item.points, 0)),
  );
  return { score, label: purityLabel(score), deductions };
}
export function assessPurity(signals: RiskSignals): Purity | null {
  if (!signals.companyType?.trim() || signals.companyType.trim().toLowerCase() === 'unknown')
    return null;
  for (const flag of ['is_tor', 'is_abuser', 'is_proxy', 'is_vpn', 'is_datacenter'] as const) {
    if (typeof signals[flag] !== 'boolean') return null;
  }
  return scorePurity(signals);
}
export type ExitProbe = {
  source: 'ipapi.is' | 'ipwho.is' | 'demo';
  ip: string;
  country: string;
  countryCode: string;
  region: string;
  city: string;
  asn: string;
  org: string;
  isp: string;
  companyType: string;
  abuserScore: string;
  signals: RiskSignals;
  purity: Purity | null;
  note: string;
  checkedAt: number;
};
export const probeTargets = [
  { id: 'google', label: 'Google / Gemini', url: 'https://www.google.com/generate_204' },
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/cdn-cgi/trace' },
  { id: 'claude', label: 'Claude', url: 'https://claude.ai/cdn-cgi/trace' },
  { id: 'github', label: 'GitHub', url: 'https://github.com/favicon.ico' },
] as const;
export type TargetResult = {
  id: string;
  label: string;
  delay: number | null;
  status: 'ok' | 'unreachable';
};
export type NodeProbe = { nodeName: string; checkedAt: number; results: TargetResult[] };
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';
function validIP(ip: string): boolean {
  return (
    (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every((part) => Number(part) <= 255)) ||
    (/^[0-9a-f:]+$/i.test(ip) && ip.includes(':'))
  );
}
export function parseExitProbe(raw: unknown, source: 'ipapi.is' | 'ipwho.is'): ExitProbe {
  const data = record(raw);
  if (!validIP(text(data.ip)) || data.success === false || data.error)
    throw new ApiError('出口检测源未返回有效 IP', 0, 'format');
  const location = source === 'ipapi.is' ? record(data.location) : data;
  const company = record(data.company);
  const asn = record(data.asn);
  const connection = record(data.connection);
  const signals: RiskSignals = {};
  for (const key of ['is_tor', 'is_abuser', 'is_proxy', 'is_vpn', 'is_datacenter'] as const)
    if (typeof data[key] === 'boolean') signals[key] = data[key];
  const companyType = typeof company.type === 'string' ? company.type.trim().toLowerCase() : '';
  signals.companyType = companyType;
  const purity = source === 'ipapi.is' ? assessPurity(signals) : null;
  return {
    source,
    ip: text(data.ip),
    country: text(location.country || data.country),
    countryCode: text(location.country_code || data.country_code).toUpperCase(),
    region: text(location.state || location.region || data.region),
    city: text(location.city || data.city),
    asn: text(asn.asn || connection.asn || (typeof data.asn === 'number' ? data.asn : '')),
    org: text(asn.org || connection.org || (typeof data.asn === 'string' ? data.asn : '')),
    isp: text(
      company.name || connection.isp || (typeof data.company === 'string' ? data.company : ''),
    ),
    companyType,
    abuserScore: text(data.abuser_score ?? company.abuser_score ?? asn.abuser_score),
    signals,
    purity,
    note:
      source === 'ipwho.is'
        ? '基础信息（纯净度源降级）'
        : purity
          ? '启发式评分，仅供参考'
          : '基础信息（纯净度字段不完整）',
    checkedAt: Date.now(),
  };
}
export async function probeExit(signal?: AbortSignal): Promise<ExitProbe> {
  try {
    return parseExitProbe(
      await externalRequest('https://api.ipapi.is/', { timeoutMs: 8000, signal }),
      'ipapi.is',
    );
  } catch (error) {
    if (signal?.aborted || (error instanceof ApiError && error.kind === 'cancelled')) throw error;
    return parseExitProbe(
      await externalRequest('https://ipwho.is/', { timeoutMs: 8000, signal }),
      'ipwho.is',
    );
  }
}
export async function probeNode(
  nodeName: string,
  context: RequestContext,
  onResult?: (result: TargetResult) => void,
  proxy?: Proxy,
): Promise<NodeProbe> {
  const results = await Promise.all(
    probeTargets.map(async (target): Promise<TargetResult> => {
      let result: TargetResult;
      try {
        const delay = await testProxyDelay(nodeName, context, proxy, target.url);
        result = {
          id: target.id,
          label: target.label,
          delay: delay > 0 ? delay : null,
          status: delay > 0 ? 'ok' : 'unreachable',
        };
      } catch (error) {
        if (
          context.controller.signal.aborted ||
          !(error instanceof ApiError) ||
          (error.status !== 504 && error.kind !== 'unreachable')
        )
          throw error;
        result = { id: target.id, label: target.label, delay: null, status: 'unreachable' };
      }
      if (!context.controller.signal.aborted) onResult?.(result);
      return result;
    }),
  );
  return { nodeName, checkedAt: Date.now(), results };
}
export function maskIP(ip: string): string {
  if (ip.includes(':')) {
    const parts = ip.split(':').filter(Boolean);
    return parts.length ? `${parts.slice(0, 2).join(':')}:*:*` : '****';
  }
  const parts = ip.split('.');
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : '****';
}
export function countryFlag(code: string): string {
  return /^[A-Z]{2}$/i.test(code)
    ? [...code.toUpperCase()]
        .map((char) => String.fromCodePoint(127397 + char.charCodeAt(0)))
        .join('')
    : '🌐';
}
export const isProbeExpired = (checkedAt: number, now = Date.now()) =>
  now - checkedAt > 24 * 60 * 60 * 1000;
export function demoExitProbe(): ExitProbe {
  return {
    ...parseExitProbe(
      {
        ip: '198.51.100.20',
        location: {
          country: 'United States',
          country_code: 'US',
          state: 'Utah',
          city: 'Salt Lake City',
        },
        asn: { asn: 64500, org: 'Demo Network' },
        company: { name: 'Demo ISP', type: 'hosting' },
        is_tor: false,
        is_abuser: false,
        is_proxy: false,
        is_vpn: false,
        is_datacenter: true,
      },
      'ipapi.is',
    ),
    source: 'demo',
    note: '演示数据 · 非真实出口',
  };
}
