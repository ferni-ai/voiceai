/**
 * After a call, read what the caller said as a whole and keep the facts the
 * line-by-line extractor missed.
 *
 * The extractor reads one utterance at a time, and only after a regex gate
 * (fast-capture.ts) finds a name, a date or a topic in it. On real
 * calls (memory benchmark, 2026-10-11) that kept the fact a question needed
 * for 5 to 10 of 29 questions, though he had said it for 24. Of the misses,
 * most were a fact spread over several lines ("could you ring my brother?",
 * "his name is Milo", "it's uh 312 555 0188"), then lines the gate dropped,
 * then a line that names its subject only as "he" or "that". Showing the
 * extractor earlier lines (EXTRACTION_CONTEXT) still extracts per line.
 *
 * So once a call ends, its caller lines are read in a few overlapping
 * windows, each with one model call that joins what was said across lines,
 * reads through fillers and speech-to-text slips, and names people as they
 * were named. Facts already stored are listed so they aren't repeated, and
 * a fact whose document already exists is never overwritten. New facts go
 * to dynamic_facts like any other, so recall, supersession and forgetting
 * treat them the same.
 *
 * Off by default; FACT_SWEEP=on turns it on. With FACT_SUBJECT_GUARD on, the model reads the
 * AI friend's lines too, tagged, so it can tell whose friend or dog a name is, and is told whose
 * "you" is (fact-subject.ts). FACT_SWEEP_CALLER_SAID then drops the facts that only the friend
 * said, and reads a one-word answer (sweep-caller-said.ts).
 *
 * @module memory/dynamic/fact-sweep
 */
import { personFlagOn } from '../../config/person-flag.js';
import { rememberCallerTimeZone, userTimeZone } from '../../utils/caller-time-zone.js';
import { createLogger } from '../../utils/safe-logger.js';
import { factText } from '../domain/forgotten.js';
import { callMomentLine } from '../operations/call-moment.js';
import type { ForgottenCheck } from '../recall/forget-every-reader.js';
import { dualWriteFacts, mapDynamicFacts, type DualWriteDeps } from '../writer/facts-dual-write.js';
import type { ExtractedFact } from './deep-extraction-worker.js';
import { buildExtractionFirestoreWritePayloads, factDocId } from './extraction-firestore-docs.js';
import { isValidFact } from './extraction-vector-docs.js';
import { FACT_SUBJECT_RULE, type CallLine } from './fact-subject.js';
import { extractionValidity, type ValidityReader } from './fact-validity.js';
import { callerLinesWithAnswers, friendGuess } from './sweep-caller-said.js';

const log = createLogger({ module: 'fact-sweep' });

export function factSweepEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.FACT_SWEEP === 'on';
}

/** Lines per window and how far each moves on, so a fact across a boundary is read whole once. */
const WINDOW = 14;
const STRIDE = 11;
/** A long call is read in at most this many windows (its last lines are the freshest). */
const MAX_WINDOWS = 6;
/** Stored facts listed so the model doesn't repeat them; the prompt stays small. */
const MAX_KNOWN = 80;
const FACT_TYPES = new Set(['attribute', 'event', 'relationship', 'state', 'preference']);

export interface SweepWindow {
  /** Index of the window's first line among the caller's lines. */
  start: number;
  lines: string[];
}

/** Overlapping windows of the caller's lines; the last MAX_WINDOWS when the call is long. */
export function sweepWindows(lines: readonly string[]): SweepWindow[] {
  return windowsOver(lines.map((l) => l.trim()).filter((l) => l.split(/\s+/).length >= 2));
}

function windowsOver(kept: readonly string[]): SweepWindow[] {
  const out: SweepWindow[] = [];
  for (let start = 0; start < kept.length; start += STRIDE) {
    out.push({ start, lines: kept.slice(start, start + WINDOW) });
    if (start + WINDOW >= kept.length) break;
  }
  return out.slice(-MAX_WINDOWS);
}

/** Longest AI-friend line shown to the sweep: enough to tell who owns what, bounded. */
const MAX_FRIEND_CHARS = 300;
const readable = (line: string): boolean => line.trim().split(/\s+/).length >= 2;
/** One turn on one line, so a turn said over several lines is tagged whole. */
const oneLine = (text: string): string => text.trim().replace(/\s+/g, ' ');

