import { native } from '../../utils/storage';
import { Eye, EyeOff, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import {
  countryFlag,
  demoExitProbe,
  isProbeExpired,
  maskIP,
  probeExit,
  probeNode,
  probeTargets,
} from '../../api/probe';
import type { TargetResult } from '../../api/probe';
import type { RequestContext } from '../../domain/types';
import { formatError } from '../../api/errors';
import { useConsole } from '../../store/console';
import { cachedNode, EMPTY_HEALTH_CACHE, healthKey, useHealth } from '../../store/health';
import { resolveFinalNode } from '../../utils/proxyChain';

function CheckedAt({ time }: { time: number }) {
  return (
    <p className={`mt-2 text-[10px] ${isProbeExpired(time) ? 'text-amber' : 'text-muted'}`}>
      {new Date(time).toLocaleString('zh-CN')} ·{' '}
      {isProbeExpired(time) ? '已过期（超过 24 小时）' : '检测缓存'}
    </p>
  );
}
export function HealthCheckSheet() {
  const { context, proxies, mode, status, busy, notify } = useConsole();
  const { broughtNode, close, caches, hydrate, saveExit, saveNode } = useHealth();
  const cache = caches[healthKey(context)] || EMPTY_HEALTH_CACHE;
  const choices = ['🤖 AI服务', '🌐 日常代理'].flatMap((group) => {
    const name = resolveFinalNode(group, proxies).name;
    return name && name !== 'REJECT' ? [{ label: group, node: name }] : [];
  });
  if (broughtNode) choices.unshift({ label: '带入的指定节点', node: broughtNode });
  if (!choices.length && mode === 'mock') {
    const node = resolveFinalNode('🌐 默认出口', proxies).name;
    if (node) choices.push({ label: '演示默认入口', node });
  }
  const [selected, setSelected] = useState(choices[0]?.node || '');
  const [revealed, setRevealed] = useState(false);
  const [exitLoading, setExitLoading] = useState(false);
  const [nodeLoading, setNodeLoading] = useState(false);
  const [exitError, setExitError] = useState('');
  const [nodeError, setNodeError] = useState('');
  const [progress, setProgress] = useState<Record<string, TargetResult>>({});
  const exitController = useRef<AbortController | null>(null);
  const nodeController = useRef<AbortController | null>(null);
  const validContext = (signal: AbortSignal) =>
    !signal.aborted && context === useConsole.getState().context;
  async function checkExit() {
    const epoch = useHealth.getState().exitEpoch;
    exitController.current?.abort();
    const controller = new AbortController();
    exitController.current = controller;
    setExitLoading(true);
    setExitError('');
    try {
      const result = mode === 'mock' ? demoExitProbe() : await probeExit(controller.signal);
      if (!validContext(controller.signal)) return;
      if (epoch !== useHealth.getState().exitEpoch) return;
      if (!(await saveExit(context, result))) notify('体检已完成，无法写入本地缓存');
    } catch (error) {
      if (validContext(controller.signal)) setExitError(formatError(error));
    } finally {
      if (validContext(controller.signal)) setExitLoading(false);
    }
  }
  async function checkNode(node: string) {
    if (!node || busy || status !== 'connected') return;
    nodeController.current?.abort();
    const controller = new AbortController();
    nodeController.current = controller;
    const abort = () => controller.abort();
    context.controller.signal.addEventListener('abort', abort, { once: true });
    if (context.controller.signal.aborted) controller.abort();
    const child: RequestContext = { ...context, controller };
    setNodeLoading(true);
    setNodeError('');
    setProgress({});
    try {
      const result = await probeNode(
        node,
        child,
        (item) => {
          if (validContext(controller.signal))
            setProgress((items) => ({ ...items, [item.id]: item }));
        },
        proxies[node],
      );
      if (!validContext(controller.signal)) return;
      if (!(await saveNode(context, result))) notify('体检已完成，无法写入本地缓存');
    } catch (error) {
      if (validContext(controller.signal)) {
        setNodeError(`检测失败。${formatError(error)}`);
        setNodeLoading(false);
        controller.abort();
      }
    } finally {
      context.controller.signal.removeEventListener('abort', abort);
      if (validContext(controller.signal)) setNodeLoading(false);
    }
  }
  useEffect(() => {
    hydrate(context);
    const current = useHealth.getState().caches[healthKey(context)];
    if (!current?.exit) void checkExit();
    const cancelHidden = () => {
      if (document.hidden) {
        exitController.current?.abort();
        nodeController.current?.abort();
        setExitLoading(false);
        setNodeLoading(false);
      }
    };
    document.addEventListener('visibilitychange', cancelHidden);
    return () => {
      exitController.current?.abort();
      nodeController.current?.abort();
      document.removeEventListener('visibilitychange', cancelHidden);
    };
    // 每次打开只启动一次出口检测，缓存变化不触发重复探测。
  }, []);
  useEffect(() => {
    nodeController.current?.abort();
    setNodeLoading(false);
    setProgress({});
    setNodeError('');
    if (selected && !cachedNode(useHealth.getState().caches[healthKey(context)], selected))
      void checkNode(selected);
    return () => nodeController.current?.abort();
  }, [selected]);
  const exit = cache.exit;
  const node = cachedNode(cache, selected);
  const signals = exit?.signals;
  const tags = exit
    ? [
        signals?.is_datacenter || exit.companyType === 'hosting' ? '机房' : '',
        signals?.is_proxy === false && signals?.is_vpn === false ? '无代理标记' : '',
        signals?.is_abuser === false ? '低滥用' : signals?.is_abuser ? '滥用标记' : '',
        signals?.is_tor ? 'Tor' : '',
        signals?.is_vpn ? 'VPN 标记' : '',
        signals?.is_proxy ? '代理标记' : '',
      ].filter(Boolean)
    : [];
  return (
    <BottomSheet title="出口与连通体检" onClose={close}>
      <div className="min-h-0 space-y-6 overflow-y-auto overscroll-y-contain px-5 pb-6">
        <section className="rounded-2xl border border-line bg-canvas p-4">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <ShieldCheck size={16} className="text-accent" />
            当前代理出口 IP 体检
          </h3>
          <p className="mb-3 mt-2 text-[11px] leading-relaxed text-muted">
            反映{native() ? '当前应用默认分流出口' : '当前浏览器默认分流出口'}
            ；与下方指定节点的出口可能不同。
            {mode === 'mock' ? '当前为模拟数据。' : ''}
          </p>
          <button
            className="secondary-button mb-2"
            onClick={() => {
              setRevealed(false);
              void useHealth
                .getState()
                .clearExits()
                .then(
                  () => notify('出口 IP 缓存已清除'),
                  () => notify('缓存清除失败，请重试'),
                );
            }}
          >
            清除出口 IP 缓存
          </button>
          {exit && (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 break-all font-mono text-lg">
                  {revealed ? exit.ip : maskIP(exit.ip)}
                </p>
                <button
                  className="icon-button shrink-0 text-muted"
                  aria-label={revealed ? '隐藏 IP' : '显示 IP'}
                  onClick={() => setRevealed(!revealed)}
                >
                  {revealed ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                {countryFlag(exit.countryCode)}{' '}
                {[exit.country, exit.region, exit.city].filter(Boolean).join(' · ') || '地区未知'}
              </p>
              <p className="mt-2 break-words text-xs leading-relaxed text-muted">
                {exit.asn ? `AS${exit.asn.replace(/^AS/i, '')}` : 'ASN 未提供'} ·{' '}
                {exit.org || exit.isp || 'ISP 未提供'}
              </p>
              {exit.isp && exit.isp !== exit.org && (
                <p className="mt-1 break-words text-xs text-muted">ISP：{exit.isp}</p>
              )}
              <div className="mt-4 flex items-center gap-3">
                <span className="font-mono text-3xl text-accent">
                  {exit.purity ? exit.purity.score : '—'}
                  <span className="text-xs text-muted"> /100</span>
                </span>
                <div>
                  <p className="text-sm">{exit.purity?.label || '纯净度不可评估'}</p>
                  <p className="mt-1 text-[10px] text-muted">
                    {exit.note} · {exit.source}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-lg bg-elevated px-2 py-1 text-[10px] text-muted"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              {exit.companyType && (
                <p className="mt-2 text-[10px] text-muted">网络类型：{exit.companyType}</p>
              )}
              {exit.abuserScore && (
                <p className="mt-2 break-words text-[10px] text-muted">
                  源滥用指标：{exit.abuserScore}
                </p>
              )}
              {exit.purity && (
                <details className="mt-2">
                  <summary className="min-h-11 cursor-pointer py-3 text-xs text-muted">
                    查看透明评分规则
                  </summary>
                  <p className="text-[11px] leading-relaxed text-muted">
                    基础 100；Tor −45、滥用 −35、代理 −20、VPN −20、机房或 hosting
                    −18（只扣一次）。等级按分数分段，不验证住宅身份或保证业务解锁。
                  </p>
                  <p className="mt-2 text-[11px] text-amber">
                    {exit.purity.deductions
                      .map((item) => `${item.label} −${item.points}`)
                      .join('；') || '本次无扣分项'}
                  </p>
                </details>
              )}
              <CheckedAt time={exit.checkedAt} />
            </>
          )}
          {exitError && (
            <p role="alert" className="mt-3 text-xs leading-relaxed text-amber">
              {exitError}。外部源可能限流或不允许浏览器跨域。
            </p>
          )}
          <button
            className="secondary-button mt-3 w-full gap-2"
            disabled={exitLoading}
            onClick={() => void checkExit()}
          >
            {exitLoading ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            {exitLoading ? '检测出口中…' : '重新检测出口'}
          </button>
        </section>
        <section>
          <h3 className="mb-2 text-sm font-medium">核心入口多目标连通体检</h3>
          <p className="mb-3 text-[11px] leading-relaxed text-muted">
            通过 Mihomo 指定落地节点测试；只表示所列 URL 的可达性，不代表账号或 AI 服务已解锁。
          </p>
          <div className="mb-3 flex gap-2 overflow-x-auto">
            {choices.map((choice, index) => (
              <button
                key={`${choice.label}-${index}`}
                aria-pressed={selected === choice.node}
                className={`min-h-12 shrink-0 rounded-full border px-3 text-xs ${selected === choice.node ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line text-muted'}`}
                onClick={() => setSelected(choice.node)}
              >
                {choice.label} 最终落地
              </button>
            ))}
          </div>
          <p className="mb-3 break-words text-xs text-muted">
            {selected || '尚未解析出入口落地节点，请先连接控制接口'}
          </p>
          <div className="space-y-2">
            {probeTargets.map((target) => {
              const result = nodeLoading
                ? progress[target.id]
                : node?.results.find((item) => item.id === target.id);
              return (
                <div
                  key={target.id}
                  className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-canvas px-3 text-xs"
                >
                  <span>{target.label}</span>
                  <span
                    style={{
                      color: result?.status === 'ok' ? '#10B981' : result ? '#EF4444' : '#98A6BB',
                    }}
                  >
                    {result
                      ? result.status === 'ok'
                        ? `${result.delay} ms`
                        : '超时/不可达'
                      : nodeLoading
                        ? '检测中…'
                        : '未检测'}
                  </span>
                </div>
              );
            })}
          </div>
          {node && !nodeLoading && <CheckedAt time={node.checkedAt} />}
          {nodeError && (
            <p role="alert" className="mt-2 text-xs text-amber">
              {nodeError}
            </p>
          )}
          <button
            className="primary-button mt-3 w-full gap-2"
            disabled={!selected || nodeLoading || busy || status !== 'connected'}
            onClick={() => void checkNode(selected)}
          >
            {nodeLoading && <LoaderCircle size={14} className="animate-spin" />}
            {nodeLoading ? '并发检测中…' : '检测四项目标'}
          </button>
        </section>
      </div>
    </BottomSheet>
  );
}
