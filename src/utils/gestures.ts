export const SHEET_CLOSE_DISTANCE = 96;
export function dampedDistance(distance: number): number {
  const positive = Math.max(0, distance);
  return positive <= 96 ? positive * 0.75 : 72 + (positive - 96) * 0.35;
}
export function shouldCloseSheet(distance: number, velocity: number): boolean {
  return distance > SHEET_CLOSE_DISTANCE || (distance >= 24 && velocity >= 0.65);
}
export function shouldRefresh(distance: number): boolean {
  return distance >= 88;
}
