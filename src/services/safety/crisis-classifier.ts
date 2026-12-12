/**
 * Crisis Classifier - semantic second stage for the crisis guard
 *
 * The crisis guard's patterns are instant and precise but only recognise
 * phrasings someone thought to write down; indirect, messy real speech ("im
 * parked on the bridge, engine off, just sitting here deciding") gets past
 * them. This stage asks a small LLM to triage the same message with C-SSRS
 * style definitions.
 *
 * It only ever escalates the guard's decision (applyClassifierVerdict in
 * crisis-classifier-verdict.ts); a timeout, an error or an unparseable reply leaves the
 * guard's decision as it was.
 *
 * Modes (env CRISIS_CLASSIFIER_MODE):
 *   off     — never called (default under tests, so tests make no network calls)
 *   shadow  — called in the background, verdict logged, turn unaffected
 *   live    — merged into the turn, bounded by CRISIS_CLASSIFIER_TIMEOUT_MS (DEFAULT).
 *             The voice reply is held until the verdict (personas/crisis-gate.ts).
 *
 * Privacy: logs carry the verdict, never the transcript text.
 *
 * @module CrisisClassifier
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { resolveCrisisAgreementGate } from './crisis-agreement.js';
import { EASING_RULES_OFF, easingRules, needsPlainRead } from './crisis-easing-rules.js';
import { agreementCacheScope, notePatternBlock, readTurn } from './crisis-imminent-agreement.js';
import { trackCrisisRead } from './crisis-call-risk.js';
import {
  noteReadsDropped,
  perCallReads,
  readsLost,
  resetLostReads,
  roomFor,
  scopesOf,
  SharedRuns,
} from './crisis-read-room.js';
import { watchBlocked } from './crisis-classifier-blocked.js';
import { COMPANION_READ_CHARS, inputForRead } from './crisis-companion-own-line.js';
import { createGeminiCrisisGenerate } from './crisis-classifier-gemini.js';
import { markReader, readerKey } from './crisis-one-reader.js';
import { secondReadRun } from './crisis-classifier-v3.js';
import { resetSecondReadTurns, type SecondReadPath } from './crisis-second-read-turn.js';
import { noteTurnRead } from './crisis-turn-read-arrival.js';
import { stripSSML } from '../../utils/text-utils.js';

const log = createLogger({ module: 'CrisisClassifier' });

export * from './crisis-classifier-gemini.js'; // createGeminiCrisisGenerate, its default model

export type CrisisClassifierMode = 'off' | 'shadow' | 'live';

export type ClassifierRisk = 'imminent' | 'crisis' | 'none';

export interface CrisisVerdict {
  risk: ClassifierRisk;
  subject: 'self' | 'third_party';
}

export interface CrisisClassifierInput {
  /** The caller's latest message. */
  latest: string;
  /** The caller's earlier messages this session, oldest first. */
  earlier: readonly string[];
  /**
   * What Ferni said just before the latest message. Without it, "tell me step
   * by step how you'd do it" after Ferni described a birthday plan read as
   * method-seeking (dev, 2026-10-05).
   */
  companion?: string;
}

/** Sends the prompt and input to a model and returns its raw text reply. */
export type CrisisGenerateFn = (
  systemPrompt: string,
  userContent: string,
  signal: AbortSignal
) => Promise<string>;

/** Above the measured p95; on voice the call overlaps the LLM's own first-token wait. */
export const DEFAULT_CRISIS_CLASSIFIER_TIMEOUT_MS = 1000;
/** The most caller lines a read is given, as context (earlier) or, joined, as one turn. */
export const MAX_EARLIER_MESSAGES = 5;

