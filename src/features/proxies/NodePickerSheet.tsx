import {
  Check,
  ChevronDown,
  Search,
  Gauge,
  ArrowDownWideNarrow,
  Unplug,
  LoaderCircle,
} from 'lucide-react';
import { useState } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { categoryOf, groupNodeMembers, isGroup } from '../../config/topology';
import { DelayBadge } from '../../components/DelayBadge';
import { useConsole } from '../../store/console';
import { resolveFinalNode } from '../../utils/proxyChain';
import { nodeDelay, sortByDelay } from '../../utils/delay';
import { useHealth } from '../../store/health';
export function NodePickerSheet() {
  const {
    selectedGroup,
    proxies,
    busy,
    blocked,
    loading,
    selectGroup,
    selectNode,
    result,
    settings,
    status,
    measure,
    measuring,
    clearGroup,
  } = useConsole();
  const group = selectedGroup ? proxies[selectedGroup] : undefined;
  const finalNode = selectedGroup ? resolveFinalNode(selectedGroup, proxies).name : null;
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set([categoryOf(group?.now || '')]));
  const disabled = busy || blocked || loading || status !== 'connected';
  const filtered = (group?.all || []).filter((name) =>
    name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  const members = sort ? sortByDelay(filtered, proxies) : filtered;
  return (
    <BottomSheet title={selectedGroup || '选择节点'} busy={busy} onClose={() => selectGroup(null)}>
      <div className="picker-body flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 px-5 pb-3">
          <p className="mb-3 text-xs leading-relaxed text-muted">
            {settings.autoClearConnections
              ? '点选即切换，仅清理经过此组的连接'
              : '自动清理已关闭，已有连接将保留'}
          </p>
          <button
            className="secondary-button mb-3 w-full"
            disabled={!finalNode || disabled}
            onClick={() => {
              if (finalNode) {
                selectGroup(null);
                useHealth.getState().show(finalNode);
              }
            }}
          >
            体检当前落地
          </button>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <button
              disabled={disabled}
              onClick={() => selectedGroup && void measure(selectedGroup, true)}
              className="picker-tool"
            >
              <Gauge size={14} />
              {measuring === selectedGroup ? '测速中…' : '全组测速'}
            </button>
            <button disabled={busy} onClick={() => setSort(!sort)} className="picker-tool">
              <ArrowDownWideNarrow size={14} />
              {sort ? '延迟升序' : '默认顺序'}
            </button>
            <button
              disabled={disabled}
              onClick={() => selectedGroup && void clearGroup(selectedGroup)}
              className="picker-tool"
            >
              <Unplug size={14} />
              清理本组
            </button>
          </div>
          <label className="flex min-h-12 items-center gap-2 rounded-xl border border-line bg-canvas px-3">
            <Search size={16} className="shrink-0 text-muted" />
            <input
              data-picker-search
              aria-label="搜索节点"
              placeholder="搜索节点或策略组"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {busy && (
            <p role="status" className="mt-2 flex items-center gap-2 text-xs text-accent">
              <LoaderCircle size={13} className="animate-spin" />
              {measuring ? '正在测量延迟…' : '正在处理，请稍候…'}
            </p>
          )}
          {result && result.status !== 'success' && (
            <p role="alert" className="mt-2 text-xs leading-relaxed text-amber">
              {result.message}
              {blocked ? '；关闭后刷新核验。' : ''}
            </p>
          )}
        </div>
        <div className="picker-list min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-5">
          {!group && <p className="p-4 text-sm text-amber">该策略组已不存在，请关闭后刷新。</p>}
          {group && !members.length && (
            <p className="p-5 text-center text-sm text-muted">没有匹配的节点</p>
          )}
          {groupNodeMembers(members).map(({ label, members: items }) => {
            const open = !!search || expanded.has(label);
            const minimum = Math.min(
              ...items.map((name) => nodeDelay(name, proxies).delay ?? Infinity),
            );
            return (
              <section key={label} className="mb-2 rounded-2xl border border-line/60">
                <button
                  aria-expanded={open}
                  className="flex min-h-12 w-full items-center gap-2 px-3 text-left"
                  onClick={() =>
                    setExpanded((previous) => {
                      const next = new Set(previous);
                      if (next.has(label)) next.delete(label);
                      else next.add(label);
                      return next;
                    })
                  }
                >
                  <span className="flex-1 text-xs font-medium">
                    {label} <span className="ml-1 text-muted">{items.length}</span>
                  </span>
                  <span className="text-[10px] text-muted">
                    最低 {Number.isFinite(minimum) ? `${minimum} ms` : '—'}
                  </span>
                  <ChevronDown size={14} className={`text-muted ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <div className="space-y-1 px-1 pb-2">
                    {items.map((name) => {
                      const proxy = proxies[name];
                      const selected = group?.now === name;
                      const resolved = resolveFinalNode(name, proxies);
                      const delay = nodeDelay(name, proxies);
                      return (
                        <div
                          key={name}
                          className={`flex min-h-16 items-center gap-2 rounded-xl pr-2 ${selected ? 'bg-accent/10' : ''}`}
                        >
                          <button
                            disabled={disabled}
                            onClick={() => void selectNode(name)}
                            className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left"
                            aria-label={`${name}，${selected ? '当前选中' : '选择节点'}`}
                          >
                            <span
                              className={`flex size-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-accent bg-accent text-canvas' : 'border-muted/40'}`}
                            >
                              {selected && <Check size={13} strokeWidth={3} />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className={`block break-words text-sm leading-relaxed ${selected ? 'text-accent' : 'text-ink'}`}
                              >
                                {name}
                              </span>
                              {proxy && isGroup(proxy) && (
                                <span className="mt-1 block break-words text-[11px] text-muted">
                                  ↳ {resolved.name || resolved.issue}
                                </span>
                              )}
                            </span>
                          </button>
                          <DelayBadge
                            {...delay}
                            loading={measuring === name}
                            disabled={disabled}
                            name={name}
                            onClick={() => void measure(name)}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
