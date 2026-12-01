import { closeAffectedConnections, getProxies, switchProxy } from '../api/mihomo';
import { ApiError, formatError } from '../api/errors';
import { isSelector } from '../config/topology';
import type { CleanupResult, Proxies, RequestContext } from '../domain/types';
import { resolveFinalNode } from '../utils/proxyChain';

export type SwitchResult = {
  status: 'success' | 'partial' | 'uncertain' | 'failed';
  message: string;
  groupName: string;
  targetName?: string;
  write?: 'unknown' | 'accepted' | 'verified';
  proxies?: Proxies;
  cleanup?: CleanupResult;
  cleanupPending?: boolean;
};
export async function switchAndClean(
  groupName: string,
  memberName: string,
  context: RequestContext,
): Promise<SwitchResult> {
  const fresh = await getProxies(context);
  const group = fresh[groupName];
  if (!group || !isSelector(group) || !group.all?.includes(memberName))
    throw new ApiError('策略组或成员已变化，请刷新列表后重新选择', 400);
  if (group.now === memberName)
    return { status: 'success', message: '当前已选中该成员，无需切换', groupName, proxies: fresh };
  const trial = { ...fresh, [groupName]: { ...group, now: memberName } };
  const resolved = resolveFinalNode(groupName, trial);
  if (resolved.issue?.includes('循环') || resolved.issue?.includes('16 层'))
    throw new ApiError('该选择会形成循环或过深嵌套，请选择其他成员', 400);
  let accepted = false;
  let writeError: unknown;
  try {
    await switchProxy(groupName, memberName, context);
    accepted = true;
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) throw error;
    writeError = error;
  }
  let proxies: Proxies | undefined;
  try {
    proxies = await getProxies(context);
  } catch {
    /* 不重发不确定的 PUT。 */
  }
  const verified = proxies?.[groupName]?.now === memberName;
  if (!accepted && !verified) {
    if (proxies) throw writeError || new ApiError('切换未生效，请重新选择');
    return {
      status: 'uncertain',
      message: '切换结果待核验，请刷新后再操作',
      groupName,
      targetName: memberName,
      write: 'unknown',
    };
  }
  const result: SwitchResult = {
    status: verified ? 'success' : 'uncertain',
    write: verified ? 'verified' : 'accepted',
    groupName,
    targetName: memberName,
    proxies,
    message: verified ? '已切换，自动清理已关闭' : '切换已被接受，当前选择待刷新核验',
  };
  if (!context.settings.autoClearConnections) return result;
  return cleanSwitch(result, context);
}
async function cleanSwitch(result: SwitchResult, context: RequestContext): Promise<SwitchResult> {
  const verified = result.write === 'verified';
  try {
    const cleanup = await closeAffectedConnections(result.groupName, context);
    result.cleanup = cleanup;
    result.cleanupPending = false;
    if (verified) {
      result.status = cleanup.failedIds.length || cleanup.unknown ? 'partial' : 'success';
      result.message = cleanup.failedIds.length
        ? `已切换，已处理 ${cleanup.processed} 条连接，${cleanup.failedIds.length} 条待重试`
        : `已切换，已处理 ${cleanup.processed} 条连接${cleanup.unknown ? '，部分连接链路无法判断' : ''}`;
    }
  } catch (error) {
    result.status = verified ? 'partial' : 'uncertain';
    result.cleanupPending = true;
    result.message = `已接受切换，尚未清理连接。${formatError(error)}`;
  }
  return result;
}

export async function verifySwitch(
  previous: SwitchResult,
  proxies: Proxies,
  context: RequestContext,
): Promise<SwitchResult> {
  const matched = proxies[previous.groupName]?.now === previous.targetName;
  const result = { ...previous, proxies };
  if (!matched) {
    result.status = 'partial';
    result.cleanupPending = false;
    result.message = '已刷新当前选择，与此前目标不同';
    return result;
  }
  result.write = 'verified';
  result.status = 'success';
  result.message = '已核实当前选择';
  if (previous.write === 'unknown' && context.settings.autoClearConnections)
    return cleanSwitch(result, context);
  if (result.cleanupPending || result.cleanup?.failedIds.length || result.cleanup?.unknown) {
    result.status = 'partial';
    result.message = '已核实切换，连接清理尚未完成';
  }
  return result;
}