/**
 * FACT_SUBJECT_GUARD on: the window's caller lines in call order, tagged by speaker, with the
 * AI friend's lines between them and the one just before (what the caller was answering).
 */
export function windowCall(
  window: SweepWindow,
  call: readonly CallLine[],
  /** Where the caller lines the windows were made from are in `call`. */
  at = call.flatMap((l, i) => (l.speaker === 'caller' && readable(l.text) ? [i] : []))
): string[] {
  const first = at[window.start] ?? 0;
  const last = at[window.start + window.lines.length - 1] ?? call.length - 1;
  const before = [first - 1, first - 2, first - 3].find((i) => call[i]?.speaker === 'persona');
  return call
    .slice(before ?? first, last + 1)
    .map((l) =>
      l.speaker === 'caller'
        ? `Caller: ${oneLine(l.text)}`
        : `AI friend: ${oneLine(l.text).slice(0, MAX_FRIEND_CHARS)}`
    );
}

const SPOKEN =
  'It has fillers, restarts and transcription slips, and one thing is often said over several lines ("could you ring my brother?" / "his name is Milo" / "it\'s uh 312 555 0188").';

/** `call` (FACT_SUBJECT_GUARD on): the window as windowCall tags it; without it, as on main. */
export function sweepPrompt(
  window: SweepWindow,
  known: readonly string[],
  moment: string,
  call?: readonly string[]
): string {
  return [
    call
      ? `Below is part of one phone call between a caller and their AI friend, transcribed by speech-to-text. Each line starts with "Caller:" or "AI friend:"; the AI friend's lines are there only to show what the caller was answering. ${SPOKEN}`
      : `Below is what a caller said on one phone call with an AI friend, transcribed by speech-to-text. ${SPOKEN}`,
    moment,
    "List every specific detail about the caller's life a friend would want to remember on a later call, even one said in passing: people (by name, and how they relate to the caller), numbers, places, work, plans and when, health, pets, things that happened, opinions and preferences.",
    '- Read through fillers, restarts and slips; join a fact said across lines into one fact.',
    '- Name people and things as they were named, never "he", "she", "him", "it" or "they". Use "User" for the caller.',
    '- Only what the caller said or clearly meant. Skip requests to the assistant, small talk, and anything already known (below).',
    ...(call ? [FACT_SUBJECT_RULE] : []),
    known.length > 0
      ? `Already known:\n${known.map((k) => `- ${k}`).join('\n')}`
      : 'Already known: nothing yet.',
    call
      ? `The call:\n${call.join('\n')}`
      : `What the caller said:\n${window.lines.map((l) => `- ${l}`).join('\n')}`,
    'Reply with a JSON array only, each item {"entityName", "factType" (attribute|event|relationship|state|preference), "key", "value", "confidence" (0-1), "temporalContext"}. Reply [] if there is nothing new.',
  ].join('\n');
}

/** The model's facts, valid ones only; [] for anything unreadable. */
export function parseSweep(reply: string | null): ExtractedFact[] {
  const json = reply?.match(/\[[\s\S]*\]/)?.[0];
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidFact).map((f) => ({
    entityName: String(f.entityName).trim(),
    factType: FACT_TYPES.has(f.factType) ? f.factType : 'attribute',
    key: String(f.key).trim(),
    value: String(f.value).trim(),
    confidence: typeof f.confidence === 'number' ? Math.max(0, Math.min(1, f.confidence)) : 0.7,
    ...(typeof f.temporalContext === 'string' && { temporalContext: f.temporalContext }),
  }));
}

export interface StoredFactRow {
  entityName: string;
  key: string;
  value: string;
  /** True when the stored fact is marked forgottenAt (kept in dedupe set, never shown in prompts). */
  forgotten?: boolean;
}

export interface SweepStore {
  /** The caller's stored facts, newest first. */
  facts: (userId: string) => Promise<StoredFactRow[]>;
  /** Writes each new fact document; an id that already exists is left as it is. */
  add: (
    userId: string,
    docs: ReadonlyArray<{ id: string; data: Record<string, unknown> }>
  ) => Promise<number>;
  /** Optional: writes each new fact document and returns the ids actually created (for dual-write parity). */
  addCreated?: (
    userId: string,
    docs: ReadonlyArray<{ id: string; data: Record<string, unknown> }>
  ) => Promise<string[]>;
  /** Optional: returns the Firestore client for dual-write parity. */
  getDb?: DualWriteDeps['getDb'];
}

