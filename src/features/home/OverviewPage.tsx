import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Layers3,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { DelayBadge } from '../../components/DelayBadge';
import { PullToRefresh } from '../../components/PullToRefresh';
import { demoTopology, isSelector, splitGroups, topology } from '../../config/topology';
import type { Proxy } from '../../domain/types';
import { useConsole } from '../../store/console';
import { resolveFinalNode } from '../../utils/proxyChain';
import { timeLabel } from '../../utils/format';
import { SceneBar } from '../scenes/SceneBar';
import { cachedNode, EMPTY_HEALTH_CACHE, healthKey, useHealth } from '../../store/health';
import { isProbeExpired } from '../../api/probe';

function GroupCard({ group, compact = false }: { group: Proxy; compact?: boolean }) {
  const { proxies, selectGroup, status, busy, blocked, loading, context } = useConsole();
  const cache = useHealth((state) => state.caches[healthKey(context)] || EMPTY_HEALTH_CACHE);
  const resolved = resolveFinalNode(group.name, proxies);
  const probe = cachedNode(cache, resolved.name);
  const selectable = isSelector(group);
  const disabled = !selectable || status !== 'connected' || busy || blocked || loading;
  return (
    <button
      data-pull-card
      onClick={() => selectGroup(group.name)}
      disabled={disabled}
      aria-label={`${group.name}，${selectable ? '选择节点' : '自动策略，仅展示'}`}
      className={`group w-full rounded-[22px] border border-line bg-card p-4 text-left transition-colors ${disabled ? '' : 'active:bg-elevated'} ${compact ? 'rounded-2xl' : ''}`}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <span className="min-w-0 break-words text-[15px] font-medium">{group.name}</span>
        {selectable ? (
          <ArrowUpRight size={18} className="mt-0.5 shrink-0 text-muted" />
        ) : (
          <span className="shrink-0 rounded bg-white/5 px-2 py-1 text-[10px] text-muted">自动</span>
        )}
      </div>
      <div className="mb-2 flex items-start gap-2 text-xs">
        <span className="shrink-0 text-muted">当前选择</span>
        <span className="min-w-0 break-words text-ink/85">{group.now || '多出口 / 未提供'}</span>
      </div>
      <div className="flex items-center gap-2">
        <ArrowDownRight size={14} className="shrink-0 text-accent/70" />
        <span className="min-w-0 flex-1 break-words text-xs text-muted">
          {resolved.name || resolved.issue}
        </span>
        <DelayBadge delay={resolved.delay} time={resolved.time} />
      </div>
      {probe && (
        <p className="mt-3 text-[10px] text-muted">
          连通缓存 {probe.results.filter((item) => item.status === 'ok').length}/4 ·{' '}
          {isProbeExpired(probe.checkedAt)
            ? '已过期'
            : new Date(probe.checkedAt).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
              })}
        </p>
      )}
    </button>
  );
}
export function OverviewPage() {
  const { proxies, mode, loading, status, refresh, busy, updatedAt } = useConsole();
  const { core, secondary, background } = splitGroups(
    proxies,
    mode === 'mock' ? demoTopology : topology,
  );
  return (
    <PullToRefresh
      onRefresh={() => refresh({ silent: true })}
      disabled={busy || loading}
      refreshing={loading && !!updatedAt}
    >
      <section aria-label="网络概览" className="pb-20">
        {mode === 'mock' && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-accent/15 bg-accent/5 px-4 py-3">
            <ShieldCheck size={18} className="mt-0.5 shrink-0 text-accent" />
            <div>
              <p className="text-xs text-accent">演示空间，放心试用</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                以下分组、连接与流量均为模拟数据。
                <Link className="ml-1 text-accent underline underline-offset-2" to="/settings">
                  连接本机 Mihomo
                </Link>
              </p>
            </div>
          </div>
        )}
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">常用策略</h2>
            <p className="mt-1 text-[11px] text-muted">
              {updatedAt
                ? `${timeLabel(updatedAt)} 更新 · ${status === 'connected' ? '点击手动组切换出口' : '数据已过期，刷新后可操作'}`
                : mode === 'mock'
                  ? '从演示策略组发现入口'
                  : '正在读取真实业务入口'}
            </p>
          </div>
          <button
            className="icon-button text-muted"
            disabled={loading || busy}
            aria-label="刷新策略组"
            onClick={() => void refresh()}
          >
            <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
        {loading && !Object.keys(proxies).length ? (
          <div role="status" aria-label="正在加载策略组" className="space-y-3">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="h-[142px] animate-pulse rounded-[22px] border border-line bg-card p-4"
              >
                <div className="mb-6 h-4 w-2/5 rounded bg-elevated" />
                <div className="mb-3 h-3 w-3/4 rounded bg-elevated" />
                <div className="h-3 w-1/2 rounded bg-elevated" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {core.map((group) => (
              <GroupCard key={group.name} group={group} />
            ))}
          </div>
        )}
        {!loading && !core.length && !secondary.length && !background.length && (
          <div className="rounded-3xl border border-dashed border-line px-5 py-8 text-center">
            <Layers3 size={28} className="mx-auto mb-3 text-muted" />
            <p className="text-sm">尚无可展示的策略组</p>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              请连接正确的控制接口，或确认 Mihomo 已加载策略组。
            </p>
            <Link
              to="/settings"
              className="mt-4 inline-flex min-h-12 items-center gap-1 text-sm text-accent"
            >
              检查设置
              <ChevronRight size={16} />
            </Link>
          </div>
        )}
        {!!secondary.length && (
          <details className="group mt-6">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-xs text-muted">
              <span>
                次级入口{' '}
                <span className="ml-2 font-mono text-[10px]">
                  {secondary.length.toString().padStart(2, '0')}
                </span>
              </span>
              <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-2 space-y-3">
              {secondary.map((group) => (
                <GroupCard key={group.name} group={group} compact />
              ))}
            </div>
          </details>
        )}
        {!!background.length && (
          <details className="group mt-4">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-xs text-muted">
              <span>
                后台与底池组{' '}
                <span className="ml-2 font-mono text-[10px]">
                  {background.length.toString().padStart(2, '0')}
                </span>
              </span>
              <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-2 space-y-3">
              {background.map((group) => (
                <GroupCard key={group.name} group={group} compact />
              ))}
            </div>
          </details>
        )}
        <p className="mb-2 mt-7 text-center text-[10px] leading-relaxed text-muted/70">
          控制 API 连通不代表设备流量已被接管
          <br />
          手动切换只处理经过该策略组的活跃连接
        </p>
        <SceneBar />
      </section>
    </PullToRefresh>
  );
}
