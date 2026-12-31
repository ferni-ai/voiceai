export const DEFAULT_CAP_USD: 500;
export const OVER_PACE_EXIT: 3;
/** Exit code for this process's env: 0 go, OVER_PACE_EXIT stop. */
export function main(
  env?: Record<string, string | undefined>,
  now?: Date,
  read?: (table: string, now: Date) => number
): number;
