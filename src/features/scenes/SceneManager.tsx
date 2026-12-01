import { cloneData } from '../../utils/cloneData';
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { BottomSheet } from '../../components/BottomSheet';
import { isSelector } from '../../config/topology';
import type { Scene } from '../../config/topology';
import { useConsole } from '../../store/console';
import { snapshotScene, useScenes } from '../../store/scenes';
export function SceneManager({ onClose }: { onClose: () => void }) {
  const { mode, proxies, busy, status, refresh, notify } = useConsole();
  const { lists, save, remove, restore } = useScenes();
  const [draft, setDraft] = useState<Scene | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const groups = Object.values(proxies).filter(isSelector);
  async function safely(action: () => Promise<void>) {
    try {
      await action();
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败，请检查浏览器本地存储');
    }
  }
  async function snapshot() {
    if (!name.trim()) {
      setError('请输入场景名称');
      return;
    }
    await refresh();
    const latest = useConsole.getState();
    if (latest.mode !== mode || latest.status !== 'connected') {
      setError('未取得当前真实选择，请检查连接后重试');
      return;
    }
    safely(async () => {
      const scene = snapshotScene(name, latest.proxies, mode);
      if (!scene.bindings.length) throw new Error('当前没有可保存的业务入口选择');
      await save(mode, scene);
      setName('');
      notify(`已保存场景「${scene.label}」`);
    });
  }
  return (
    <BottomSheet title="保存当前 / 管理场景" onClose={onClose} busy={busy}>
      <div className="min-h-0 space-y-5 overflow-y-auto px-5 pb-6">
        {error && (
          <p role="alert" className="text-sm text-amber">
            {error}
          </p>
        )}
        <section className="rounded-2xl border border-line bg-canvas p-3">
          <h3 className="mb-2 text-sm">一键快照</h3>
          <p className="mb-3 text-xs leading-relaxed text-muted">
            保存各业务入口当前的直接选择，保留嵌套策略组关系。
          </p>
          <input
            aria-label="新场景名称"
            className="input"
            placeholder="例如：今天的工作网络"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button
            disabled={busy || status !== 'connected'}
            className="primary-button mt-3 w-full"
            onClick={() => void snapshot()}
          >
            保存当前选择
          </button>
        </section>
        {!draft ? (
          <section className="space-y-2">
            <h3 className="text-sm">已有场景 · {mode === 'real' ? '真实' : '演示'}空间</h3>
            {lists[mode].map((scene) => (
              <div
                key={scene.id}
                className="flex items-center gap-2 rounded-xl border border-line px-3"
              >
                <button
                  className="min-h-14 min-w-0 flex-1 break-words py-2 text-left text-sm"
                  onClick={() => {
                    setDraft(cloneData(scene));
                    setError('');
                  }}
                >
                  {scene.label}
                  <span className="ml-2 text-xs text-muted">{scene.bindings.length} 项 · 编辑</span>
                </button>
                <button
                  className="icon-button text-muted"
                  aria-label={`删除场景 ${scene.label}`}
                  onClick={() => safely(() => remove(mode, scene.id))}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <button
              className="secondary-button w-full"
              onClick={() => {
                setDraft({ id: `custom-${crypto.randomUUID()}`, label: '', bindings: [] });
                setError('');
              }}
            >
              <Plus size={15} className="mr-2" />
              新建自定义场景
            </button>
          </section>
        ) : (
          <section className="space-y-3">
            <input
              aria-label="编辑场景名称"
              className="input"
              value={draft.label}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
            />
            {draft.bindings.map((binding, index) => {
              const group = proxies[binding.groupName];
              const members = group?.all || [];
              const update = (value: typeof binding) =>
                setDraft({
                  ...draft,
                  bindings: draft.bindings.map((item, i) => (i === index ? value : item)),
                });
              return (
                <div key={index} className="space-y-2 rounded-xl border border-line p-3">
                  <label className="field-label">
                    策略组
                    <select
                      className="input mt-2"
                      aria-label={`策略组 ${index + 1}`}
                      value={binding.groupName}
                      onChange={(event) =>
                        update({
                          groupName: event.target.value,
                          memberName:
                            proxies[event.target.value]?.now ||
                            proxies[event.target.value]?.all?.[0] ||
                            '',
                        })
                      }
                    >
                      {!proxies[binding.groupName] && (
                        <option value={binding.groupName}>
                          {binding.groupName || '请选择策略组'}（待绑定）
                        </option>
                      )}
                      {groups.map((item) => (
                        <option key={item.name}>{item.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    目标成员
                    <select
                      className="input mt-2"
                      aria-label={`目标成员 ${index + 1}`}
                      value={binding.memberName}
                      onChange={(event) => update({ ...binding, memberName: event.target.value })}
                    >
                      {!members.includes(binding.memberName) && (
                        <option value={binding.memberName}>
                          {binding.memberName || '请选择成员'}（待绑定）
                        </option>
                      )}
                      {members.map((member) => (
                        <option key={member}>{member}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="min-h-12 text-xs text-danger"
                    onClick={() =>
                      setDraft({ ...draft, bindings: draft.bindings.filter((_, i) => i !== index) })
                    }
                  >
                    删除此映射
                  </button>
                </div>
              );
            })}
            <button
              className="secondary-button w-full"
              onClick={() => {
                const group = groups.find(
                  (item) => !draft.bindings.some((binding) => binding.groupName === item.name),
                );
                if (group)
                  setDraft({
                    ...draft,
                    bindings: [
                      ...draft.bindings,
                      { groupName: group.name, memberName: group.now || group.all?.[0] || '' },
                    ],
                  });
                else setError('没有更多可添加的策略组');
              }}
            >
              增加策略组映射
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button className="secondary-button" onClick={() => setDraft(null)}>
                取消编辑
              </button>
              <button
                className="primary-button"
                onClick={() =>
                  safely(async () => {
                    await save(mode, draft);
                    setDraft(null);
                    notify('场景已保存');
                  })
                }
              >
                保存修改
              </button>
            </div>
          </section>
        )}
        <button
          className="secondary-button w-full"
          onClick={() =>
            safely(async () => {
              await restore(mode);
              setDraft(null);
              notify('已恢复默认预设');
            })
          }
        >
          恢复默认预设
        </button>
      </div>
    </BottomSheet>
  );
}
