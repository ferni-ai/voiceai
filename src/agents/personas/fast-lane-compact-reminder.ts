/**
 * Fast-Lane Compact Turn Reminder (`FAST_LANE_COMPACT_REMINDER`, off by default).
 *
 * Live `TURN_RECEIPT` telemetry on `ferni-dev` showed `turn_reminder` adding
 * 4,385–5,650 chars (~1,100–1,413 uncached tokens) to EVERY turn — even simple
 * 8-word casual chit-chat turns routed to `lane: "fast"` (`gemini-3.5-flash-lite`).
 *
 * When `FAST_LANE_COMPACT_REMINDER=on` and the turn is a verified, non-crisis,
 * non-held casual chit-chat turn (`chitChat(words)`):
 * - Keeps high-signal persona, voice cadence, human delight, time, and attunement notes
 * - Drops verbose boilerplate (team directory essays, first-call encyclopedias, stale beats)
 * - `FAST_LANE_KEEP_STYLE=on` keeps the style note's essentials (fast-lane-style-brief.ts)
 * - Caps total reminder length to `MAX_FAST_REMINDER_CHARS` (1,100 chars ~ 275 tokens)
 * - Preserves 100% of Vertex explicit context cache (`instructions` + `tools`) and fails
 *   closed (returns full reminder untouched) on any crisis, held, tool, or complex turn.
 *
 * @module agents/personas/fast-lane-compact-reminder
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { chitChat, fastLaneZeroToolsEnabled, routeOf } from '../model-provider/fast-lane.js';
import { TURN_CONTEXT_SAFETY } from '../multi-agent/pushed-notes.js';
import { TURN_CONTEXT_HEADER } from '../multi-agent/turn-context-header.js';
import { fastLaneKeepStyleOn, styleBrief } from './fast-lane-style-brief.js';

const MAX_FAST_REMINDER_CHARS = 1100;
const MAX_FAST_TURN_CONTEXT_CHARS = 320;
const BANTER_ACTION_RE =
  /\b(?:call\w*|ring\w*|phon\w*|dial\w*|text\w*|messag\w*|e-?mail\w*|send\w*|book\w*|schedul\w*|remind\w*|alarm\w*|timer\w*|sav\w*|remember\w*|emergency|police|ambulance)\b/i;

/** Elastic voice-cadence / delight notes prioritized first so Turn 2-3 riffs & non-question endings win. */
const ELASTIC_NOTE_RE = /^(?:Voice cadence|Human delight|End on|At most)/i;

/** High-signal notes always prioritized on casual fast-lane turns. */
const PRIORITY_NOTE_RE =
  /^(?:You are |Current time|Local time|Good news|Keep |Reply |Match |Stay |Natural spoken|Meet |Tone:|Style:)/i;

/** Short-length boilerplate dropped when an elastic `Voice cadence` note is already present. */
const SHORT_CAP_CONFLICT_RE =
  /\b(?:one or two short|1-2 short|keep (?:it|replies) brief|under \d+ words)\b/i;

