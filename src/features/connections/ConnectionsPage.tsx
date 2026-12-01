import { ArrowDown, ArrowUp, Pause, Play, RefreshCw, Search, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { ErrorBanner, Loading } from '../../components/Feedback';
import { useConsole } from '../../store/console';
import { formatBytes } from '../../utils/format';
import { connectionTarget, activeGroupFilters, filterConnections } from '../../utils/connections';
import { openConnectionsStream } from '../../api/streams/connections';
import type { ConnectionStreamStatus } from '../../api/streams/connections';
export function ConnectionsPage() {
  const {
    snapshot,
    status,
    mode,
    context,
    proxies,
    connectionsLoading,
    connectionError,
    refreshConnections,
    closeConnection,
    closeMany,
    busy,
    blocked,
    loading,
    acceptSnapshot,
    reconnectVersion,
  } = useConsole();
  const [limit, setLimit] = useState(100);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  const [stream, setStream] = useState<ConnectionStreamStatus>('connecting');
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  useEffect(() => {
    if (status !== 'connected' || paused || !visible || busy) {
      setStream('paused');
      return;
    }
    return openConnectionsStream(
      {
        onSnapshot: (next) => acceptSnapshot(next, context),
        onStatus: setStream,
        onError: (error) => {
          if (context !== useConsole.getState().context) return;
          useConsole.setState({ connectionError: error.message });
          if (error.status === 401) useConsole.getState().reportStreamError(error);
        },
      },
      context,
    );
  }, [context, status, paused, visible, busy, acceptSnapshot, reconnectVersion]);
  useEffect(() => {
    setLimit(100);
    setGroup('');
    setSearch('');
    setPaused(false);
    setConfirmAll(false);
  }, [context]);
  useEffect(() => setLimit(100), [search, group]);
  const all = snapshot?.connections || [];
  const filtered = filterConnections(all, group, search);
  const groupFilters = [
    ...new Set([
      ...activeGroupFilters(all, proxies, mode === 'mock'),
      ...(group && group !== 'DIRECT' ? [group] : []),
      'DIRECT',
    ]),
  ];
  const disabled = busy || blocked || loading || status !== 'connected' || !!connectionError;
  return (
    <section aria-label="活跃连接">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">
            活跃连接 <span className="font-mono text-accent">{snapshot ? all.length : '—'}</span>
          </h2>
          <p className="mt-1 text-xs text-muted">
            {paused
              ? '已暂停 · 保留快照'
              : {
                  connecting: '连接实时流…',
                  ws: 'WebSocket 实时',
                  polling: mode === 'mock' ? '演示实时快照' : '已降级 · 每 2 秒轮询',
                  paused: '刷新已暂停',
                  error: '实时流不可用',
                }[stream]}
          </p>
        </div>
        <div className="flex">
          <button
            className="icon-button text-accent"
            aria-label={paused ? '恢复实时刷新' : '暂停实时刷新'}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play size={19} /> : <Pause size={19} />}
          </button>
          <button
            className="icon-button text-muted"
            aria-label="刷新连接"
            disabled={busy || connectionsLoading || status !== 'connected'}
            onClick={() => void refreshConnections()}
          >
            <RefreshCw size={18} className={connectionsLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 rounded-2xl border border-line bg-card p-4">
        {[
          { label: '累计下载', value: snapshot?.downloadTotal, icon: ArrowDown },
          { label: '累计上传', value: snapshot?.uploadTotal, icon: ArrowUp },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label}>
            <p className="mb-1 flex items-center gap-1 text-xs text-muted">
              <Icon size={12} />
              {label}
            </p>
            <p className="font-mono text-base">{value === undefined ? '—' : formatBytes(value)}</p>
          </div>
        ))}
      </div>
      {connectionError && (
        <ErrorBanner
          message={`连接快照可能已过期。${connectionError}`}
          onRetry={() => void refreshConnections()}
        />
      )}
      <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {['', ...groupFilters].map((name) => (
          <button
            key={name}
            aria-pressed={group === name}
            onClick={() => setGroup(name)}
            className={`min-h-12 shrink-0 rounded-full border px-4 text-xs ${group === name ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line bg-card text-muted'}`}
          >
            {name || '全部'}
          </button>
        ))}
      </div>
      <label className="mb-4 flex min-h-12 items-center gap-2 rounded-xl border border-line bg-card px-3">
        <Search size={16} className="text-muted" />
        <input
          className="min-w-0 flex-1 bg-transparent outline-none"
          aria-label="搜索域名或 IP"
          placeholder="搜索域名 / IP"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <div className="mb-4 flex items-center justify-between gap-2">
        <p className="text-xs text-muted">
          筛选 {filtered.length} / {all.length} 条
        </p>
        <button
          disabled={disabled || !filtered.length || (!group && !search.trim())}
          onClick={() => void closeMany(filtered.map((item) => item.id))}
          className="min-h-12 rounded-xl border border-line px-3 text-xs text-amber"
        >
          断开当前筛选连接
        </button>
      </div>
      {!snapshot && !connectionError && <Loading label="等待连接快照…" />}
      {snapshot && !filtered.length && (
        <p className="rounded-2xl border border-line bg-card p-8 text-center text-sm text-muted">
          {all.length ? '没有匹配的连接' : '当前没有活跃连接'}
        </p>
      )}
      <div className="space-y-3">
        {filtered.slice(0, limit).map((connection) => (
          <article key={connection.id} className="rounded-[22px] border border-line bg-card p-4">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium leading-relaxed">
                  {connectionTarget(connection)}
                </p>
                <p className="mt-1 text-[10px] uppercase text-muted">
                  {connection.metadata.network || '—'}
                  {connection.metadata.process ? ` · ${connection.metadata.process}` : ''}
                </p>
              </div>
              <button
                className="icon-button -mr-2 -mt-2 shrink-0 text-muted"
                disabled={disabled || connectionsLoading}
                aria-label={`断开 ${connection.metadata.host || connection.metadata.destinationIP || connection.id}`}
                onClick={() => void closeConnection(connection.id)}
              >
                <Unplug size={17} />
              </button>
            </div>
            <p className="mt-3 break-words text-xs text-muted">
              规则：{connection.rule || '—'}
              {connection.rulePayload ? ` · ${connection.rulePayload}` : ''}
            </p>
            <p className="my-3 break-words rounded-lg bg-canvas px-3 py-2 text-[11px] leading-relaxed text-muted">
              {connection.chains?.length ? connection.chains.join(' ← ') : '链路信息不可用'}
            </p>
            <div className="flex gap-4 font-mono text-[10px] text-muted">
              <span className="flex items-center gap-1">
                <ArrowDown size={11} />
                {formatBytes(connection.download)}
              </span>
              <span className="flex items-center gap-1">
                <ArrowUp size={11} />
                {formatBytes(connection.upload)}
              </span>
            </div>
          </article>
        ))}
      </div>
      {filtered.length > limit && (
        <button
          className="secondary-button mt-4 w-full"
          onClick={() => setLimit((value) => value + 100)}
        >
          加载更多（剩余 {filtered.length - limit} 条）
        </button>
      )}
      <button
        disabled={disabled || !all.length}
        onClick={() => setConfirmAll(true)}
        className="secondary-button mt-6 w-full text-danger"
      >
        全部断开
      </button>
      {confirmAll && (
        <BottomSheet title="确认断开全部连接？" onClose={() => setConfirmAll(false)} busy={busy}>
          <div className="px-5 pb-6">
            <p className="mb-4 text-sm leading-relaxed text-muted">
              这会断开内核中的所有活跃连接，包含当前筛选以外及确认时新建立的连接。业务应用可能需要重连。
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => setConfirmAll(false)}
              >
                取消
              </button>
              <button
                disabled={disabled}
                className="primary-button bg-danger"
                onClick={() => {
                  setConfirmAll(false);
                  void closeMany([], true);
                }}
              >
                确认全部断开
              </button>
            </div>
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
