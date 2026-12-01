import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { readSettings } from '../config/settings';
import type { RequestContext, Settings, Mode, StreamStatus, Traffic } from '../domain/types';
import { mockRequest } from '../mocks/handler';
import { ApiError, formatMismatch } from './errors';
import { boundSecret, controllerKey, buildApiUrl, buildWSUrl, paths } from './paths';
import { decodeTraffic } from './decode';

export type ExternalRequestOptions = RequestInit & { timeoutMs?: number };
/** The Android bridge cannot abort a dispatched write. Abort the caller's wait and discard its result. */
function platformFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  if (!Capacitor.isNativePlatform()) return fetch(url, init);
  const signal = init.signal;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new Error('cancelled'));
    if (signal?.aborted) {
      cancel();
      return;
    }
    const headers = Object.fromEntries(new Headers(init.headers));
    const data =
      typeof init.body === 'string' && headers['content-type'] === 'application/json'
        ? JSON.parse(init.body)
        : init.body;
    signal?.addEventListener('abort', cancel, { once: true });
    CapacitorHttp.request({
      url,
      method: init.method || 'GET',
      headers,
      data: data ?? undefined,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      disableRedirects: true,
    })
      .then(({ status, data }) => {
        if (!signal?.aborted) {
          const body =
            [204, 205, 304].includes(status) || data == null
              ? null
              : typeof data === 'string'
                ? data
                : JSON.stringify(data);
          resolve(new Response(body, { status }));
        }
      })
      .catch((error: unknown) => {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'SocketTimeoutException'
        )
          reject(new ApiError('请求超时，请检查网络后重试', 0, 'timeout'));
        else reject(error);
      })
      .finally(() => signal?.removeEventListener('abort', cancel));
  });
}
export async function externalRequest(
  url: string,
  options: ExternalRequestOptions = {},
): Promise<unknown> {
  const { timeoutMs = 8000, signal, ...init } = options;
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const headers = new Headers(init.headers);
    headers.delete('Authorization');
    headers.delete('Cookie');
    headers.delete('Proxy-Authorization');
    const response = await platformFetch(
      url,
      {
        ...init,
        headers,
        signal: controller.signal,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      },
      timeoutMs,
    );
    if (response.status === 204) return undefined;
    if (!response.ok) throw new ApiError(`外部检测源返回 HTTP ${response.status}`, response.status);
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new ApiError('外部检测源格式不兼容', 0, 'format');
    }
  } catch (error) {
    if (controller.signal.aborted)
      throw new ApiError(
        timedOut ? '外部检测超时' : '检测已取消',
        0,
        timedOut ? 'timeout' : 'cancelled',
      );
    if (error instanceof ApiError) throw error;
    throw new ApiError('外部检测源不可达或浏览器跨域受限，请稍后重试', 0, 'network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export function createContext(
  mode: Mode = 'real',
  settings: Settings = readSettings(),
): RequestContext {
  return {
    mode,
    settings: { ...settings },
    credentialOwner: controllerKey(settings.apiBase),
    controller: new AbortController(),
  };
}
export async function request(
  path: string,
  init: RequestInit = {},
  context = createContext(),
  timeoutMs = 8000,
): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  const parentSignals = [context.controller.signal, init.signal].filter(
    (s): s is AbortSignal => !!s,
  );
  parentSignals.forEach((signal) => signal.addEventListener('abort', cancel, { once: true }));
  if (parentSignals.some((s) => s.aborted)) controller.abort();
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const headers = new Headers(init.headers);
    headers.delete('Authorization');
    const secret = boundSecret(context);
    if (secret) headers.set('Authorization', `Bearer ${secret}`);
    if (init.body) headers.set('Content-Type', 'application/json');
    const options: RequestInit = { ...init, headers, redirect: 'error', signal: controller.signal };
    const response =
      context.mode === 'mock'
        ? await mockRequest(path, options)
        : await platformFetch(buildApiUrl(context.settings.apiBase, path), options, timeoutMs);
    if (!response.ok) {
      const messages: Record<number, string> = {
        401: '鉴权失败，请到设置检查 Secret 后重新连接',
        403: '控制接口拒绝访问，请检查权限或 API Base',
        404: '找不到接口或策略组，请刷新列表并检查 API Base',
        400: '操作被内核拒绝，请刷新并确认组类型和成员仍有效',
        500: '控制接口返回 HTTP 500，请检查 Mihomo 运行状态、目标端口和 API Base 后重试',
        502: '代理无法访问控制接口，请启动 Mihomo 并检查目标端口',
        503: '控制接口暂不可用，请确认 Mihomo 已就绪后重试',
        504: '控制接口响应超时，请检查 Mihomo 后重试',
      };
      if (response.status === 503 && /\/(delay|healthcheck)\?/.test(path)) {
        const body = await response.json().catch(() => null);
        if (body?.message === 'An error occurred in the delay test')
          throw new ApiError('节点测速不可达', 503, 'unreachable');
      }
      throw new ApiError(
        messages[response.status] || `接口返回 HTTP ${response.status}，请稍后重试`,
        response.status,
      );
    }
    if (response.status === 204) return undefined;
    const body = await response.text();
    if (!body) return undefined;
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw formatMismatch();
    }
  } catch (error) {
    if (controller.signal.aborted)
      throw new ApiError(
        timedOut ? '接口请求超时，请检查 Mihomo 是否运行后重试' : '请求已取消',
        0,
        timedOut ? 'timeout' : 'cancelled',
      );
    if (error instanceof ApiError) throw error;
    throw new ApiError('控制接口不可达，请检查 Mihomo、API Base 或跨域配置后重试', 0, 'network');
  } finally {
    clearTimeout(timeout);
    parentSignals.forEach((signal) => signal.removeEventListener('abort', cancel));
  }
}

