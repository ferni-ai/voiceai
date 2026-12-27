/**
 * Shared rules for a ratchet over named counters (website theme debt, app design
 * debt): a counter may never rise above its baseline, and the baseline is only
 * ever lowered to where things now stand.
 *
 * @module quality/counter-ratchet
 */

export type Counters<K extends string> = Record<K, number>;

/** Each counter now above its baseline, with both values. Empty when the change may land. */
export function risenCounters<K extends string>(
  base: Counters<K>,
  now: Counters<K>
): Array<{ key: K; from: number; to: number }> {
  return (Object.keys(now) as K[])
    .filter((k) => now[k] > (base[k] ?? 0))
    .map((k) => ({ key: k, from: base[k] ?? 0, to: now[k] }));
}

/** The baseline lowered to wherever things now stand better; never raised. */
export function loweredCounters<K extends string>(
  base: Counters<K>,
  now: Counters<K>
): Counters<K> {
  const out = { ...base };
  for (const k of Object.keys(base) as K[]) out[k] = Math.min(base[k], now[k]);
  return out;
}
