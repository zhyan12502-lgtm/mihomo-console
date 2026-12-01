import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

const vault = registerPlugin<{
  read(): Promise<{ value?: string }>;
  write(options: { value: string }): Promise<void>;
}>('ControllerVault');
const mirror = new Map<string, string>();
const keys = new Set(['apiBase', 'testUrl', 'autoClearConnections', 'haptics', 'rememberSecret']);
const owned = (key: string) => keys.has(key) || /^mihomo\.(scenes|health)\./.test(key);
export const native = () => Capacitor.isNativePlatform();
export const nativeBase = 'http://127.0.0.1:9090';
let credential: { owner: string; secret: string } | undefined;
let pending = Promise.resolve();

function queue(action: () => Promise<void>) {
  const result = pending.then(action);
  pending = result.catch(() => {});
  return result;
}
export function storageKeys(): string[] {
  if (native()) return [...mirror.keys()];
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter(owned);
}
export function readItem(key: string) {
  return native() ? (mirror.get(key) ?? null) : localStorage.getItem(key);
}
export function writeItem(key: string, value: string): Promise<void> {
  if (!native()) {
    localStorage.setItem(key, value);
    return Promise.resolve();
  }
  mirror.set(key, value);
  return queue(() => Preferences.set({ key, value }));
}

export async function hydrateStorage() {
  credential = undefined;
  if (!native()) {
    // Legacy releases persisted credentials unconditionally. Require explicit opt-in.
    try {
      if (localStorage.getItem('rememberSecret') !== 'true') {
        localStorage.removeItem('secret');
        localStorage.removeItem('secretController');
      }
    } catch {
      // A browser with storage disabled can still display the console and its connection settings.
    }
    return;
  }
  await pending;
  mirror.clear();
  const persisted = (await Preferences.keys()).keys;
  for (const key of persisted.filter(owned)) {
    const { value } = await Preferences.get({ key });
    if (value !== null) mirror.set(key, value);
  }
  for (const key of Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)) {
    if (!owned(key)) continue;
    if (!mirror.has(key)) await writeItem(key, localStorage.getItem(key)!);
    localStorage.removeItem(key);
  }
  for (const key of ['secret', 'secretController']) {
    localStorage.removeItem(key);
    if (persisted.includes(key)) await Preferences.remove({ key });
  }
  const base = mirror.get('apiBase');
  if (base && !/^https?:\/\//i.test(base)) {
    await vault.write({ value: '' });
    await writeItem('rememberSecret', 'false');
    await writeItem('apiBase', nativeBase);
  } else if (mirror.get('rememberSecret') === 'true') {
    const { value } = await vault.read();
    if (value) {
      const record = JSON.parse(value);
      if (typeof record.owner === 'string' && typeof record.secret === 'string')
        credential = record;
    }
  }
}
export function readCredential(owner: string) {
  if (credential?.owner === owner) return credential.secret;
  if (!native() && readItem('rememberSecret') === 'true' && readItem('secretController') === owner)
    return readItem('secret') || '';
  return '';
}
export function writeCredential(owner: string, secret: string, remember: boolean) {
  credential = { owner, secret };
  if (native()) {
    const value = remember && secret ? JSON.stringify(credential) : '';
    return queue(() => vault.write({ value }));
  }
  localStorage.removeItem('secret');
  localStorage.removeItem('secretController');
  if (remember && secret) {
    localStorage.setItem('secretController', owner);
    localStorage.setItem('secret', secret);
  }
  return Promise.resolve();
}
