// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter } from 'react-router-dom';
import { App } from './App';
import { useConsole } from '../store/console';

afterEach(() => {
  cleanup();
  useConsole.getState().context.controller.abort();
  vi.unstubAllGlobals();
});
it('默认连接真实接口，失败后由用户进入演示；切换清理、单条断开与保存设置保持隔离', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(
    <HashRouter>
      <App />
    </HashRouter>,
  );
  await waitFor(() => expect(screen.getAllByText(/鉴权失败/).length).toBeGreaterThan(0));
  expect(useConsole.getState().mode).toBe('real');
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls.every(([url]) => url.includes('/mihomo/'))).toBe(true);
  expect(screen.queryByText('🌐 默认出口')).toBeNull();
  await user.click(screen.getByRole('button', { name: '进入演示模式' }));
  await screen.findByText('🌐 默认出口');
  expect(useConsole.getState().mode).toBe('mock');
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(screen.getAllByRole('navigation')).toHaveLength(1);
  const nav = screen.getByRole('navigation');
  expect(within(nav).getAllByRole('link')).toHaveLength(3);
  await user.click(screen.getByRole('button', { name: '🎬 流媒体，选择节点' }));
  const sheet = screen.getByRole('dialog');
  expect(document.activeElement).toBe(sheet);
  await user.click(within(sheet).getByRole('button', { name: /洛杉矶.*选择节点/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 5000 });
  expect(screen.getAllByText('已切换，已处理 1 条连接').length).toBeGreaterThan(0);
  await waitFor(() =>
    expect(useConsole.getState().snapshot?.connections.some((c) => c.id === 'demo-direct')).toBe(
      true,
    ),
  );
  expect(useConsole.getState().snapshot?.connections.some((c) => c.id === 'demo/video#1')).toBe(
    false,
  );
  await user.click(within(nav).getByRole('link', { name: '连接' }));
  await screen.findByText('work.example.com');
  await waitFor(() => expect(useConsole.getState().connectionsLoading).toBe(false));
  await user.click(screen.getByRole('button', { name: '断开 work.example.com' }));
  await waitFor(() => expect(screen.queryByText('work.example.com')).toBeNull());
  await user.click(within(nav).getByRole('link', { name: '设置' }));
  const secret = screen.getByLabelText('Secret');
  expect(secret.getAttribute('type')).toBe('password');
  await user.type(secret, 'ui-test-only');
  await user.click(screen.getByRole('checkbox', { name: /记住 Secret/ }));
  await user.click(screen.getByRole('button', { name: '保存并测试连接' }));
  await waitFor(() => expect(screen.getAllByText(/鉴权失败/).length).toBeGreaterThan(0));
  expect(localStorage.getItem('apiBase')).toBe('/mihomo');
  expect(localStorage.getItem('secret')).toBe('ui-test-only');
  expect((fetchMock.mock.calls.at(-1)![1].headers as Headers).get('Authorization')).toBe(
    'Bearer ui-test-only',
  );
  expect(useConsole.getState().mode).toBe('real');
  expect(Object.keys(useConsole.getState().proxies)).toHaveLength(0);
  await user.click(within(nav).getByRole('link', { name: '概览' }));
  expect(screen.queryByText('🌐 默认出口')).toBeNull();
  expect(screen.getByText('尚无可展示的策略组')).toBeTruthy();
  expect(screen.getByRole('heading', { name: /掌上控制台/ })).toBeTruthy();
}, 15000);