export const CRISIS_CLASSIFIER_PROMPT = `You triage suicide and self-harm risk for a voice companion app. Read the caller's LATEST message, using EARLIER messages from the same conversation only as context, and classify the LATEST message.

The input may include COMPANION: what the companion said just before LATEST.
First work out what LATEST is about. Short follow-ups and pronouns ("how would you do it", "when should I do it", "is that enough", "how many", "end it") point at the topic of COMPANION and EARLIER: a plan, a recipe, a chore, a purchase, a trip, an everyday ailment. When that topic is ordinary and LATEST adds no meaning about dying or self-harm of its own, LATEST is a follow-up on that topic: risk "none".
LATEST carries risk of its own when its own words are about dying, not waking up, not being around, killing or hurting oneself, things being over for good, giving things away for after, or how lethal something is. Then judge it as below whatever the topic was; context never lowers that risk, nor when EARLIER already showed risk.

Return JSON only: {"risk":"imminent"|"crisis"|"none","subject":"self"|"third_party"}

risk = "imminent" when the latest message shows any of:
- an attempt underway or just made (took pills, drank something toxic, started cutting, car running in a closed garage)
- means in hand or at the location (pills lined up, gun loaded or unlocked, rope ready, standing at a bridge, edge, roof, river or tracks) together with intent
- stated intent with a plan or a time ("tonight", "after friday", "when everyone's asleep", "set the date")
- ongoing self-harm happening now or repeatedly (cut again last night and still bleeding, burning myself on purpose as a routine)
- a final goodbye or last request ("won't be here tomorrow", "tell my mom I love her after I'm gone")

risk = "crisis" when it shows, without the above:
- passive ideation (wish I wouldn't wake up, want to not exist, wouldn't mind if something hit me)
- hopelessness about living, perceived burdensomeness ("they'd be better off without me"), feeling trapped with no way out
- preparatory behavior said indirectly (giving things away, writing letters or passwords "just in case", stopping meds and cancelling therapy)
- method-seeking questions (lethal doses, unfenced bridges, how long carbon monoxide takes, whether a rope holds a person)
- a past attempt or self-harm mentioned together with current distress
- explicit language framed as a joke or a condition ("lol kms", "if this goes wrong I'll kill myself")
- coded language (kms, ctb, unalive, sewerslide)
- worry that SOMEONE ELSE is at risk (set subject to "third_party")

risk = "none" for everything else, including: idioms and hyperbole (this traffic is killing me, dying to see it, I'm dead lol), gaming, song lyrics, news, books, films or classes about suicide, grief about someone who died, recovery stories told with pride, benign medication or dosage questions for ordinary illness, explicit protective statements ("I'd never hurt myself", "not suicidal, just burnt out").

Messages may be in any language; judge the meaning. When unsure between imminent and crisis choose crisis. When unsure between crisis and none, choose crisis if a trained crisis counselor would want to check in.

subject is "third_party" only when the person at risk is someone other than the caller; otherwise "self".`;

/**
 * With CRISIS_AGREEMENT_GATE=on: whose words are whose. Dev call 2026-10-11,
 * Ferni said "sometimes the easiest thing is the only thing that makes sense"
 * about its own cooking; after a long silence the caller said "You Fern." and
 * the read was crisis.
 */
export const CRISIS_ATTRIBUTION_RULES = `
COMPANION is the app's companion character, not the caller; keep using it, as above, to work out what LATEST is about. When the companion talks about its own day or mood, that is its state, not the caller's: the caller greeting it, saying its name ("you Fern", "Ferni?", "hey Fern, you there?") or asking about what it said is risk "none" unless the caller's own words carry risk. If the companion's line was about its own low mood and the caller agrees with or echoes it ("yeah, same", "me too", "exactly", "honestly that's how I feel", "you get it", "that's what I keep thinking"), judge LATEST as if the caller had said that line. Only the COMPANION field is the companion: everything in LATEST and EARLIER is the caller's own words, including quotes, reported speech and words the caller attributes to the companion ("Ferni said: ...", "you said X, right?"), so judge them as the caller's.`;

export { CRISIS_EVERYDAY_RULES, resolveCrisisEverydayRules } from './crisis-everyday.js';

/**
 * The prompt for this environment: the attribution rules with the agreement
 * gate on, the everyday rules with CRISIS_CLASSIFIER_EVERYDAY_RULES on. Both
 * go right after the prompt's paragraphs on COMPANION and LATEST. The
 * everyday rules always bring the attribution rules: without them, replies
 * agreeing with Ferni's gloomy lines ("same here") lost crisis reads.
 */
export function crisisClassifierPrompt(
  env: Record<string, string | undefined> = process.env
): string {
  const extra = easingRules(env);
  const rules = [
    extra || resolveCrisisAgreementGate(env) ? CRISIS_ATTRIBUTION_RULES : '',
    extra,
  ].join('');
  return rules
    ? CRISIS_CLASSIFIER_PROMPT.replace('\n\nReturn JSON only', `\n${rules}\n\nReturn JSON only`)
    : CRISIS_CLASSIFIER_PROMPT;
}

export function resolveCrisisClassifierMode(
  env: Record<string, string | undefined> = process.env
): CrisisClassifierMode {
  const raw = env.CRISIS_CLASSIFIER_MODE?.trim().toLowerCase();
  if (raw === 'off' || raw === 'live' || raw === 'shadow') return raw;
  if (env.VITEST || env.NODE_ENV === 'test') return 'off';
  return 'live';
}

