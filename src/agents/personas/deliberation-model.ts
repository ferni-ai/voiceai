/**
 * Which model the in-call deliberator thinks on, and how hard (personas/deliberation.ts).
 *
 * The live reply runs Gemini 3.5 Flash at MINIMAL thinking so the first word stays near a
 * second; the deliberator runs beside the call and no reply waits for it, so it can think
 * far harder. DELIBERATION_DEEP=on (off by default) moves it to a reasoning model at thinking
 * HIGH, with output room for those thoughts (thinking counts against maxOutputTokens).
 *
 * Off, the call is exactly as before: DELIBERATION_MODEL (default gemini-3.5-flash) at LOW on
 * Gemini 3.x, or DELIBERATION_THINKING_BUDGET (default 1024) on 2.5. On 3.x that budget only
 * sizes maxOutputTokens: Gemini 3 takes a level and ignores a budget.
 *
 * A reasoning model at HIGH often takes longer than the deliberator's 15s abort, so on the deep
 * path the abort waits DELIBERATION_DEEP_TIMEOUT_MS (default 45s) instead; off it stays 15s.
 *
 * @module agents/personas/deliberation-model
 */
import { flagOn } from '../../config/env-flag.js';

type Env = Record<string, string | undefined>;

export interface DeliberationModel {
  model: string;
  thinkingConfig: { thinkingBudget: number } | { thinkingLevel: string };
  maxOutputTokens: number;
}

const LEVELS = new Set(['LOW', 'MEDIUM', 'HIGH']);
const DEEP_MODEL = 'gemini-3.1-pro-preview';
const DEEP_MAX_TOKENS = 8192;
/** The deep cap's floor: the off path's 1024 thinking plus 300 for the answer. */
const DEEP_MIN_TOKENS = 1324;
const TIMEOUT_MS = 15_000;
const DEEP_TIMEOUT_MS = 45_000;

const isGemini25 = (model: string): boolean =>
  /^gemini-2\.5/.test(model.toLowerCase().replace(/^.*\//, ''));
const positive = (raw: string | undefined): number | null => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
};

/** The deliberator's model, thinking and output cap for this call. */
export function deliberationModel(env: Env = process.env): DeliberationModel {
  if (!flagOn('DELIBERATION_DEEP', env)) {
    const model = env.DELIBERATION_MODEL || 'gemini-3.5-flash';
    const thinkingBudget = Number(env.DELIBERATION_THINKING_BUDGET) || 1024;
    const thinkingConfig = isGemini25(model) ? { thinkingBudget } : { thinkingLevel: 'LOW' };
    return { model, thinkingConfig, maxOutputTokens: thinkingBudget + 300 };
  }
  const model = env.DELIBERATION_DEEP_MODEL || DEEP_MODEL;
  const cap = positive(env.DELIBERATION_DEEP_MAX_TOKENS) ?? DEEP_MAX_TOKENS;
  const maxOutputTokens = Math.max(DEEP_MIN_TOKENS, cap);
  if (isGemini25(model)) return { model, thinkingConfig: { thinkingBudget: maxOutputTokens - 300 }, maxOutputTokens }; // prettier-ignore
  const level = env.DELIBERATION_THINKING_LEVEL?.trim().toUpperCase() ?? '';
  return { model, thinkingConfig: { thinkingLevel: LEVELS.has(level) ? level : 'HIGH' }, maxOutputTokens }; // prettier-ignore
}

/** How long one deliberation may run before it is aborted: 15s, or the deep path's longer wait. */
export function deliberationTimeoutMs(env: Env = process.env): number {
  if (!flagOn('DELIBERATION_DEEP', env)) return TIMEOUT_MS;
  return Math.max(TIMEOUT_MS, positive(env.DELIBERATION_DEEP_TIMEOUT_MS) ?? DEEP_TIMEOUT_MS);
}
