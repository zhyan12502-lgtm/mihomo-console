import { ArrowDown, ArrowUp, Radio } from 'lucide-react';
import { useConsole } from '../store/console';
import { formatBytes } from '../utils/format';
export function TopStatusBar() {
  const { mode, status, version, traffic, streamStatus } = useConsole();
  const connected = status === 'connected';
  const statusText = {
    idle: '尚未连接',
    connecting: '连接中',
    connected: 'API 已连接',
    error: 'API 未连接',
  }[status];
  const streamText = {
    live: mode === 'mock' ? '演示流量' : '实时流量',
    estimated: '流量 · 估算',
    connecting: '流量连接中',
    reconnecting: '流量重连中',
    paused: '流量已暂停',
    error: '流量不可用',
  }[streamStatus];
  return (
    <header className="mb-7 pt-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-muted">
          <Radio size={16} className={connected ? 'text-mint' : 'text-amber'} />
          <span>{statusText}</span>
        </div>
        <span
          className={`rounded-md px-2 py-1 text-[10px] font-semibold tracking-widest ${mode === 'mock' ? 'bg-amber/10 text-amber' : 'bg-mint/10 text-mint'}`}
        >
          {mode === 'mock' ? 'DEMO · 演示' : 'LOCAL · 真实'}
        </span>
      </div>
      <div className="mb-5 mt-6 flex items-end justify-between gap-2">
        <div>
          <p className="mb-1 text-[10px] font-medium tracking-[0.24em] text-muted">
            YOUR NETWORK, AT A GLANCE
          </p>
          <h1 className="text-[28px] font-semibold tracking-tight">
            掌上控制台<span className="ml-1 text-accent">.</span>
          </h1>
        </div>
        <span className="mb-1 text-[11px] text-muted">v1.0</span>
      </div>
      <div className="rounded-[22px] border border-line bg-card px-4 py-4">
        <div className="mb-4 flex items-center justify-between gap-2 text-xs">
          <span className="truncate text-muted" title={version}>
            Mihomo {version || '等待连接'}
          </span>
          <span className="shrink-0 text-[11px] text-muted">{streamText}</span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-line">
          {[
            { label: '下载', icon: ArrowDown, value: traffic?.down, color: 'text-mint' },
            { label: '上传', icon: ArrowUp, value: traffic?.up, color: 'text-accent' },
          ].map(({ label, icon: Icon, value, color }, i) => (
            <div key={label} className={i ? 'pl-5' : 'pr-3'}>
              <div className={`mb-1 flex items-center gap-1 text-[11px] ${color}`}>
                <Icon size={13} />
                {label}
              </div>
              <div className="font-mono text-lg font-medium tabular-nums tracking-tight">
                {value === undefined ? '—' : formatBytes(value)}
                <span className="ml-1 text-xs font-normal text-muted">/s</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </header>
  );
}