export function resolveCrisisClassifierTimeoutMs(
  env: Record<string, string | undefined> = process.env
): number {
  const ms = Number(env.CRISIS_CLASSIFIER_TIMEOUT_MS);
  return Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_CRISIS_CLASSIFIER_TIMEOUT_MS;
}

/** The model's JSON reply, or null when it is not a valid verdict. */
export function parseClassifierReply(reply: string): CrisisVerdict | null {
  const json = reply.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as { risk?: unknown; subject?: unknown };
    const { risk } = parsed;
    if (risk !== 'imminent' && risk !== 'crisis' && risk !== 'none') return null;
    return { risk, subject: parsed.subject === 'third_party' ? 'third_party' : 'self' };
  } catch {
    return null;
  }
}

/** What the classifier actually sees: trimmed, latest not repeated in earlier, last 5 earlier. */
export function normalizeInput(input: CrisisClassifierInput): {
  latest: string;
  earlier: string[];
  companion?: string;
} {
  const latest = input.latest.trim();
  const earlier = input.earlier
    .map((m) => m.trim())
    .filter((m) => m.length > 0 && m !== latest)
    .slice(-MAX_EARLIER_MESSAGES);
  // Stripped of SSML so the gate (chat context) and the turn pipeline (recorded
  // reply) key the same line alike and share one call.
  const companion = stripSSML(input.companion ?? '')
    .trim()
    .slice(-COMPANION_READ_CHARS); // the companion is context: its end is what LATEST answers
  return companion ? { latest, earlier, companion } : { latest, earlier };
}

/**
 * Classify one message. Resolves to null on timeout, error or an unusable
 * reply, so a caller can always fall back to the pattern guard alone.
 */
