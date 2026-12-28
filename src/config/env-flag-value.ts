/**
 * How an env flag's value reads as on or off, with no imports.
 *
 * env-flag.ts reads every flag through this file, so there is one vocabulary for "on". A module
 * that must not load the flag manifest uses it directly: the manifest imports every flag file,
 * and the safe logger (error-text.ts) is imported by modules whose import graph is checked
 * (follow-through plan.test). Such a module passes the flag file's default, written in where a
 * layer may not import the flag file, with a test pinning the two equal.
 *
 * @module config/env-flag-value
 */

export type Env = Readonly<Record<string, string | undefined>>;

const ON = new Set(['on', 'true', '1', 'live']);
const OFF = new Set(['off', 'false', '0']);

/** true for on, true, 1 or live; false for off, false or 0 (any case, trimmed); else undefined. */
export function parseFlagValue(value: string | undefined): boolean | undefined {
  const v = value?.trim().toLowerCase();
  if (!v) return undefined;
  if (ON.has(v)) return true;
  if (OFF.has(v)) return false;
  return undefined;
}

/**
 * A flag's value read as flagOn reads it: the value when it is on or off, else the default,
 * else off.
 */
export function flagValueOn(value: string | undefined, defaultValue: string): boolean {
  return parseFlagValue(value) ?? parseFlagValue(defaultValue) ?? false;
}
