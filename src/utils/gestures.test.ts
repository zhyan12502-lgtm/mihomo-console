import { describe, expect, it, vi, afterEach } from 'vitest';
import { dampedDistance, shouldCloseSheet, shouldRefresh } from './gestures';
import { haptic } from './haptics';
afterEach(() => vi.unstubAllGlobals());
describe('拖拽关闭与刷新边界', () => {
  it('超过96px关闭，快速下滑至少24px；回弹不误关', () => {
    expect(shouldCloseSheet(97, 0)).toBe(true);
    expect(shouldCloseSheet(96, 0)).toBe(false);
    expect(shouldCloseSheet(24, 0.65)).toBe(true);
    expect(shouldCloseSheet(23, 3)).toBe(false);
    expect(shouldCloseSheet(30, 0.64)).toBe(false);
    expect(shouldCloseSheet(-50, 2)).toBe(false);
    expect(shouldCloseSheet(60, -1)).toBe(false);
  });
  it('阻尼单调、负位移归零、刷新阈值88px', () => {
    expect(dampedDistance(-10)).toBe(0);
    expect(dampedDistance(96)).toBe(72);
    expect(dampedDistance(200)).toBeGreaterThan(72);
    expect(dampedDistance(200)).toBeLessThan(200);
    expect(shouldRefresh(87)).toBe(false);
    expect(shouldRefresh(88)).toBe(true);
  });
  it('触觉时长、开关与不支持时容错', () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    haptic('switch', true);
    haptic('scene', true);
    haptic('danger', true);
    haptic('danger', false);
    expect(vibrate.mock.calls.map(([ms]) => ms)).toEqual([12, 18, 25]);
    vi.stubGlobal('navigator', {});
    expect(() => haptic('switch', true)).not.toThrow();
  });
});
