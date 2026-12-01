import { writeItem } from '../utils/storage';
import { controllerKey } from '../api/paths';
import { create } from 'zustand';
import { ApiError, formatError } from '../api/errors';
import {
  closeAffectedConnections,
  deleteConnection,
  deleteConnectionBatch,
  getConnections,
  getProxies,
  getVersion,
  testGroupDelay,
  testProxyDelay,
  deleteAllConnections,
} from '../api/mihomo';
import { createContext } from '../api/transport';
import { readSettings, saveSettings, validateSettings } from '../config/settings';
import type {
  ConnectionSnapshot,
  Mode,
  Proxies,
  RequestContext,
  Settings,
  StreamStatus,
  Traffic,
} from '../domain/types';
import { verifySwitch, switchAndClean } from '../services/switchProxy';
import type { SwitchResult } from '../services/switchProxy';
import { reconcileScene, applyScene } from '../services/scenes';
import type { SceneResult } from '../services/scenes';
import type { Scene } from '../config/topology';
import { haptic } from '../utils/haptics';

type State = {
  mode: Mode;
  context: RequestContext;
  settings: Settings;
  status: 'idle' | 'connecting' | 'connected' | 'error';
  proxies: Proxies;
  version: string;
  snapshot: ConnectionSnapshot | null;
  updatedAt: number;
  loading: boolean;
  connectionsLoading: boolean;
  busy: boolean;
  blocked: boolean;
  error: string | null;
  connectionError: string | null;
  streamError: string | null;
  traffic: Traffic | null;
  streamStatus: StreamStatus;
  selectedGroup: string | null;
  toast: { id: number; text: string } | null;
  result: SwitchResult | null;
  sceneResult: SceneResult | null;
  measuring: string | null;
  runScene: (scene: Scene) => Promise<void>;
  measure: (name: string, group?: boolean) => Promise<void>;
  clearGroup: (name: string) => Promise<void>;
  closeMany: (ids: string[], all?: boolean) => Promise<void>;
  acceptSnapshot: (snapshot: ConnectionSnapshot, context: RequestContext) => void;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  reconnectVersion: number;
  recovery: 'idle' | 'reconnecting' | 'restored' | 'offline';
  recover: () => Promise<void>;
  setHaptics: (enabled: boolean) => void;
  refreshConnections: () => Promise<void>;
  changeMode: (mode: Mode) => Promise<void>;
  applySettings: (settings: Settings, credentialBase?: string) => Promise<void>;
  selectGroup: (name: string | null) => void;
  selectNode: (member: string) => Promise<void>;
  closeConnection: (id: string) => Promise<void>;
  retryCleanup: () => Promise<void>;
  notify: (text: string) => void;
  clearToast: (id: number) => void;
  setStream: (status: StreamStatus, traffic?: Traffic) => void;
  reportStreamError: (error: ApiError) => void;
};

