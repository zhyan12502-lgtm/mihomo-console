// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter } from 'react-router-dom';
import { NodePickerSheet } from './proxies/NodePickerSheet';
import { SceneManager } from './scenes/SceneManager';
import { ConnectionsPage } from './connections/ConnectionsPage';
import { useConsole } from '../store/console';
import { loadScenes, useScenes } from '../store/scenes';
import { decodeProxies } from '../api/decode';
import { createContext } from '../api/transport';
import { DEFAULT_SETTINGS } from '../config/settings';
const initial = useConsole.getState();
afterEach(() => {
  cleanup();
  useConsole.getState().context.controller.abort();
  useConsole.setState(initial);
  localStorage.clear();
  vi.unstubAllGlobals();
});
it('all 中无元数据的节点可点击，搜索展开分类；独立测速不触发切换', async () => {
  const rawName = '  ☁️ provider/unknown?#%';
  const selectNode = vi.fn();
  const measure = vi.fn();
  useConsole.setState({
    status: 'connected',
    mode: 'real',
    busy: false,
    blocked: false,
    loading: false,
    selectedGroup: 'g',
    proxies: decodeProxies({
      proxies: {
        g: { type: 'Selector', now: 'DIRECT', all: ['DIRECT', rawName] },
        DIRECT: { type: 'Direct' },
      },
    }),
    selectNode,
    measure,
  });
  const user = userEvent.setup();
  render(<NodePickerSheet />);
  expect(screen.queryByText(/成员已缺失/)).toBeNull();
  const commercial = screen.getByRole('button', { name: /商业机场.*最低/ });
  expect(commercial.getAttribute('aria-expanded')).toBe('false');
  await user.type(screen.getByRole('textbox', { name: '搜索节点' }), 'provider');
  expect(commercial.getAttribute('aria-expanded')).toBe('true');
  const choice = screen.getByRole('button', { name: /provider\/unknown.*选择节点/ });
  expect((choice as HTMLButtonElement).disabled).toBe(false);
  await user.click(screen.getByRole('button', { name: /测速.*provider\/unknown/ }));
  expect(measure).toHaveBeenCalledWith(rawName);
  expect(selectNode).not.toHaveBeenCalled();
  await user.click(choice);
  expect(selectNode).toHaveBeenCalledWith(rawName);
});
it('快照、编辑、删除与恢复默认预设写入 localStorage，并保持模式隔离', async () => {
  const proxies = decodeProxies({
    proxies: {
      '🤖 AI服务': { type: 'Selector', now: 'region', all: ['region', 'leaf'] },
      region: { type: 'Selector', all: ['leaf'], now: 'leaf' },
      leaf: { type: 'Direct' },
    },
  });
  useConsole.setState({
    status: 'connected',
    mode: 'real',
    busy: false,
    loading: false,
    proxies,
    refresh: vi.fn().mockResolvedValue(undefined),
  });
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<SceneManager onClose={onClose} />);
  await user.type(screen.getByRole('textbox', { name: '新场景名称' }), '手机快照');
  await user.click(screen.getByRole('button', { name: '保存当前选择' }));
  await screen.findByRole('button', { name: /手机快照.*编辑/ });
  let saved = loadScenes('real').find((scene) => scene.label === '手机快照');
  expect(saved?.bindings).toEqual([{ groupName: '🤖 AI服务', memberName: 'region' }]);
  expect(loadScenes('mock').some((scene) => scene.label === '手机快照')).toBe(false);
  await user.click(screen.getByRole('button', { name: /手机快照.*编辑/ }));
  await user.selectOptions(screen.getByRole('combobox', { name: '目标成员 1' }), 'leaf');
  await user.click(screen.getByRole('button', { name: '保存修改' }));
  saved = loadScenes('real').find((scene) => scene.label === '手机快照');
  expect(saved?.bindings[0].memberName).toBe('leaf');
  await user.click(screen.getByRole('button', { name: '删除场景 手机快照' }));
  expect(loadScenes('real').some((scene) => scene.label === '手机快照')).toBe(false);
  await user.click(screen.getByRole('button', { name: '恢复默认预设' }));
  expect(useScenes.getState().lists.real).toHaveLength(4);
  expect(loadScenes('real')).toHaveLength(4);
});
it('审计页暂停/恢复；全部断开必须二次确认，筛选批量使用冻结 ID', async () => {
  const closeMany = vi.fn().mockResolvedValue(undefined);
  const context = createContext('mock', DEFAULT_SETTINGS);
  useConsole.setState({
    context,
    mode: 'mock',
    status: 'connected',
    busy: false,
    loading: false,
    blocked: false,
    connectionError: null,
    closeMany,
    snapshot: {
      uploadTotal: 10,
      downloadTotal: 20,
      connections: [
        {
          id: 'one',
          chains: ['DIRECT'],
          metadata: { host: 'one.example' },
          upload: 1,
          download: 2,
        },
      ],
    },
  });
  const user = userEvent.setup();
  render(
    <HashRouter>
      <ConnectionsPage />
    </HashRouter>,
  );
  await user.click(screen.getByRole('button', { name: '暂停实时刷新' }));
  expect(screen.getByText('已暂停 · 保留快照')).toBeTruthy();
  const batch = screen.getByRole('button', { name: '断开当前筛选连接' }) as HTMLButtonElement;
  expect(batch.disabled).toBe(true);
  await user.click(batch);
  expect(closeMany).not.toHaveBeenCalled();
  await user.type(screen.getByRole('textbox', { name: '搜索域名或 IP' }), 'one.example');
  await user.click(batch);
  expect(closeMany).toHaveBeenCalledWith(['one']);
  closeMany.mockClear();
  await user.click(screen.getByRole('button', { name: '全部断开' }));
  expect(closeMany).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '取消' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(closeMany).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '全部断开' }));
  await user.click(screen.getByRole('button', { name: '确认全部断开' }));
  expect(closeMany).toHaveBeenCalledWith([], true);
  await user.click(screen.getByRole('button', { name: '恢复实时刷新' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '暂停实时刷新' })).toBeTruthy());
});