export type TrafficListeners = {
  onTraffic: (traffic: Traffic, source?: 'estimated') => void;
  onStatus: (status: StreamStatus) => void;
  onError?: (error: ApiError) => void;
};
export function openTrafficStream(
  listeners: TrafficListeners,
  context = createContext(),
): () => void {
  let stopped = false;
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let mockTimer: ReturnType<typeof setInterval> | undefined;
  const diagnostic = new AbortController();
  let attempts = 0;
  let pollController: AbortController | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  function stopPolling() {
    pollController?.abort();
    pollController = undefined;
    clearTimeout(pollTimer);
  }
  function startPolling() {
    if (pollController) return;
    const controller = new AbortController();
    pollController = controller;
    let previous: { up: number; down: number; time: number } | undefined;
    async function poll() {
      try {
        const result = (await request(
          paths.connections,
          { signal: controller.signal },
          context,
        )) as { uploadTotal?: number; downloadTotal?: number } | null;
        if (controller.signal.aborted) return;
        const up = result?.uploadTotal,
          down = result?.downloadTotal;
        if (
          typeof up !== 'number' ||
          typeof down !== 'number' ||
          !Number.isFinite(up) ||
          !Number.isFinite(down) ||
          up < 0 ||
          down < 0
        )
          throw formatMismatch();
        const time = performance.now();
        if (previous && time > previous.time && up >= previous.up && down >= previous.down) {
          const seconds = (time - previous.time) / 1000;
          listeners.onTraffic(
            { up: (up - previous.up) / seconds, down: (down - previous.down) / seconds },
            'estimated',
          );
        } else {
          listeners.onStatus('estimated');
        }
        previous = { up, down, time };
      } catch (error) {
        if (controller.signal.aborted) return;
        previous = undefined;
        if (error instanceof ApiError && error.status === 401) {
          listeners.onStatus('error');
          listeners.onError?.(error);
          stop();
          return;
        }
        listeners.onStatus('reconnecting');
      } finally {
        if (!controller.signal.aborted) pollTimer = setTimeout(poll, 2000);
      }
    }
    void poll();
  }
  const stop = () => {
    stopped = true;
    diagnostic.abort();
    stopPolling();
    clearTimeout(timer);
    clearTimeout(watchdog);
    clearInterval(mockTimer);
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.close();
    }
    context.controller.signal.removeEventListener('abort', stop);
  };
  if (context.controller.signal.aborted) return stop;
  context.controller.signal.addEventListener('abort', stop, { once: true });
  if (context.mode === 'mock') {
    let tick = 0;
    listeners.onStatus('live');
    const emit = () =>
      listeners.onTraffic({ up: 24576 + (tick++ % 5) * 2048, down: 1572864 + (tick % 7) * 131072 });
    emit();
    mockTimer = setInterval(emit, 1000);
    return stop;
  }
  async function scheduleReconnect() {
    if (stopped) return;
    // WebSocket 错误不暴露 HTTP 状态，用只读 REST 诊断 401。
    try {
      await request(paths.version, { signal: diagnostic.signal }, context, 4000);
      if (!stopped && attempts >= 1) startPolling();
    } catch (error) {
      if (stopped) return;
      if (error instanceof ApiError && error.status === 401) {
        listeners.onStatus('error');
        listeners.onError?.(error);
        stop();
        return;
      }
    }
    if (stopped) return;
    if (!pollController) listeners.onStatus('reconnecting');
    timer = setTimeout(connect, Math.min(1000 * 2 ** Math.min(attempts++, 4), 15000));
  }
  function connect() {
    if (stopped) return;
    if (!pollController) listeners.onStatus(attempts ? 'reconnecting' : 'connecting');
    try {
      socket = new WebSocket(
        buildWSUrl(context.settings.apiBase, paths.traffic, boundSecret(context)),
      );
    } catch {
      void scheduleReconnect();
      return;
    }
    const current = socket;
    const retire = () => {
      if (stopped || socket !== current) return;
      socket = undefined;
      current.onerror = null;
      current.onmessage = null;
      current.onclose = null;
      clearTimeout(watchdog);
      current.close();
      void scheduleReconnect();
    };
    watchdog = setTimeout(retire, 5000);
    socket.onmessage = (event: MessageEvent) => {
      if (stopped || socket !== current) return;
      try {
        const traffic = decodeTraffic(JSON.parse(String(event.data)) as unknown);
        clearTimeout(watchdog);
        watchdog = setTimeout(retire, 5000);
        stopPolling();
        attempts = 0;
        listeners.onStatus('live');
        listeners.onTraffic(traffic);
      } catch {
        listeners.onError?.(formatMismatch());
        retire();
      }
    };
    socket.onerror = retire;
    socket.onclose = retire;
  }
  connect();
  return stop;
}
