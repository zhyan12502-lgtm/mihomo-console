import { controllerKey } from '../api/paths';
import {
  native,
  nativeBase,
  readCredential,
  readItem,
  writeCredential,
  writeItem,
} from '../utils/storage';
import type { Settings } from '../domain/types';

export const DEFAULT_SETTINGS: Settings = {
  apiBase: native() ? nativeBase : '/mihomo',
  rememberSecret: false,
  secret: '',
  testUrl: 'https://www.gstatic.com/generate_204',
  autoClearConnections: true,
  haptics: true,
};
export function readSettings(): Settings {
  try {
    const saved = readItem('apiBase');
    const apiBase =
      native() && !/^https?:\/\//i.test(saved || '')
        ? nativeBase
        : saved || DEFAULT_SETTINGS.apiBase;
    const owner = controllerKey(apiBase);
    return {
      apiBase,
      secret: readCredential(owner),
      rememberSecret: readItem('rememberSecret') === 'true',
      testUrl: readItem('testUrl') || DEFAULT_SETTINGS.testUrl,
      autoClearConnections: readItem('autoClearConnections') !== 'false',
      haptics: readItem('haptics') !== 'false',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export async function saveSettings(settings: Settings): Promise<void> {
  const { secret, rememberSecret = false, ...values } = settings;
  const owner = controllerKey(settings.apiBase);
  await Promise.all([
    writeCredential(owner, secret, rememberSecret),
    ...Object.entries({ ...values, rememberSecret }).map(([key, value]) =>
      writeItem(key, String(value)),
    ),
  ]);
}
export function validateSettings(settings: Settings): string | undefined {
  try {
    controllerKey(settings.apiBase);
    if (native()) {
      const url = new URL(settings.apiBase);
      if (url.pathname !== '/') return 'Android 需要控制器 origin 地址，不包含路径';
      if (url.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(url.hostname))
        return 'Android 仅允许本机回环控制器使用 HTTP，其他地址请使用 HTTPS';
    }
  } catch {
    return 'API Base 应为同源绝对路径或完整 http(s) 地址，不含凭据、查询或片段';
  }
  try {
    if (!['http:', 'https:'].includes(new URL(settings.testUrl).protocol)) throw new Error();
  } catch {
    return '测速 URL 应为完整的 http(s) 地址';
  }
  return undefined;
}
