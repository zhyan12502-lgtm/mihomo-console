import { ApiError } from '../api/errors';
import type { Scene } from '../config/topology';
import { isSelector } from '../config/topology';
import type { Proxies, RequestContext, CleanupResult } from '../domain/types';
import { deleteConnectionBatch, closeAffectedGroups, getProxies, switchProxy } from '../api/mihomo';
import { resolveFinalNode } from '../utils/proxyChain';
type SceneItem = Scene['bindings'][number] & {
  write: 'unknown' | 'accepted' | 'verified' | 'failed' | 'diverged';
  cleanup: 'none' | 'pending' | 'frozen';
};
export type SceneResult = {
  label: string;
  items: SceneItem[];
  frozenIds: string[];
  autoClear: boolean;
  message: string;
  changed: number;
  skipped: number;
  failed: number;
  uncertain: number;
  proxies?: Proxies;
  cleanup?: CleanupResult;
  cleanupError: boolean;
};
export async function applyScene(scene: Scene, context: RequestContext): Promise<SceneResult> {
  const before = await getProxies(context);
  let skipped = 0;
  const seen = new Set<string>();
  const valid = scene.bindings.filter(({ groupName, memberName }) => {
    const group = before[groupName];
    if (
      !group ||
      !isSelector(group) ||
      !group.all?.includes(memberName) ||
      seen.has(groupName) ||
      group.now === memberName
    ) {
      skipped++;
      return false;
    }
    seen.add(groupName);
    return true;
  });
  // 校验最终图，但不要求目标节点具备独立元数据。
  const planned = { ...before };
  for (const binding of valid)
    planned[binding.groupName] = { ...before[binding.groupName], now: binding.memberName };
  const tasks = valid.filter(({ groupName }) => {
    const issue = resolveFinalNode(groupName, planned).issue;
    if (issue?.includes('循环') || issue?.includes('16 层')) {
      skipped++;
      return false;
    }
    return true;
  });
  const writes = await Promise.allSettled(
    tasks.map(({ groupName, memberName }) => switchProxy(groupName, memberName, context)),
  );
  let after: Proxies | undefined = before;
  if (tasks.length) {
    try {
      after = await getProxies(context);
    } catch {
      after = undefined;
    }
  }
  const items = tasks.map((binding, index): SceneItem => {
    const response = writes[index];
    const accepted = response.status === 'fulfilled';
    const rejected =
      response.status === 'rejected' &&
      response.reason instanceof ApiError &&
      response.reason.status >= 400 &&
      response.reason.status < 500;
    const verified = !rejected && after?.[binding.groupName]?.now === binding.memberName;
    const write = verified
      ? 'verified'
      : accepted
        ? 'accepted'
        : rejected || after
          ? 'failed'
          : 'unknown';
    return {
      ...binding,
      write,
      cleanup: context.settings.autoClearConnections && (accepted || verified) ? 'pending' : 'none',
    };
  });
  const result: SceneResult = {
    label: scene.label,
    items,
    frozenIds: [],
    autoClear: context.settings.autoClearConnections,
    changed: 0,
    skipped,
    failed: 0,
    uncertain: 0,
    message: '',
    cleanupError: false,
    proxies: after,
  };
  return settleScene(
    result,
    context,
    items.filter((item) => item.cleanup === 'pending'),
    false,
  );
}

function summarize(result: SceneResult): SceneResult {
  result.changed = result.items.filter((item) =>
    ['accepted', 'verified', 'diverged'].includes(item.write),
  ).length;
  result.failed = result.items.filter((item) => ['failed', 'diverged'].includes(item.write)).length;
  result.uncertain = result.items.filter((item) =>
    ['accepted', 'unknown'].includes(item.write),
  ).length;
  result.cleanupError = result.items.some((item) => item.cleanup === 'pending');
  const cleanup = result.cleanup;
  const details = [
    result.failed && `失败 ${result.failed} 组`,
    result.uncertain && `待核验 ${result.uncertain} 组`,
    result.cleanupError && '连接清理失败',
    cleanup?.failedIds.length && `${cleanup.failedIds.length} 条连接待处理`,
    cleanup?.unknown && '部分链路未知',
  ].filter(Boolean);
  result.message =
    `场景「${result.label}」${details.length ? '部分完成' : '已生效'}：切换 ${result.changed} 组，跳过 ${result.skipped} 项，清理 ${cleanup?.processed || 0} 条连接` +
    (details.length ? '，' + details.join('，') : '') +
    (result.autoClear ? '' : '（自动清理已关闭）');
  return result;
}

async function settleScene(
  result: SceneResult,
  context: RequestContext,
  groups: SceneItem[],
  retry: boolean,
) {
  const previous = result.cleanup;
  const total: CleanupResult = { matched: 0, processed: 0, failedIds: [], unknown: 0, ...previous };
  if (retry && total.failedIds.length) {
    const retried = await deleteConnectionBatch(total.failedIds, context);
    total.processed += retried.processed;
    total.failedIds = retried.failedIds;
  }
  if (groups.length) {
    const frozen = new Set(result.frozenIds);
    try {
      const batch = await closeAffectedGroups(
        new Set(groups.map((item) => item.groupName)),
        context,
        frozen,
      );
      result.frozenIds = [...frozen];
      total.matched += batch.matched;
      total.processed += batch.processed;
      total.failedIds = [...total.failedIds, ...batch.failedIds];
      total.unknown += batch.unknown;
      for (const item of groups) item.cleanup = 'frozen';
    } catch {
      // Keep only these groups pending until their first successful snapshot.
    }
  }
  result.cleanup = total;
  return summarize(result);
}

export function reconcileScene(
  previous: SceneResult,
  proxies: Proxies,
  context: RequestContext,
  retry = false,
) {
  const result = { ...previous, proxies, items: previous.items.map((item) => ({ ...item })) };
  const groups: SceneItem[] = [];
  for (const item of result.items) {
    if (item.write === 'unknown' || item.write === 'accepted') {
      const matched = proxies[item.groupName]?.now === item.memberName;
      if (matched && item.write === 'unknown' && result.autoClear) {
        item.cleanup = 'pending';
        groups.push(item);
      }
      item.write = matched ? 'verified' : item.write === 'accepted' ? 'diverged' : 'failed';
    }
    if (retry && item.cleanup === 'pending' && !groups.includes(item)) groups.push(item);
  }
  return settleScene(result, context, groups, retry);
}
