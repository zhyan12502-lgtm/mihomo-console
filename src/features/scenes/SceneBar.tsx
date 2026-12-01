import { Plus, Zap, Activity } from 'lucide-react';
import { useState } from 'react';
import { useConsole } from '../../store/console';
import { useScenes } from '../../store/scenes';
import { SceneManager } from './SceneManager';
import { useHealth } from '../../store/health';
export function SceneBar() {
  const { mode, proxies, busy, blocked, loading, status, runScene } = useConsole();
  const scenes = useScenes((state) => state.lists[mode]);
  const [managing, setManaging] = useState(false);
  return (
    <>
      <div className="scene-bar" aria-label="一键场景">
        <button
          className="mr-2 flex min-h-12 shrink-0 items-center gap-1 rounded-xl border border-accent/25 bg-accent/10 px-3 text-xs text-accent"
          aria-label="体检"
          disabled={busy}
          onClick={() => useHealth.getState().show()}
        >
          <Activity size={16} />
          体检
        </button>
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1">
          {scenes.map((scene) => {
            const active =
              scene.bindings.length > 0 &&
              scene.bindings.every(
                ({ groupName, memberName }) => proxies[groupName]?.now === memberName,
              );
            return (
              <button
                key={scene.id}
                disabled={busy || blocked || loading || status !== 'connected'}
                onClick={() => void runScene(scene)}
                className={`flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border px-4 text-xs ${active ? 'border-accent/50 bg-accent/15 text-accent' : 'border-line bg-card text-ink'}`}
              >
                <Zap size={13} />
                {scene.label}
              </button>
            );
          })}
          {!scenes.length && (
            <span className="flex min-h-12 items-center px-2 text-xs text-muted">
              保存你的第一个场景
            </span>
          )}
        </div>
        <button
          disabled={busy}
          aria-label="保存当前 / 管理场景"
          className="ml-2 flex min-h-12 shrink-0 items-center gap-1 rounded-xl border border-line bg-elevated px-3 text-xs text-accent"
          onClick={() => setManaging(true)}
        >
          <Plus size={16} />
          <span>
            保存
            <br />
            管理
          </span>
        </button>
      </div>
      {managing && <SceneManager onClose={() => setManaging(false)} />}
    </>
  );
}