/** Safety / guard / privacy notes that must never be dropped in turn_reminder if present. */
const GUARD_NOTE_RE =
  /\b(?:minor|unverified|guest|sexual|boundary|privacy|safety|emergency|do not share|don't make up|never invent)\b/i;

/** Strict safety patterns kept whole inside historical `turn_context` messages. */
const STRICT_CONTEXT_SAFETY_RE = /\b(?:minor|unverified|safety|emergency|do not share)\b/i;

function fastLaneCompactReminderOn(env: Env = process.env): boolean {
  return flagOn('FAST_LANE_COMPACT_REMINDER', env);
}

/** FAST_LANE_KEEP_STYLE=on: the style note's essentials, kept first and sent last. */
function briefOf(turnNotes: readonly string[], env: Env): string | null {
  if (!fastLaneKeepStyleOn(env)) return null;
  for (const note of turnNotes) {
    const brief = styleBrief(note);
    if (brief) return brief;
  }
  return null;
}

function selectCompactNotes(turnNotes: readonly string[], env: Env): string[] {
  const brief = briefOf(turnNotes, env);
  // The style note itself never competes for room when its brief is sent.
  const notes = brief ? turnNotes.filter((n) => styleBrief(n) === null) : turnNotes;
  const hasElastic = notes.some((n) => /^Voice cadence/i.test(n.trim()));
  const elastic: string[] = [];
  const priority: string[] = [];
  const secondary: string[] = [];
  for (const raw of notes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (hasElastic && !ELASTIC_NOTE_RE.test(trimmed) && SHORT_CAP_CONFLICT_RE.test(trimmed)) {
      continue;
    }
    if (ELASTIC_NOTE_RE.test(trimmed)) elastic.push(trimmed);
    else if (PRIORITY_NOTE_RE.test(trimmed)) priority.push(trimmed);
    else if (trimmed.length <= 240) secondary.push(trimmed);
  }
  const kept: string[] = [];
  let chars = brief ? brief.length + 1 : 0;
  for (const note of [...elastic, ...priority, ...secondary]) {
    const sep = kept.length > 0 ? 1 : 0;
    if (chars + sep + note.length > MAX_FAST_REMINDER_CHARS) continue;
    kept.push(note);
    chars += sep + note.length;
  }
  return brief ? [...kept, brief] : kept;
}

/**
 * Compact per-turn reminder text on safe casual fast-lane turns.
 * Returns `fullJoined` unchanged when flag is off, turn is held/crisis/complex, or already compact.
 */
export function compactFastLaneReminder(params: {
  readonly words: string;
  readonly turnNotes: readonly string[];
  readonly fullJoined: string;
  readonly held: boolean;
  readonly env?: Env;
}): string {
  const { words, turnNotes, fullJoined, held, env = process.env } = params;
  if (held || !fastLaneCompactReminderOn(env) || fullJoined.length <= MAX_FAST_REMINDER_CHARS) {
    return fullJoined;
  }
  if (!words.trim() || !chitChat(words) || turnNotes.some((n) => GUARD_NOTE_RE.test(n))) {
    return fullJoined;
  }
  const kept = selectCompactNotes(turnNotes, env);
  return kept.length > 0 ? kept.join(' ') : fullJoined.slice(0, MAX_FAST_REMINDER_CHARS);
}

interface TurnContextItemLike {
  readonly type?: string;
  readonly role?: string;
  readonly textContent?: string;
  readonly content?: unknown;
  readonly extra?: Record<string, unknown>;
}

/**
 * Trim verbose non-safety `turn_context` messages (`2,100+ chars` = ~525 uncached tokens)
 * down to `<= 320 chars` on verified casual fast-lane turns when `FAST_LANE_COMPACT_REMINDER=on`.
 * Safety notes (`TURN_CONTEXT_SAFETY` / `GUARD_NOTE_RE`) are ALWAYS kept intact.
 */
export function compactFastLaneTurnContext<
  T extends { items: TurnContextItemLike[]; copy: () => T },
>(chatCtx: T, words: string, held: boolean, env: Env = process.env): T {
  const spoken = words.split('\n')[0]?.trim() ?? '';
  if (held || !fastLaneCompactReminderOn(env) || !spoken || !chitChat(spoken)) {
    return chatCtx;
  }
  let changed = false;
  const nextItems = chatCtx.items.map((item) => {
    const text = item.textContent ?? '';
    if (
      item.type !== 'message' ||
      item.role !== 'user' ||
      !text.startsWith(TURN_CONTEXT_HEADER) ||
      text.length <= MAX_FAST_TURN_CONTEXT_CHARS ||
      Boolean(item.extra?.[TURN_CONTEXT_SAFETY]) ||
      STRICT_CONTEXT_SAFETY_RE.test(text)
    ) {
      return item;
    }
    changed = true;
    const copy = Object.create(Object.getPrototypeOf(item) as object) as TurnContextItemLike;
    const body = text
      .slice(TURN_CONTEXT_HEADER.length)
      .trim()
      .slice(0, MAX_FAST_TURN_CONTEXT_CHARS);
    return Object.assign(copy, item, { content: [`${TURN_CONTEXT_HEADER}\n${body}`] });
  });
  if (!changed) return chatCtx;
  const ctx = chatCtx.copy();
  ctx.items = nextItems;
  return ctx;
}

/**
 * True when a verified fast-lane zero-tool banter turn has no active action tools and no
 * action verbs, allowing `action-claim-guard` to stream chunk 1 with `0 ms` hold.
 */
export function canSkipActionHoldOnFastBanter(
  chatCtx: { items: readonly unknown[] },
  seen: {
    readonly done: ReadonlySet<unknown>;
    readonly failed: ReadonlySet<unknown>;
    readonly awaiting: ReadonlySet<unknown>;
    readonly elsewhere: ReadonlySet<unknown>;
    readonly held: ReadonlySet<unknown>;
  },
  latestWords: string,
  env: Env = process.env
): boolean {
  if (!fastLaneZeroToolsEnabled(env)) return false;
  if (
    seen.done.size + seen.failed.size + seen.awaiting.size + seen.elsewhere.size + seen.held.size >
    0
  ) {
    return false;
  }
  if (!latestWords.trim() || BANTER_ACTION_RE.test(latestWords)) {
    return false;
  }
  return routeOf(chatCtx).lane === 'fast';
}
