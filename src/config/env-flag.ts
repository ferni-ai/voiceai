/**
 * One way to read an on/off env flag.
 *
 * The code base grew two vocabularies for "on" (`=== 'true'` in older code,
 * `=== 'on'` in newer code) plus half a dozen private parse helpers, so a value
 * written in the wrong vocabulary switched a flag off without a word. flagOn
 * accepts both, ignores case and surrounding space, and falls back to the
 * flag's default from the manifest when the value is unset or unrecognised.
 * The vocabulary itself lives in env-flag-value.ts.
 *
 * The name must be in FLAG_MANIFEST (flag-manifest.ts), so the compiler refuses
 * a flag nobody has registered, and the manifest test refuses an env flag read
 * any other way that the manifest doesn't list.
 *
 * @module config/env-flag
 */
import { type Env, flagValueOn, parseFlagValue } from './env-flag-value.js';
import { FLAG_MANIFEST, type FlagName } from './flag-manifest.js';

export type { Env } from './env-flag-value.js';

/**
 * True when the flag is on: `on`, `true`, `1` or `live`, any case. `off`,
 * `false` and `0` turn it off. Unset, empty or anything else gives the
 * manifest default, so a default-on kill switch stays on until it is
 * explicitly turned off.
 */
export function flagOn(name: FlagName, env: Env = process.env): boolean {
  return flagValueOn(env[name], FLAG_MANIFEST[name].default);
}

/**
 * True when the flag is set to something that is neither on nor off, so flagOn read it as the
 * manifest default. A caller warns on it: a value like `disabled` otherwise reads as the default
 * without a word. It never returns the value, so a warning can't log it.
 */
export function flagValueUnrecognised(name: FlagName, env: Env = process.env): boolean {
  return Boolean(env[name]?.trim()) && parseFlagValue(env[name]) === undefined;
}

/**
 * A flag with a shadow mode: `shadow` runs the check and logs it without acting;
 * anything else reads as flagOn does, so `on` and `off` work as usual.
 */
export function flagModeOf(name: FlagName, env: Env = process.env): 'off' | 'shadow' | 'on' {
  if (env[name]?.trim().toLowerCase() === 'shadow') return 'shadow';
  return flagOn(name, env) ? 'on' : 'off';
}
