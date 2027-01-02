/**
 * CRISIS_HELD_LINES_REPLAY (off): what a memory writer needs to save again the lines it dropped
 * while a provisional crisis memory hold held the call (CRISIS_TIMEOUT_HOLD_RELEASE,
 * utils/crisis-memory-hold.ts), once that hold lifts.
 *
 * - onCrisisHoldLifted: the hold lifted. The listener gets clearForReplay, which clears one
 *   dropped line for saving: true only when the patterns find nothing in it and either every
 *   finished classifier read of those words was a clean none (turnReadLow), or, for a line whose
 *   read gave no verdict and that holds no risk words (needsPlainRead), a fresh read of it now
 *   comes back none. A crisis verdict on a fresh read notes risk, which holds the call for good.
 *   A timeout, an error, the classifier switched off or anything higher answers false.
 * - onCrisisHoldStands: a provisional or lifted hold stands again (a real crisis read, a pattern,
 *   a confirmed read). Drop every kept line at once. A lifted hold held again by another read
 *   with no verdict is provisional again: nothing is heard, and its lines wait for the next lift.
 * - settleCrisisHoldAtEnd: the call ends with its hold already due (three clean reads), so no
 *   later read starts to lift it: it lifts now, before teardown. A hold not yet due stays held,
 *   and its lines stay unsaved.
 *
 * Flag off: no listener hears anything and nothing lifts at call end, as on main. Only in-call
 * memory is affected: replies, call risk, 988, the gate and the after-call tasks are unchanged.
 * Nothing here logs or keeps caller words.
 *
 * @module services/safety/crisis-hold-lift
 */
import { flagOn } from '../../config/env-flag.js';
import { onCrisisHoldChange } from '../../utils/crisis-hold-change.js';
import { liftDueHoldAtEnd } from '../../utils/crisis-memory-hold.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { noteCrisisRisk, turnReadLow } from './crisis-call-risk.js';
import {
  classifyCrisis,
  crisisClassifierPrompt,
  resolveCrisisClassifierMode,
  resolveCrisisClassifierTimeoutMs,
  type CrisisClassifierInput,
  type CrisisGenerateFn,
} from './crisis-classifier.js';
import { createGeminiCrisisGenerate } from './crisis-classifier-gemini.js';
import { needsPlainRead } from './crisis-easing-rules.js';
import { detectCrisis, guardFromDetection } from './crisis-guard.js';
import { crisisTurnKey } from '../../utils/crisis-memory-hold.js';

const log = createLogger({ module: 'crisis-hold-lift' });

type Env = Readonly<Record<string, string | undefined>>;
/** The settings, and the model a fresh read uses (the classifier's default when left out). */
interface LiftOptions {
  env?: Env;
  generate?: CrisisGenerateFn;
}

const on = (env: Env): boolean => flagOn('CRISIS_HELD_LINES_REPLAY', env);

/** Clears one dropped line (the caller's words, with the lines before it) for saving again. */
export type ClearForReplay = (line: CrisisClassifierInput) => Promise<boolean>;

/** Hear each lift of a provisional hold. Returns the unsubscribe. */
export function onCrisisHoldLifted(
  listener: (sessionId: string, clearForReplay: ClearForReplay) => void,
  { env = process.env, generate }: LiftOptions = {}
): () => void {
  return onCrisisHoldChange((event) => {
    if (event.change !== 'lifted' || !on(env)) return;
    const { sessionId, unread } = event;
    const read = { call: sessionId, env, generate };
    listener(sessionId, (line) => clearLine(read, line, unread(line.latest)));
  });
}

/** Hear each time a provisional or lifted hold stands again. Returns the unsubscribe. */
export function onCrisisHoldStands(
  listener: (sessionId: string) => void,
  { env = process.env }: LiftOptions = {}
): () => void {
  return onCrisisHoldChange((event) => {
    if (event.change === 'stands' && on(env)) listener(event.sessionId);
  });
}

/** At call end, before teardown: a hold already due lifts now. */
export function settleCrisisHoldAtEnd(sessionId: string | undefined, env: Env = process.env): void {
  if (sessionId && on(env)) liftDueHoldAtEnd(sessionId);
}

let defaultGenerate: CrisisGenerateFn | null = null;

async function clearLine(
  { call, env, generate }: { call: string; env: Env; generate?: CrisisGenerateFn },
  line: CrisisClassifierInput,
  unread: boolean
): Promise<boolean> {
  const patterns = detectCrisis(line.latest);
  if (patterns.isCrisis || guardFromDetection(patterns).shouldBlock) return false;
  if (!unread) return turnReadLow(call, line.latest);
  // Risk words in it: one fresh read never clears it (the pipeline would read it twice).
  const settings = { ...env };
  if (needsPlainRead(line.latest, settings)) return false;
  if (resolveCrisisClassifierMode(settings) === 'off') return false;
  try {
    // Its own read, never a cached one: the cached read of these words is the one that timed out.
    const model = generate ?? (defaultGenerate ??= createGeminiCrisisGenerate());
    const waitMs = resolveCrisisClassifierTimeoutMs(settings);
    const prompt = crisisClassifierPrompt(settings);
    const verdict = await classifyCrisis(line, model, waitMs, prompt);
    // A crisis read now is risk on the call: it holds the call for good.
    if (verdict && verdict.risk !== 'none')
      noteCrisisRisk(call, Date.now(), crisisTurnKey(line.latest));
    return verdict?.risk === 'none';
  } catch (error) {
    log.warn(errorFields(error), 'Held line not cleared: the fresh read failed'); // never the words
    return false; // a read that throws clears nothing (fail closed)
  }
}