type SweepLLM = (prompt: string) => Promise<string | null>;

export interface SweepCallInput {
  userId: string;
  sessionId: string;
  startedAt: Date;
  lines: readonly string[];
  timeZone?: string;
}

export interface SweepCallDeps {
  llm: SweepLLM;
  store: SweepStore;
  now?: Date;
  bothSides?: readonly CallLine[];
  /**
   * What the caller asked Ferni to forget. Returning null or throwing fails
   * closed: nothing is read from the LLM or written. Absent: nothing is forgotten (unit tests).
   */
  forgotten?: () => Promise<ForgottenCheck | null>;
  /** Validity reader (MEMORY_VALIDITY); omitted computes extractionValidity, null disables. */
  validity?: ValidityReader | null;
  /** Optional env for dual-write parity checks. */
  env?: Record<string, string | undefined>;
  /** Optional dual-write runner (defaults to dualWriteFacts). */
  dualWrite?: typeof dualWriteFacts;
  /** Optional Firestore getter for dualWriteFacts (defaults to store.getDb). */
  getDb?: DualWriteDeps['getDb'];
  /** Optional proposeFact override for dualWriteFacts (tests). */
  propose?: DualWriteDeps['propose'];
}

function sweepFactText(fact: {
  entityName: unknown;
  key: unknown;
  value: unknown;
  temporalContext?: unknown;
}): string {
  const base = factText({
    entityName: String(fact.entityName ?? ''),
    key: String(fact.key ?? ''),
    value: String(fact.value ?? ''),
  });
  const temporal = typeof fact.temporalContext === 'string' ? fact.temporalContext.trim() : '';
  return temporal ? `${base} ${temporal}` : base;
}

/** Fails closed if the predicate throws while checking a fact. */
function factMatchesBlockedTopic(
  check: ForgottenCheck,
  fact: { entityName: unknown; key: unknown; value: unknown; temporalContext?: unknown }
): boolean {
  try {
    return check(sweepFactText(fact));
  } catch {
    return true;
  }
}

async function loadBlockedTopicCheck(
  userId: string,
  loader?: () => Promise<ForgottenCheck | null>
): Promise<ForgottenCheck | null> {
  if (!loader) return () => false;
  try {
    const resolved = await loader();
    if (!resolved) {
      log.warn({ userId: userId.slice(0, 8) }, 'Fact sweep skipped: forgotten topics unreadable');
      return null;
    }
    return resolved;
  } catch (error) {
    log.warn(
      { userId: userId.slice(0, 8), error: error instanceof Error ? error.name : 'unknown' },
      'Fact sweep skipped: forgotten filter failed'
    );
    return null;
  }
}

async function resolveSweepValidity(
  call: Pick<SweepCallInput, 'userId' | 'sessionId' | 'startedAt' | 'timeZone'>,
  override?: ValidityReader | null
): Promise<ValidityReader | undefined> {
  if (override !== undefined) return override ?? undefined;
  if (call.timeZone && !userTimeZone({ sessionId: call.sessionId, userId: call.userId })) {
    rememberCallerTimeZone(call.timeZone, call.sessionId);
  }
  return extractionValidity(call.userId, {
    sessionId: call.sessionId,
    timestamp: call.startedAt,
  });
}

async function persistSweepDocs(
  call: Pick<SweepCallInput, 'userId' | 'sessionId'>,
  docs: ReadonlyArray<{ id: string; data: Record<string, unknown> }>,
  deps: Pick<SweepCallDeps, 'store' | 'dualWrite' | 'getDb' | 'env' | 'propose'>
): Promise<number> {
  if (docs.length === 0) return 0;
  let createdCount: number;
  let createdDocs: ReadonlyArray<{ id: string; data: Record<string, unknown> }>;
  if (deps.store.addCreated) {
    const createdIds = new Set(await deps.store.addCreated(call.userId, docs));
    createdCount = createdIds.size;
    createdDocs = docs.filter((d) => createdIds.has(d.id));
  } else {
    createdCount = await deps.store.add(call.userId, docs);
    createdDocs = createdCount > 0 ? docs : [];
  }
  if (createdDocs.length > 0) {
    const runDualWrite = deps.dualWrite ?? dualWriteFacts;
    const toFacts = (): ReturnType<typeof mapDynamicFacts> =>
      mapDynamicFacts(
        createdDocs.map((d): [Record<string, unknown>, string] => [d.data, d.id]),
        call.sessionId,
        []
      );
    await runDualWrite(call.userId, 'dynamic_facts', toFacts, {
      getDb: deps.getDb ?? deps.store.getDb ?? (() => null),
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.propose ? { propose: deps.propose } : {}),
    });
  }
  return createdCount;
}

