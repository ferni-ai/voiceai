/**
 * Shared math and formatting helpers for N=1 personal analytics tools.
 */

const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const SECTION_DIVIDER = '═══════════════════════════════════';

export type AnalyticsToolResult = string | { success: false; error: string };

export function toolFailure(error: string): { success: false; error: string } {
  return { success: false, error };
}

export function calculateCorrelation(x: readonly number[], y: readonly number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) return 0;

  let xSum = 0;
  let ySum = 0;
  for (let i = 0; i < n; i += 1) {
    xSum += x.at(i) ?? 0;
    ySum += y.at(i) ?? 0;
  }
  const xMean = xSum / n;
  const yMean = ySum / n;

  let numerator = 0;
  let xDenom = 0;
  let yDenom = 0;
  for (let i = 0; i < n; i += 1) {
    const xDiff = (x.at(i) ?? 0) - xMean;
    const yDiff = (y.at(i) ?? 0) - yMean;
    numerator += xDiff * yDiff;
    xDenom += xDiff * xDiff;
    yDenom += yDiff * yDiff;
  }

  const denominator = Math.sqrt(xDenom * yDenom);
  return denominator === 0 ? 0 : numerator / denominator;
}

export function getDayName(dayIndex: number): string {
  return DAY_NAMES.at(dayIndex) ?? 'Sunday';
}
