import { cloneData } from '../utils/cloneData';
import { readItem, writeItem } from '../utils/storage';
import { create } from 'zustand';
import type { Mode, Proxies } from '../domain/types';
import type { Scene } from '../config/topology';
import {
  scenes as defaults,
  splitGroups,
  topology,
  demoTopology,
  isSelector,
} from '../config/topology';
const key = (mode: Mode) => `mihomo.scenes.${mode}.v1`;
const cloneDefaults = (mode: Mode): Scene[] =>
  mode === 'real'
    ? cloneData(defaults)
    : [
        {
          id: 'demo-daily',
          label: '演示日常',
          bindings: [{ groupName: '🌐 默认出口', memberName: '🌏 地区选择' }],
        },
      ];
export function loadScenes(mode: Mode): Scene[] {
  try {
    const raw: unknown = JSON.parse(readItem(key(mode)) || 'null');
    if (!Array.isArray(raw)) return cloneDefaults(mode);
    return raw.filter(
      (scene): scene is Scene =>
        !!scene &&
        typeof scene === 'object' &&
        typeof scene.id === 'string' &&
        typeof scene.label === 'string' &&
        Array.isArray(scene.bindings) &&
        scene.bindings.every(
          (item: unknown) =>
            !!item &&
            typeof item === 'object' &&
            'groupName' in item &&
            typeof item.groupName === 'string' &&
            'memberName' in item &&
            typeof item.memberName === 'string',
        ),
    );
  } catch {
    return cloneDefaults(mode);
  }
}
export function snapshotScene(label: string, proxies: Proxies, mode: Mode): Scene {
  const { core, secondary } = splitGroups(proxies, mode === 'mock' ? demoTopology : topology);
  // 保存入口的直接 now，保持 group.all 的合法直接成员关系，不把叶子冒充直接成员。
  const bindings = [...core, ...secondary]
    .filter((group) => isSelector(group) && group.now && group.all?.includes(group.now))
    .map((group) => ({ groupName: group.name, memberName: group.now! }));
  return { id: `custom-${crypto.randomUUID()}`, label: label.trim(), bindings };
}
type SceneState = {
  lists: Record<Mode, Scene[]>;
  save: (mode: Mode, scene: Scene) => Promise<void>;
  remove: (mode: Mode, id: string) => Promise<void>;
  restore: (mode: Mode) => Promise<void>;
};
export const useScenes = create<SceneState>((set, get) => {
  function commit(mode: Mode, list: Scene[]) {
    const done = writeItem(key(mode), JSON.stringify(list));
    set({ lists: { ...get().lists, [mode]: list } });
    return done;
  }
  return {
    lists: { real: loadScenes('real'), mock: loadScenes('mock') },
    save: (mode, scene) => {
      if (!scene.label.trim()) throw new Error('请输入场景名称');
      if (
        new Set(scene.bindings.map((binding) => binding.groupName)).size !== scene.bindings.length
      )
        throw new Error('同一策略组不能重复');
      const list = get().lists[mode];
      return commit(
        mode,
        list.some((item) => item.id === scene.id)
          ? list.map((item) => (item.id === scene.id ? cloneData(scene) : item))
          : [...list, cloneData(scene)],
      );
    },
    remove: (mode, id) =>
      commit(
        mode,
        get().lists[mode].filter((scene) => scene.id !== id),
      ),
    restore: (mode) => commit(mode, cloneDefaults(mode)),
  };
});
