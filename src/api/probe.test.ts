import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  countryFlag,
  isProbeExpired,
  maskIP,
  parseExitProbe,
  probeExit,
  probeNode,
  probeTargets,
  purityLabel,
  scorePurity,
} from './probe';
import { createContext, externalRequest } from './transport';
import { DEFAULT_SETTINGS } from '../config/settings';

const complete = {
  ip: '123.45.67.89',
  is_tor: false,
  is_abuser: false,
  is_proxy: false,
  is_vpn: false,
  is_datacenter: false,
  company: { name: 'ISP', type: 'isp', abuser_score: '0.001 (Low)' },
  location: { country: 'US', country_code: 'US', state: 'Utah', city: 'City' },
  asn: { asn: 64500, org: 'Network' },
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('纯净度规则', () => {
  it('住宅无扣分、机房只扣一次，并保留透明扣分项', () => {
    expect(scorePurity({})).toEqual({ score: 100, label: '住宅/商宽纯净', deductions: [] });
    expect(scorePurity({ is_datacenter: true, companyType: 'hosting' })).toEqual({
      score: 82,
      label: '机房干净',
      deductions: [{ label: '机房/托管网络', points: 18 }],
    });
    expect(
      scorePurity({
        is_tor: true,
        is_abuser: true,
        is_proxy: true,
        is_vpn: true,
        is_datacenter: true,
      }).score,
    ).toBe(0);
    expect(scorePurity({ is_proxy: true, is_vpn: true }).score).toBe(60);
  });
  it.each([
    [100, '住宅/商宽纯净'],
    [90, '住宅/商宽纯净'],
    [89, '机房干净'],
    [70, '机房干净'],
    [69, '中风控'],
    [45, '中风控'],
    [44, '高风控/滥用'],
    [0, '高风控/滥用'],
  ])('分级边界 %s', (score, label) => expect(purityLabel(Number(score))).toBe(label));
  it('完整字段可评分；匿名缺字段不伪报100分，支持嵌套滥用指标', () => {
    expect(parseExitProbe(complete, 'ipapi.is')).toMatchObject({
      purity: { score: 100 },
      abuserScore: '0.001 (Low)',
      asn: '64500',
      isp: 'ISP',
    });
    const sparse = parseExitProbe(
      { ip: '123.45.67.89', company: 'Anonymous ISP', location: { country_code: 'US' } },
      'ipapi.is',
    );
    expect(sparse.purity).toBeNull();
    expect(sparse.note).toContain('字段不完整');
    expect(sparse.isp).toBe('Anonymous ISP');
  });
});
describe('出口主备与外部 transport', () => {
  it('主源失败或限流后自动降级，降级不输出纯净度分数', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          ip: '203.0.113.1',
          country: 'Japan',
          country_code: 'JP',
          region: 'Tokyo',
          city: 'Tokyo',
          connection: { asn: 64501, org: 'Fallback', isp: 'ISP' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const result = await probeExit();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://api.ipapi.is/',
      'https://ipwho.is/',
    ]);
    expect(result).toMatchObject({
      ip: '203.0.113.1',
      source: 'ipwho.is',
      purity: null,
      note: '基础信息（纯净度源降级）',
      asn: '64501',
    });
  });
  it('HTTP 200 业务错误也降级，取消则不请求备用源', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'quota' }))
      .mockResolvedValueOnce(Response.json({ success: true, ip: '203.0.113.2' }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await probeExit()).source).toBe('ipwho.is');
    const controller = new AbortController();
    controller.abort();
    fetchMock.mockClear().mockRejectedValueOnce(new DOMException('abort', 'AbortError'));
    await expect(probeExit(controller.signal)).rejects.toMatchObject({ kind: 'cancelled' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('外部请求独立超时、取消且不携带 controller 凭据', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(complete));
    vi.stubGlobal('fetch', fetchMock);
    await externalRequest('https://api.ipapi.is/', { headers: { Authorization: 'never-send' } });
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(options.headers).has('Authorization')).toBe(false);
    expect(options.credentials).toBe('omit');
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) =>
          init.signal?.addEventListener('abort', () => reject(new Error('abort'))),
        ),
    );
    const waiting = expect(
      externalRequest('https://api.ipapi.is/', { timeoutMs: 50 }),
    ).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(51);
    await waiting;
  });
  it.each([
    ['123.45.67.89', '123.45.*.*'],
    ['2001:db8:1234:abcd::99', '2001:db8:*:*'],
    ['::1', '1:*:*'],
    ['invalid', '****'],
  ])('IP 脱敏 %s', (ip, masked) => expect(maskIP(ip)).toBe(masked));
  it('国旗与24小时时间边界', () => {
    expect(countryFlag('us')).toBe('🇺🇸');
    expect(countryFlag('')).toBe('🌐');
    expect(isProbeExpired(0, 86400000)).toBe(false);
    expect(isProbeExpired(0, 86400001)).toBe(true);
  });
});
describe('指定节点四目标', () => {
  it('四项并发、路径只编码一次，query保真，失败不阻塞其他目标与渐进回调', async () => {
    const name = ' 🔗 US/节点 +?# 50%';
    let running = 0;
    let maximum = 0;
    const fetchMock = vi.fn(async (url: string) => {
      const parsed = new URL(url);
      running++;
      maximum = Math.max(maximum, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      if (parsed.searchParams.get('url')?.includes('claude'))
        return new Response(null, { status: 504 });
      return Response.json({ delay: parsed.searchParams.get('url')?.includes('github') ? 0 : 42 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const context = createContext('real', {
      ...DEFAULT_SETTINGS,
      apiBase: 'http://controller',
      secret: 'local-only',
    });
    const onResult = vi.fn();
    const result = await probeNode(name, context, onResult);
    expect(maximum).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(onResult).toHaveBeenCalledTimes(4);
    for (const [index, [url]] of fetchMock.mock.calls.entries()) {
      const parsed = new URL(url);
      expect(parsed.pathname).toBe(`/proxies/${encodeURIComponent(name)}/delay`);
      expect(parsed.searchParams.get('url')).toBe(probeTargets[index].url);
      expect(parsed.searchParams.get('timeout')).toBe('5000');
    }
    expect(result.results.map((item) => item.status)).toEqual([
      'ok',
      'ok',
      'unreachable',
      'unreachable',
    ]);
    expect(result.nodeName).toBe(name);
  });
});
