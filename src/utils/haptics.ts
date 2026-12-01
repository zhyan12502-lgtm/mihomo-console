import { readItem } from '../utils/storage';
const durations = { switch: 12, scene: 18, danger: 25 } as const;
export function haptic(kind: keyof typeof durations, enabled?: boolean): void {
  try {
    const active = enabled ?? readItem('haptics') !== 'false';
    if (active && typeof navigator !== 'undefined') navigator.vibrate?.(durations[kind]);
  } catch {
    /* 不支持振动、权限受限或禁用存储时不影响业务操作。 */
  }
}