/**
 * Reads the call's caller lines in windows and stores the facts not already
 * known. Returns how many were added. Windows run one after another, each
 * seeing the facts the earlier ones found.
 */
export async function sweepCall(call: SweepCallInput, deps: SweepCallDeps): Promise<number> {
  const { store, bothSides } = deps;
  // FACT_SWEEP_CALLER_SAID needs both sides: without the friend's lines a guess can't be told.
  const callerSaid =
    bothSides && (await personFlagOn(call.userId, 'FACT_SWEEP_CALLER_SAID', deps.env));
  const at = callerSaid ? callerLinesWithAnswers(bothSides) : undefined;
  const windows = at
    ? windowsOver(at.map((i) => bothSides?.[i]?.text.trim() ?? ''))
    : sweepWindows(call.lines);
  if (windows.length === 0) return 0;

  const blockedTopic = await loadBlockedTopicCheck(call.userId, deps.forgotten);
  if (!blockedTopic) return 0;

  const validity = await resolveSweepValidity(call, deps.validity);
  const stored = await store.facts(call.userId);
  const seen = new Set(stored.map((f) => factDocId(f.entityName, f.key, f.value)));
  const known = stored
    .filter((f) => !f.forgotten && !factMatchesBlockedTopic(blockedTopic, f))
    .slice(0, MAX_KNOWN)
    .map((f) => `${f.entityName} | ${f.key} = ${f.value}`);
  const moment = callMomentLine(call.startedAt, call.timeZone);
  const isGuess = callerSaid
    ? friendGuess(
        bothSides,
        stored.filter((f) => !f.forgotten).map((f) => f.entityName)
      )
    : () => false;
  const extractedAt = (deps.now ?? new Date()).toISOString();
  let added = 0;
  let droppedForgotten = 0;
  let droppedGuesses = 0;

  for (const window of windows) {
    const tagged = bothSides ? windowCall(window, bothSides, at) : undefined;
    // One window at a time, so each sees what the earlier ones found.
    // eslint-disable-next-line no-await-in-loop
    const found = parseSweep(await deps.llm(sweepPrompt(window, known, moment, tagged)));
    const allowedFound = found.filter((f) => {
      if (factMatchesBlockedTopic(blockedTopic, f)) {
        droppedForgotten++;
        return false;
      }
      if (isGuess(f)) {
        droppedGuesses++;
        return false;
      }
      return true;
    });
    const { facts } = buildExtractionFirestoreWritePayloads(
      call.userId,
      { entities: [], facts: allowedFound, relationships: [] },
      {
        sessionId: call.sessionId,
        turnNumber: window.start,
        writer: 'sweep',
        ...(validity ? { validity } : {}),
      },
      extractedAt,
      log
    );
    const docs = facts
      .map((data) => {
        const docData: Record<string, unknown> = { ...data, source: 'call_sweep' };
        return {
          id: factDocId(String(data.entityName), String(data.key), String(data.value)),
          data: docData,
        };
      })
      .filter((d) => !seen.has(d.id));
    for (const d of docs) seen.add(d.id);
    known.push(...allowedFound.map((f) => `${f.entityName} | ${f.key} = ${f.value}`));
    // eslint-disable-next-line no-await-in-loop
    added += await persistSweepDocs(call, docs, deps);
  }
  if (droppedForgotten > 0) {
    log.info(
      { userId: call.userId.slice(0, 8), droppedForgotten },
      'Fact sweep dropped forgotten facts'
    );
  }
  if (callerSaid) {
    log.info({ userId: call.userId.slice(0, 8), droppedGuesses }, 'Fact sweep kept what they said');
  }
  if (added > 0)
    log.info({ userId: call.userId.slice(0, 8), added, windows: windows.length }, 'Call swept');
  return added;
}