let refreshSequence = 0;
let connectionsSequence = 0;
const settings = readSettings();
export const useConsole = create<State>((set, get) => ({
  mode: 'real',
  context: createContext('real', settings),
  settings,
  status: 'idle',
  proxies: {},
  version: '',
  snapshot: null,
  updatedAt: 0,
  loading: false,
  connectionsLoading: false,
  busy: false,
  blocked: false,
  error: null,
  connectionError: null,
  streamError: null,
  traffic: null,
  streamStatus: 'paused',
  selectedGroup: null,
  toast: null,
  result: null,
  sceneResult: null,
  measuring: null,
  reconnectVersion: 0,
  recovery: 'idle',
  notify: (text) => set({ toast: { id: Date.now(), text } }),
  clearToast: (id) => {
    if (get().toast?.id === id) set({ toast: null });
  },
  refresh: async (options) => {
    if (get().busy || get().loading) return;
    const context = get().context;
    const verifying = get().result?.status === 'uncertain' || !!get().sceneResult?.uncertain;
    const sequence = ++refreshSequence;
    set({
      loading: true,
      ...(verifying ? { busy: true } : {}),
      error: null,
      ...(options?.silent && get().updatedAt ? {} : { status: 'connecting' as const }),
    });
    try {
      const [version, proxies] = await Promise.all([getVersion(context), getProxies(context)]);
      if (
        context !== get().context ||
        sequence !== refreshSequence ||
        context.controller.signal.aborted
      )
        return;
      let result = get().result;
      if (result?.status === 'failed') result = null;
      if (result?.status === 'uncertain') result = await verifySwitch(result, proxies, context);
      let sceneResult = get().sceneResult;
      if (sceneResult?.uncertain) sceneResult = await reconcileScene(sceneResult, proxies, context);
      if (context !== get().context || sequence !== refreshSequence) return;
      set({
        version,
        proxies,
        status: 'connected',
        loading: false,
        updatedAt: Date.now(),
        blocked: false,
        result,
        sceneResult,
      });
    } catch (error) {
      if (
        context !== get().context ||
        sequence !== refreshSequence ||
        context.controller.signal.aborted
      )
        return;
      set({ error: formatError(error), status: 'error', loading: false, traffic: null });
    } finally {
      if (verifying && context === get().context) set({ busy: false });
    }
  },
  recover: async () => {
    if (get().busy || get().loading) return;
    const context = get().context;
    // 独立版本号让等待退避的 WS 立即重建，保留已展示数据。
    set({ reconnectVersion: get().reconnectVersion + 1, recovery: 'reconnecting' });
    await get().refresh({ silent: true });
    if (context === get().context)
      set({ recovery: get().status === 'connected' ? 'restored' : 'offline' });
  },
  setHaptics: (enabled) => {
    try {
      void writeItem('haptics', String(enabled)).catch(() =>
        get().notify('触觉设置暂无法持久化，当前会话仍生效'),
      );
    } catch {
      get().notify('触觉设置暂无法持久化，当前会话仍生效');
    }
    set({ settings: { ...get().settings, haptics: enabled } });
  },
  refreshConnections: async () => {
    if (get().busy || get().connectionsLoading) return;
    const context = get().context;
    const sequence = ++connectionsSequence;
    set({ connectionsLoading: true, connectionError: null });
    try {
      const snapshot = await getConnections(context);
      if (
        context !== get().context ||
        sequence !== connectionsSequence ||
        context.controller.signal.aborted
      )
        return;
      set({ snapshot, connectionsLoading: false });
    } catch (error) {
      if (
        context !== get().context ||
        sequence !== connectionsSequence ||
        context.controller.signal.aborted
      )
        return;
      set({ connectionError: formatError(error), connectionsLoading: false });
    }
  },
  changeMode: async (mode) => {
    if (get().busy) return;
    get().context.controller.abort();
    ++refreshSequence;
    ++connectionsSequence;
    set({
      mode,
      context: createContext(mode, get().settings),
      proxies: {},
      version: '',
      snapshot: null,
      status: 'idle',
      loading: false,
      connectionsLoading: false,
      error: null,
      connectionError: null,
      streamError: null,
      traffic: null,
      streamStatus: 'paused',
      updatedAt: 0,
      result: null,
      sceneResult: null,
      measuring: null,
      recovery: 'idle',
      blocked: false,
      selectedGroup: null,
    });
    await get().refresh();
  },
  applySettings: async (next, credentialBase) => {
    if (get().busy) return;
    const error = validateSettings(next);
    if (error) throw new ApiError(error, 400);
    const owner = controllerKey(credentialBase ?? get().settings.apiBase);
    if (owner !== controllerKey(next.apiBase)) next = { ...next, secret: '' };
    set({ busy: true });
    try {
      await saveSettings(next);
    } catch {
      throw new ApiError('本地设置保存失败，请检查设备存储后重试');
    } finally {
      set({ busy: false });
    }
    set({ settings: { ...next } });
    await get().changeMode('real');
  },
  selectGroup: (name) => {
    if (!get().busy) set({ selectedGroup: name });
  },
  selectNode: async (member) => {
    const state = get();
    if (
      state.busy ||
      state.blocked ||
      state.loading ||
      state.status !== 'connected' ||
      !state.selectedGroup
    )
      return;
    const context = state.context;
    ++refreshSequence;
    ++connectionsSequence;
    set({ busy: true, connectionsLoading: false, result: null, sceneResult: null });
    try {
      const result = await switchAndClean(state.selectedGroup, member, context);
      if (context !== get().context) return;
      set({
        result,
        blocked: result.status === 'uncertain',
        proxies: result.proxies || get().proxies,
        updatedAt: result.proxies ? Date.now() : get().updatedAt,
      });
      get().notify(result.message);
      if (
        result.proxies?.[state.selectedGroup]?.now === member &&
        !result.message.includes('无需切换')
      )
        haptic('switch', get().settings.haptics);
      if (result.status === 'success') set({ selectedGroup: null });
      try {
        const snapshot = await getConnections(context);
        if (context === get().context) set({ snapshot, connectionError: null });
      } catch {
        set({ connectionError: '连接列表未更新，请到连接页刷新' });
      }
    } catch (error) {
      const message = formatError(error);
      set({ result: { status: 'failed', message, groupName: state.selectedGroup } });
      get().notify(message);
      if (error instanceof ApiError && error.status === 401)
        set({ status: 'error', error: message });
    } finally {
      if (context === get().context) set({ busy: false });
    }
  },
  closeConnection: async (id) => {
    if (
      get().busy ||
      get().status !== 'connected' ||
      get().connectionError ||
      get().blocked ||
      get().loading
    )
      return;
    const context = get().context;
    haptic('danger', get().settings.haptics);
    ++connectionsSequence;
    set({ busy: true, connectionsLoading: false });
    try {
      await deleteConnection(id, context);
      const snapshot = get().snapshot;
      if (snapshot)
        set({
          snapshot: { ...snapshot, connections: snapshot.connections.filter((c) => c.id !== id) },
        });
      get().notify('已处理该连接');
    } catch (error) {
      set({ connectionError: formatError(error) });
      get().notify(formatError(error));
    } finally {
      set({ busy: false });
    }
  },
  retryCleanup: async () => {
    const { result, sceneResult, context, busy, blocked, loading } = get();
    if (busy || blocked || loading || (!result && !sceneResult)) return;
    if (result?.write === 'unknown') return;
    set({ busy: true });
    try {
      if (sceneResult) {
        const updated = await reconcileScene(sceneResult, get().proxies, context, true);
        set({ sceneResult: updated });
        get().notify(updated.message);
        return;
      }
      if (!result || (!result.cleanupPending && !result.cleanup?.failedIds.length)) return;
      const cleanup = result.cleanupPending
        ? await closeAffectedConnections(result.groupName, context)
        : await deleteConnectionBatch(result.cleanup?.failedIds || [], context);
      const previousProcessed = result.cleanupPending ? 0 : result.cleanup?.processed || 0;
      cleanup.processed += previousProcessed;
      cleanup.unknown += result.cleanupPending ? 0 : result.cleanup?.unknown || 0;
      const message = cleanup.failedIds.length
        ? `已处理 ${cleanup.processed} 条连接，${cleanup.failedIds.length} 条仍待重试`
        : `已处理 ${cleanup.processed} 条连接${cleanup.unknown ? '，部分链路无法判断' : ''}`;
      set({
        result: {
          ...result,
          cleanup,
          cleanupPending: false,
          message,
          status:
            result.status === 'uncertain'
              ? 'uncertain'
              : cleanup.failedIds.length ||
                  cleanup.unknown ||
                  get().proxies[result.groupName]?.now !== result.targetName
                ? 'partial'
                : 'success',
        },
      });
      get().notify(message);
    } catch (error) {
      get().notify(formatError(error));
    } finally {
      set({ busy: false });
    }
  },
  runScene: async (scene) => {
    const state = get();
    if (state.busy || state.loading || state.blocked || state.status !== 'connected') return;
    ++refreshSequence;
    ++connectionsSequence;
    const context = state.context;
    set({ busy: true, connectionsLoading: false, sceneResult: null, result: null });
    try {
      const result = await applyScene(scene, context);
      if (context !== get().context) return;
      set({
        sceneResult: result,
        proxies: result.proxies || get().proxies,
        updatedAt: Date.now(),
        blocked: !!result.uncertain,
      });
      get().notify(result.message);
      if (result.changed > 0 && !result.failed && !result.uncertain)
        haptic('scene', get().settings.haptics);
    } catch (error) {
      get().notify(formatError(error));
    } finally {
      if (context === get().context) set({ busy: false });
    }
  },
  measure: async (name, group = false) => {
    const { context, busy, status, loading, blocked } = get();
    if (busy || loading || blocked || status !== 'connected') return;
    set({ busy: true, measuring: name });
    const apply = (delays: Record<string, number>) => {
      if (context !== get().context) return;
      const proxies = { ...get().proxies };
      for (const [node, delay] of Object.entries(delays)) {
        proxies[node] = {
          ...(proxies[node] || { name: node, type: 'Unknown', metadataMissing: true }),
          history: [{ time: new Date().toISOString(), delay }],
        };
      }
      set({ proxies });
    };
    try {
      if (group) {
        const delays = await testGroupDelay(name, context);
        try {
          const fresh = await getProxies(context);
          if (context === get().context) set({ proxies: fresh });
        } catch {
          /* 延迟结果仍可写回，选择状态留待用户刷新。 */
        }
        const members = get().proxies[name]?.all || [];
        const complete = Object.fromEntries(members.map((node) => [node, delays[node] || 0]));
        apply({ ...delays, ...complete });
        get().notify(`全组测速完成：${Object.keys(complete).length} 个成员`);
      } else {
        apply({ [name]: await testProxyDelay(name, context, get().proxies[name]) });
      }
    } catch (error) {
      if (
        !group &&
        error instanceof ApiError &&
        (error.status === 504 || error.kind === 'unreachable')
      )
        apply({ [name]: 0 });
      get().notify(`测速未完成。${formatError(error)}`);
    } finally {
      if (context === get().context) set({ busy: false, measuring: null });
    }
  },
  clearGroup: async (name) => {
    const { context, busy, loading, blocked, status } = get();
    if (busy || loading || blocked || status !== 'connected') return;
    haptic('danger', get().settings.haptics);
    ++connectionsSequence;
    set({ busy: true, connectionsLoading: false });
    try {
      const result = await closeAffectedConnections(name, context);
      get().notify(
        `本组连接：已处理 ${result.processed} 条${result.failedIds.length ? `，失败 ${result.failedIds.length} 条` : ''}${result.unknown ? '，部分链路未知' : ''}`,
      );
    } catch (error) {
      get().notify(formatError(error));
    } finally {
      set({ busy: false });
    }
  },
  closeMany: async (ids, all = false) => {
    const { context, busy, status, snapshot, blocked, loading } = get();
    if (busy || blocked || loading || status !== 'connected') return;
    haptic('danger', get().settings.haptics);
    ++connectionsSequence;
    set({ busy: true, connectionsLoading: false });
    try {
      if (all) {
        await deleteAllConnections(context);
        if (snapshot) set({ snapshot: { ...snapshot, connections: [] } });
        get().notify(`已请求断开全部连接（当前快照 ${snapshot?.connections.length || 0} 条）`);
      } else {
        const result = await deleteConnectionBatch(ids, context);
        const removed = new Set(ids.filter((id) => !result.failedIds.includes(id)));
        if (snapshot)
          set({
            snapshot: {
              ...snapshot,
              connections: snapshot.connections.filter((connection) => !removed.has(connection.id)),
            },
          });
        get().notify(
          `已处理 ${result.processed} 条连接${result.failedIds.length ? `，失败 ${result.failedIds.length} 条，可重新筛选重试` : ''}`,
        );
      }
    } catch (error) {
      get().notify(formatError(error));
    } finally {
      set({ busy: false });
    }
  },
  acceptSnapshot: (snapshot, context) => {
    if (context === get().context && !get().busy && !get().connectionsLoading)
      set({ snapshot, connectionError: null });
  },
  setStream: (streamStatus, traffic) =>
    set({
      streamStatus,
      traffic: traffic || null,
      streamError:
        streamStatus === 'live' || streamStatus === 'estimated' ? null : get().streamError,
    }),
  reportStreamError: (error) =>
    set({
      streamError: error.message,
      ...(error.status === 401 ? { status: 'error' as const, error: error.message } : {}),
    }),
}));
