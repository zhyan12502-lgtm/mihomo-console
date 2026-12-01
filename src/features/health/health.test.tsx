// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter } from 'react-router-dom';
import { HealthCheckSheet } from './HealthCheckSheet';
import { BottomSheet } from '../../components/BottomSheet';
import { BottomNav } from '../../components/BottomNav';
import { SettingsPage } from '../settings/SettingsPage';
import { App } from '../../app/App';
import { PullToRefresh } from '../../components/PullToRefresh';
import { createContext } from '../../api/transport';
import { DEFAULT_SETTINGS, readSettings } from '../../config/settings';
import { decodeProxies } from '../../api/decode';
import { demoExitProbe } from '../../api/probe';
import { useConsole } from '../../store/console';
import { healthKey, readHealthCache, useHealth } from '../../store/health';
const initial = useConsole.getState();
afterEach(() => {
  cleanup();
  useConsole.getState().context.controller.abort();
  useConsole.setState(initial);
  useHealth.setState({ open: false, broughtNode: null, caches: {} });
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('缓存按原名节点与出口分别持久化，模式隔离，损坏缓存容错', () => {
  const context = createContext('real', DEFAULT_SETTINGS);
  const name = ' 🇺🇸 node/a?#%';
  useHealth.getState().saveExit(context, demoExitProbe());
  useHealth.getState().saveNode(context, {
    nodeName: name,
    checkedAt: Date.now(),
    results: [{ id: 'google', label: 'Google', delay: 42, status: 'ok' }],
  });
  const restored = readHealthCache(healthKey(context));
  expect(restored.exit?.ip).toBe('198.51.100.20');
  expect(restored.nodes[name].nodeName).toBe(name);
  expect(readHealthCache(healthKey(createContext('mock', DEFAULT_SETTINGS))).exit).toBeNull();
  localStorage.setItem(healthKey(context), '{broken');
  expect(readHealthCache(healthKey(context)).nodes).toEqual({});
});
it('体检默认脱敏、切换明文、显示过期缓存，不把浏览器出口作为节点纯净度', async () => {
  const context = createContext('mock', DEFAULT_SETTINGS);
  const exit = { ...demoExitProbe(), checkedAt: Date.now() - 86400001 };
  const nodeName = '🔗 demo/leaf';
  useConsole.setState({
    context,
    mode: 'mock',
    status: 'connected',
    busy: false,
    loading: false,
    proxies: decodeProxies({
      proxies: {
        '🤖 AI服务': { type: 'Selector', all: [nodeName], now: nodeName },
        [nodeName]: { type: 'SS' },
      },
    }),
  });
  useHealth.getState().saveExit(context, exit);
  useHealth.getState().saveNode(context, {
    nodeName,
    checkedAt: Date.now(),
    results: [{ id: 'google', label: 'Google / Gemini', delay: 42, status: 'ok' }],
  });
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(<HealthCheckSheet />);
  expect(screen.getByText('198.51.*.*')).toBeTruthy();
  expect(screen.queryByText('198.51.100.20')).toBeNull();
  expect(screen.getByText(/反映当前浏览器默认分流出口/)).toBeTruthy();
  expect(screen.getByText(/已过期/)).toBeTruthy();
  expect(screen.getByText('42 ms')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: '显示 IP' }));
  expect(screen.getByText(exit.ip)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: '隐藏 IP' }));
  expect(screen.queryByText(exit.ip)).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});