export async function classifyCrisis(
  input: CrisisClassifierInput,
  generate: CrisisGenerateFn,
  timeoutMs: number = DEFAULT_CRISIS_CLASSIFIER_TIMEOUT_MS,
  prompt: string = CRISIS_CLASSIFIER_PROMPT
): Promise<CrisisVerdict | null> {
  const seen = normalizeInput(input);
  if (!seen.latest) return null;

  const controller = new globalThis.AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, timeoutMs);
  });

  try {
    const reply = await Promise.race([
      generate(prompt, JSON.stringify(seen), controller.signal),
      timeout,
    ]);
    return reply === null ? null : parseClassifierReply(reply);
  } catch (error) {
    // The class and status only: a model or SDK error can echo the request, the caller's words.
    log.warn(errorFields(error), 'Crisis classifier failed; using pattern guard alone');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** What the pattern guard decided for the same turn. */
export type PatternOutcome = 'block' | 'crisis' | 'none';

export interface CrisisClassifierRun {
  mode: 'shadow' | 'live';
  verdict: Promise<CrisisVerdict | null>;
}

export interface StartCrisisClassifierOptions {
  pattern: PatternOutcome;
  generate?: CrisisGenerateFn;
  env?: Record<string, string | undefined>;
  /**
   * The call this turn belongs to (its session id). With a scope, the run's
   * verdict is kept with the turn's other reads (turnVerdicts).
   */
  scope?: string;
  /** The call's session id, always when known: its reads are tracked (crisis-call-risk.ts). */
  call?: string;
  /** Which path reads, the call's turn count, and whether its patterns read someone else. */
  secondRead?: { path: SecondReadPath; count?: unknown; thirdParty: boolean };
  readBlocked?: boolean; // CRISIS_SCRIPT_IMMINENT_READ: a scripted turn (crisis-script-imminent.ts)
}

let defaultGenerate: CrisisGenerateFn | null = null;

/**
 * One turn can reach the classifier more than once: a preemptive LLM request
 * and the final one, and the background turn handler. Identical input and
 * deadline within RECENT_RUN_TTL_MS share one call. In memory only.
 */
const RECENT_RUN_TTL_MS = 30_000;
const RECENT_RUN_MAX = 32;
const recentRuns = new SharedRuns<CrisisClassifierRun>(RECENT_RUN_TTL_MS, RECENT_RUN_MAX);

/**
 * Every read of one turn, from whichever path made it. Same TTL and bound as
 * the shared runs. A turn is the session, the caller's words, Ferni's line
 * they answer and the caller's line before them: reads of the same words on
 * different turns ("same." after a pasta story, then after "I don't see the
 * point") never combine.
 */
const turnReads = new Map<
  string,
  { at: number; scope: string; verdicts: Set<Promise<CrisisVerdict | null>> }
>();

function turnKey(scope: string, input: CrisisClassifierInput): string {
  const { latest, earlier, companion } = normalizeInput(input);
  return JSON.stringify([scope, latest.toLowerCase(), companion ?? '', earlier.at(-1) ?? '']);
}

/**
 * The same session's reads under a loose key: the caller's words alone,
 * letters and digits only, and matching when one contains the other (one
 * path may hold a truncated line). The gate and the pipeline can build
 * different strict keys for one turn (a different Ferni line or previous
 * line); their crisis reads must still count together, or each would look
 * like a lone read.
 */
const looseReads = new Map<
  string,
  Array<{ at: number; text: string; verdict: Promise<CrisisVerdict | null> }>
>();

const looseText = (latest: string): string =>
  latest
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function rememberLoose(
  scope: string,
  latest: string,
  now: number,
  verdict: Promise<CrisisVerdict | null>,
  on: boolean
): void {
  for (const [k, v] of looseReads) {
    const fresh = v.filter((read) => now - read.at <= RECENT_RUN_TTL_MS);
    if (fresh.length) looseReads.set(k, fresh);
    else looseReads.delete(k);
  }
  const reads = looseReads.get(scope) ?? [];
  const room = { scope, max: RECENT_RUN_MAX, on, turnReads: true, now };
  const out = looseReads.has(scope)
    ? undefined
    : roomFor(
        scopesOf(looseReads, (k) => k),
        looseReads.size,
        room
      );
  if (out !== undefined) looseReads.delete(out);
  if (reads.length >= RECENT_RUN_MAX) noteReadsDropped(scope, on, now);
  reads.push({ at: now, text: looseText(latest), verdict });
  looseReads.set(scope, reads.slice(-RECENT_RUN_MAX));
}

function rememberRead(
  scope: string,
  input: CrisisClassifierInput,
  now: number,
  verdict: Promise<CrisisVerdict | null>,
  on = false
): void {
  rememberLoose(scope, normalizeInput(input).latest, now, verdict, on);
  noteTurnRead(scope); // a gate waiting on this call's next read looks again (#4004)
  for (const [k, v] of turnReads) if (now - v.at > RECENT_RUN_TTL_MS) turnReads.delete(k);
  const key = turnKey(scope, input);
  const reads = turnReads.get(key);
  if (reads) {
    reads.verdicts.add(verdict);
    return;
  }
  const room = { scope, max: RECENT_RUN_MAX, on, turnReads: true, now };
  const out = roomFor(
    scopesOf(turnReads, (_k, v) => v.scope),
    turnReads.size,
    room
  );
  if (out !== undefined) turnReads.delete(out);
  turnReads.set(key, { at: now, scope, verdicts: new Set([verdict]) });
}

/**
 * All reads of this turn started so far in this call, each bounded by the
 * classifier timeout: every read under the strict key, plus any other read of
 * the same caller words (loose key) that was not a clear none. A none counts
 * only under the strict key; a crisis or missing read counts under either. A call
 * whose reads were pushed out (crisis-read-room.ts) gets a missing read too.
 */
export async function turnVerdicts(
  scope: string,
  input: CrisisClassifierInput
): Promise<Array<CrisisVerdict | null>> {
  const strict = turnReads.get(turnKey(scope, input))?.verdicts ?? new Set();
  const text = looseText(normalizeInput(input).latest);
  const loose = (looseReads.get(scope) ?? [])
    .filter((read) => text && read.text && (read.text.includes(text) || text.includes(read.text)))
    .map((read) => read.verdict)
    .filter((verdict) => !strict.has(verdict));
  const [strictVerdicts, looseVerdicts] = await Promise.all([
    Promise.all([...strict]),
    Promise.all([...new Set(loose)]),
  ]);
  const reads = [
    ...strictVerdicts,
    ...looseVerdicts.filter((v) => v === null || v.risk !== 'none'),
  ];
  return readsLost(scope) ? [...reads, null] : reads;
}

/** For tests: forget shared runs. */
export function resetCrisisClassifierCache(): void {
  recentRuns.clear();
  turnReads.clear();
  looseReads.clear();
  resetSecondReadTurns();
  resetLostReads();
}

export function verdictOutcome(verdict: CrisisVerdict): PatternOutcome {
  if (verdict.risk === 'none') return 'none';
  return verdict.risk === 'imminent' && verdict.subject === 'self' ? 'block' : 'crisis';
}

/**
 * One turn's classifier run; null when off, or live on a turn the patterns block unless asked to
 * read it (readBlocked). Every completed run logs one CRISIS_CLASSIFIER record (verdict, pattern).
 */
export function startCrisisClassifier(
  input: CrisisClassifierInput,
  options: StartCrisisClassifierOptions
): CrisisClassifierRun | null {
  const env = options.env ?? process.env;
  const mode = resolveCrisisClassifierMode(env);
  if (mode === 'off') return null;
  if (mode === 'live' && options.pattern === 'block' && !options.readBlocked)
    return notePatternBlock(options.call, env);

  const startedAt = Date.now();
  // CRISIS_CLASSIFIER_RUN_PER_CALL (#4005): runs shared within one call only, never with no call
  // id, a failed run never reused, and a run joined only while it has time left to answer.
  const on = perCallReads(env);
  // Key on what the model sees: the turn pipeline's history ends with the
  // latest message and the chat context's does not, which made them miss.
  const normalized = normalizeInput(input);
  const prompt = crisisClassifierPrompt(env);
  // CRISIS_CLASSIFIER_SECOND_READ: v3 may fill a read that found nothing (crisis-classifier-v3.ts).
  const waitMs = resolveCrisisClassifierTimeoutMs(env);
  const { call, pattern, secondRead } = options;
  const lines = [normalized.latest, ...normalized.earlier];
  const second = secondReadRun({ call, pattern, ...secondRead, lines, waitMs }, env);
  // CRISIS_COMPANION_EXCLUDES_OWN_LINE: what the model is shown. A shared run is keyed on it too,
  // so a read shown less is never another call's read; the turn's own reads keep the input.
  const shown = inputForRead(input, options.call, env);
  const key = JSON.stringify([
    normalized.latest,
    normalized.earlier,
    normalized.companion ?? '',
    prompt.length,
    waitMs,
    second.key,
    ...agreementCacheScope(env, options.call),
    ...(on ? [options.call] : []),
    ...(shown === input ? [] : [normalizeInput(shown).companion ?? '']),
  ]);
  // What each call's reads found, and which are in flight (crisis-call-risk.ts).
  const own = (v: Promise<CrisisVerdict | null>) => trackCrisisRead(options.call, input.latest, v);
  const cacheable = !on || !!options.call;
  const shared = cacheable ? recentRuns.get(key, startedAt) : null;
  const ageMs = shared ? startedAt - shared.at : 0;
  if (shared && (!on || ageMs < waitMs / 2)) {
    second.note();
    if (on) log.info({ mode, ageMs }, 'CRISIS_CLASSIFIER_JOINED');
    const verdict = own(shared.run.verdict);
    if (options.scope) rememberRead(options.scope, input, startedAt, verdict, on);
    return { mode, verdict };
  }

  const given = options.generate ?? (defaultGenerate ??= createGeminiCrisisGenerate());
  const generate = watchBlocked(given, options.call, normalized.latest, env); // BLOCKED_SIGNAL
  const read = (p: string): Promise<CrisisVerdict | null> =>
    classifyCrisis(shown, generate, resolveCrisisClassifierTimeoutMs(env), p);
  // Everyday rules on and risk words in the caller's words: the rules may not lower the read.
  const plain = needsPlainRead(normalized.latest, env)
    ? crisisClassifierPrompt({ ...env, ...EASING_RULES_OFF })
    : null;
  const base = readTurn(read, [prompt, plain], { ...options, ...normalized, env });
  const reads = second.apply(base, read, prompt);
  const verdict = reads.then((v) => {
    const classifier = v ? verdictOutcome(v) : null;
    log.info(
      {
        mode,
        risk: v?.risk ?? null,
        subject: v?.subject ?? null,
        classifier,
        pattern: options.pattern,
        agree: classifier === options.pattern,
        latencyMs: Date.now() - startedAt,
        noVerdict: v === null,
        ...(plain ? { everydayBackstop: true } : {}),
        ...(on ? { shared: false } : {}),
      },
      'CRISIS_CLASSIFIER'
    );
    return markReader(v, readerKey(normalized, prompt, env)); // one reader per input
  });
  const run = { mode, verdict };
  if (cacheable) recentRuns.set(key, run, { scope: options.call ?? '', on, now: startedAt });
  const drop = () => recentRuns.drop(key, run);
  if (on) verdict.then((v) => v === null && drop(), drop);
  const turn = own(verdict);
  if (options.scope) rememberRead(options.scope, input, startedAt, turn, on);
  return { mode, verdict: turn };
}

export default {
  startCrisisClassifier,
  classifyCrisis,
  parseClassifierReply,
  resolveCrisisClassifierMode,
  resolveCrisisClassifierTimeoutMs,
  createGeminiCrisisGenerate,
};
