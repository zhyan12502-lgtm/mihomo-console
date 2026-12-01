import type { ConnectionSnapshot, RequestContext } from '../../domain/types';
import { decodeConnections } from '../decode';
import { ApiError, formatMismatch } from '../errors';
import { paths, buildWSUrl, boundSecret } from '../paths';
import { request } from '../transport';
export type ConnectionStreamStatus = 'connecting' | 'ws' | 'polling' | 'paused' | 'error';
export function openConnectionsStream(
  listeners: {
    onSnapshot: (snapshot: ConnectionSnapshot) => void;
    onStatus: (status: ConnectionStreamStatus) => void;
    onError: (error: ApiError) => void;
  },
  parent: RequestContext,
): () => void {
  let stopped = false;
  let generation = 0;
  let socket: WebSocket | undefined;
  let pollController: AbortController | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const current = (id: number) => !stopped && generation === id;

  function stopPolling() {
    pollController?.abort();
    pollController = undefined;
    clearTimeout(pollTimer);
  }
  function retire() {
    ++generation;
    clearTimeout(watchdog);
    clearTimeout(retryTimer);
    stopPolling();
    if (socket) {
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      socket.close();
      socket = undefined;
    }
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    retire();
    parent.controller.signal.removeEventListener('abort', stop);
  }
  function startPolling(id: number) {
    const controller = new AbortController();
    pollController = controller;
    const active = () => current(id) && !controller.signal.aborted;
    async function poll() {
      try {
        const snapshot = decodeConnections(
          await request(paths.connections, {}, { ...parent, controller }),
        );
        if (active()) listeners.onSnapshot(snapshot);
      } catch (error) {
        if (!active()) return;
        const failure = error instanceof ApiError ? error : formatMismatch();
        listeners.onError(failure);
        if (failure.status === 401) {
          listeners.onStatus('error');
          stop();
        }
      } finally {
        if (active()) pollTimer = setTimeout(poll, parent.mode === 'mock' ? 1000 : 2000);
      }
    }
    void poll();
  }
  function fallback(id: number) {
    if (!current(id)) return;
    retire();
    const next = generation;
    listeners.onStatus('polling');
    startPolling(next);
    if (parent.mode === 'real')
      retryTimer = setTimeout(() => {
        if (current(next)) connect(true);
      }, 15000);
  }
  function connect(keepPolling = false) {
    retire();
    const id = generation;
    if (keepPolling) startPolling(id);
    else listeners.onStatus('connecting');
    try {
      socket = new WebSocket(
        buildWSUrl(
          parent.settings.apiBase,
          paths.connections + '?interval=1000',
          boundSecret(parent),
        ),
      );
    } catch {
      fallback(id);
      return;
    }
    const armWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => fallback(id), 5000);
    };
    armWatchdog();
    socket.onmessage = (event) => {
      if (!current(id)) return;
      try {
        const snapshot = decodeConnections(JSON.parse(String(event.data)));
        stopPolling();
        armWatchdog();
        listeners.onStatus('ws');
        listeners.onSnapshot(snapshot);
      } catch {
        fallback(id);
      }
    };
    socket.onerror = socket.onclose = () => fallback(id);
  }
  if (!parent.controller.signal.aborted) {
    parent.controller.signal.addEventListener('abort', stop, { once: true });
    if (parent.mode === 'mock') fallback(generation);
    else connect();
  }
  return stop;
}
