// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { cloneData } from './cloneData';
import { createBackHandler, registerSheet } from './androidBack';
import { hydrateStorage, nativeBase, readItem, writeItem } from './storage';
import { DEFAULT_SETTINGS, readSettings, saveSettings } from '../config/settings';
import { createContext } from '../api/transport';
import { useHealth, healthKey, readHealthCache } from '../store/health';
import { demoExitProbe } from '../api/probe';

const { prefs, vault } = vi.hoisted(() => ({
  prefs: new Map<string, string>(),
  vault: { value: '' },
}));
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    keys: async () => ({ keys: [...prefs.keys()] }),
    get: async ({ key }: { key: string }) => ({ value: prefs.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => {
      prefs.set(key, value);
    },
    remove: async ({ key }: { key: string }) => {
      prefs.delete(key);
    },
  },
}));
vi.mock('@capacitor/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@capacitor/core')>()),
  registerPlugin: (name: string) => {
    if (name !== 'ControllerVault') throw new Error('unexpected plugin');
    return {
      read: async () => ({ ...vault }),
      write: async ({ value }: { value: string }) => {
        vault.value = value;
      },
    };
  },
}));
beforeEach(() => {
  localStorage.clear();
  prefs.clear();
  vault.value = '';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it('旧 WebView 无 structuredClone 时场景嵌套数据仍为独立副本', () => {
  vi.stubGlobal('structuredClone', undefined);
  const original = [{ bindings: [{ node: 'a' }] }];
  const copy = cloneData(original);
  copy[0].bindings[0].node = 'b';
  expect(original[0].bindings[0].node).toBe('a');
});
it('返回只作用于栈顶抽屉，写锁拦截，其次回首页，双按才退到桌面', () => {
  vi.useFakeTimers();
  const actions = {
    home: vi.fn(() => false),
    goHome: vi.fn(),
    busy: vi.fn(() => false),
    notify: vi.fn(),
    minimize: vi.fn(),
  };
  const back = createBackHandler(actions);
  const close1 = vi.fn(),
    close2 = vi.fn();
  const pop1 = registerSheet({ busy: () => false, close: close1 }),
    pop2 = registerSheet({ busy: () => false, close: close2 });
  try {
    actions.busy.mockReturnValue(true);
    back();
    expect(actions.notify).toHaveBeenCalledWith(expect.stringContaining('稍候'));
    expect(close2).not.toHaveBeenCalled();
    actions.busy.mockReturnValue(false);
    back();
    expect(close2).toHaveBeenCalledTimes(1);
    expect(close1).not.toHaveBeenCalled();
    pop2();
    back();
    expect(close1).toHaveBeenCalledTimes(1);
    pop1();
    back();
    expect(actions.goHome).toHaveBeenCalledOnce();
    actions.home.mockReturnValue(true);
    back();
    vi.advanceTimersByTime(2001);
    back();
    expect(actions.minimize).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1999);
    back();
    expect(actions.minimize).toHaveBeenCalledOnce();
  } finally {
    pop1();
    pop2();
  }
});
it('仅本次会话为默认，Web 重启清空；显式记住与撤销决定落盘', async () => {
  await hydrateStorage();
  const settings = { ...DEFAULT_SETTINGS, secret: 'test-value' };
  await saveSettings(settings);
  expect(readSettings().secret).toBe('test-value');
  expect(localStorage.getItem('secret')).toBeNull();
  await hydrateStorage();
  expect(readSettings().secret).toBe('');
  await saveSettings({ ...settings, rememberSecret: true });
  await hydrateStorage();
  expect(readSettings().secret).toBe('test-value');
  await saveSettings(settings);
  expect(localStorage.getItem('secret')).toBeNull();
});
it('原生启动迁移相对地址；场景和已确认地址在 WebView 数据清空后恢复', async () => {
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  localStorage.setItem('apiBase', '/mihomo');
  localStorage.setItem('secret', 'legacy-test');
  localStorage.setItem('mihomo.scenes.real.v1', '[]');
  await hydrateStorage();
  expect(readSettings()).toMatchObject({ apiBase: nativeBase, secret: '' });
  expect(localStorage.getItem('secret')).toBeNull();
  expect(prefs.get('mihomo.scenes.real.v1')).toBe('[]');
  await saveSettings({ ...readSettings(), secret: 'test-only', rememberSecret: true });
  expect([...prefs.values()]).not.toContain('test-only');
  expect(JSON.parse(vault.value).secret).toBe('test-only');
  localStorage.clear();
  await hydrateStorage();
  expect(readSettings().secret).toBe('test-only');
  await writeItem('apiBase', 'https://controller.example');
  expect(readSettings().secret).toBe('');
  expect(readItem('mihomo.scenes.real.v1')).toBe('[]');
});
it('清除全部控制器出口缓存并保留节点缓存，标记正在进行的出口探测过时', async () => {
  const ctx = createContext('mock', DEFAULT_SETTINGS),
    other = createContext('real', DEFAULT_SETTINGS);
  const sample = { nodeName: 'node', checkedAt: 100, results: [] };
  await useHealth.getState().saveExit(ctx, demoExitProbe());
  await useHealth.getState().saveNode(ctx, sample);
  await useHealth.getState().saveExit(other, demoExitProbe());
  useHealth.setState({ caches: {} });
  const epoch = useHealth.getState().exitEpoch;
  await useHealth.getState().clearExits();
  expect(useHealth.getState().exitEpoch).toBeGreaterThan(epoch);
  expect(readHealthCache(healthKey(ctx))).toMatchObject({ exit: null, nodes: { node: sample } });
  expect(readHealthCache(healthKey(other)).exit).toBeNull();
});