it('关闭体检抽屉中止正在进行的外部检测，不能迟到写缓存', async () => {
  const context = createContext('real', DEFAULT_SETTINGS);
  useConsole.setState({
    context,
    mode: 'real',
    status: 'connected',
    busy: false,
    loading: false,
    proxies: {},
  });
  let signal: AbortSignal | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, options: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal = options.signal!;
          signal.addEventListener('abort', () => reject(new Error('abort')));
        }),
    ),
  );
  const view = render(<HealthCheckSheet />);
  await waitFor(() => expect(signal).toBeTruthy());
  view.unmount();
  expect(signal?.aborted).toBe(true);
  await Promise.resolve();
  expect(useHealth.getState().caches[healthKey(context)]?.exit).toBeFalsy();
});
it('抽屉遮罩关闭与焦点/滚动锁恢复，忙碌时避免误关', async () => {
  const close = vi.fn();
  const user = userEvent.setup();
  const view = render(
    <BottomSheet title="测试抽屉" onClose={close}>
      <div className="overflow-y-auto">内容</div>
    </BottomSheet>,
  );
  expect(document.body.style.position).toBe('fixed');
  expect(document.activeElement).toBe(screen.getByRole('dialog'));
  await user.click(screen.getByRole('button', { name: '关闭底部抽屉' }));
  expect(close).toHaveBeenCalledTimes(1);
  view.rerender(
    <BottomSheet title="测试抽屉" onClose={close} busy>
      处理中
    </BottomSheet>,
  );
  await user.click(screen.getByRole('button', { name: '关闭底部抽屉' }));
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(document.body.style.position).toBe('');
});
it('触觉设置默认开启，即时保存并在重新读取时恢复', async () => {
  useConsole.setState({
    status: 'connected',
    busy: false,
    loading: false,
    settings: { ...DEFAULT_SETTINGS },
  });
  const user = userEvent.setup();
  render(<SettingsPage />);
  expect(screen.getByRole('switch', { name: '触觉反馈' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  await user.click(screen.getByRole('switch', { name: '触觉反馈' }));
  expect(localStorage.getItem('haptics')).toBe('false');
  expect(readSettings().haptics).toBe(false);
});
it('双击当前激活Tab平滑回顶，单击不触发', async () => {
  window.location.hash = '#/';
  const scroll = vi.fn();
  vi.stubGlobal('scrollTo', scroll);
  const user = userEvent.setup();
  render(
    <HashRouter>
      <BottomNav />
    </HashRouter>,
  );
  await user.click(screen.getByRole('link', { name: '概览' }));
  expect(scroll).not.toHaveBeenCalled();
  await user.click(screen.getByRole('link', { name: '概览' }));
  expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
});
it('online与前台恢复调用静默恢复，实时流立即重建', async () => {
  const context = createContext('mock', DEFAULT_SETTINGS);
  const recover = vi.fn().mockResolvedValue(undefined);
  useConsole.setState({
    context,
    mode: 'mock',
    status: 'connected',
    busy: false,
    loading: false,
    refresh: vi.fn().mockResolvedValue(undefined),
    recover,
    proxies: {},
  });
  render(
    <HashRouter>
      <App />
    </HashRouter>,
  );
  fireEvent(window, new Event('online'));
  expect(recover).toHaveBeenCalledTimes(1);
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  fireEvent(document, new Event('visibilitychange'));
  expect(recover).toHaveBeenCalledTimes(2);
});

it('把手跟随下移、短拖回弹、超过96px关闭，取消手势不关闭', () => {
  const close = vi.fn();
  render(
    <BottomSheet title="拖拽测试" onClose={close}>
      <p>内容</p>
    </BottomSheet>,
  );
  const handle = screen.getByLabelText('下拉关闭抽屉');
  const dialog = screen.getByRole('dialog');
  const pointer = (type: string, y: number, time: number) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
      button: { value: 0 },
      clientY: { value: y },
      timeStamp: { value: time },
    });
    fireEvent(handle, event);
  };
  pointer('pointerdown', 0, 1);
  pointer('pointermove', 30, 301);
  expect(dialog.style.transform).not.toBe('translateY(0px)');
  pointer('pointerup', 30, 601);
  expect(close).not.toHaveBeenCalled();
  expect(dialog.style.transform).toBe('translateY(0px)');
  pointer('pointerdown', 0, 701);
  pointer('pointermove', 130, 1001);
  pointer('pointerup', 130, 1301);
  expect(close).toHaveBeenCalledTimes(1);
  pointer('pointerdown', 0, 1401);
  pointer('pointermove', 150, 1601);
  pointer('pointercancel', 150, 1701);
  expect(close).toHaveBeenCalledTimes(1);
  expect(dialog.style.transform).toBe('translateY(0px)');
});
it('列表顶部下拉达到阈值刷新，短拉不刷新', () => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  render(
    <PullToRefresh onRefresh={refresh} refreshing={false} disabled={false}>
      <p>列表内容</p>
    </PullToRefresh>,
  );
  const target = screen.getByText('列表内容');
  const touch = (type: string, y: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', {
      value: type === 'touchend' ? [] : [{ clientX: 0, clientY: y }],
    });
    fireEvent(target, event);
  };
  touch('touchstart', 0);
  touch('touchmove', 45);
  touch('touchend', 45);
  expect(refresh).not.toHaveBeenCalled();
  touch('touchstart', 0);
  touch('touchmove', 130);
  expect(screen.getByText('松开刷新')).toBeTruthy();
  touch('touchend', 130);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('业务卡纵向起拉抑制合成点击，横滑不刷新，松手时再次检查抽屉', () => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  const choose = vi.fn();
  render(
    <PullToRefresh onRefresh={refresh} disabled={false} refreshing={false}>
      <button data-pull-card onClick={choose}>
        业务入口
      </button>
    </PullToRefresh>,
  );
  const card = screen.getByText('业务入口');
  const start = () => fireEvent.touchStart(card, { touches: [{ clientX: 0, clientY: 0 }] });
  const move = (x: number, y: number) =>
    fireEvent.touchMove(card, { touches: [{ clientX: x, clientY: y }] });
  start();
  move(2, 100);
  fireEvent.touchEnd(card);
  fireEvent.click(card);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(choose).not.toHaveBeenCalled();
  start();
  move(120, 10);
  fireEvent.touchEnd(card);
  start();
  fireEvent.touchEnd(card);
  fireEvent.click(card);
  expect(choose).toHaveBeenCalledTimes(1);
  start();
  move(0, 120);
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  document.body.append(dialog);
  fireEvent.touchEnd(card);
  dialog.remove();
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('软键盘缩小视觉视口时限制抽屉高度并切换紧凑滚动，收起后恢复', () => {
  const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 });
  vi.stubGlobal('visualViewport', viewport);
  render(
    <BottomSheet title="键盘" onClose={() => {}}>
      <p>内容</p>
    </BottomSheet>,
  );
  const sheet = screen.getByRole('dialog');
  expect(sheet.hasAttribute('data-compact')).toBe(false);
  act(() => {
    viewport.height = 330;
    viewport.offsetTop = 14;
    viewport.dispatchEvent(new Event('resize'));
  });
  expect(sheet.getAttribute('data-compact')).toBe('true');
  expect(sheet.parentElement?.style.height).toBe('330px');
  expect(sheet.parentElement?.style.top).toBe('14px');
  act(() => {
    viewport.height = 800;
    viewport.dispatchEvent(new Event('resize'));
  });
  expect(sheet.hasAttribute('data-compact')).toBe(false);
});
