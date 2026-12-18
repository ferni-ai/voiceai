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

const MAX_FAST_REMINDER_CHARS = 1100;
const MAX_FAST_TURN_CONTEXT_CHARS = 320;
const BANTER_ACTION_RE =
  /\b(?:call\w*|ring\w*|phon\w*|dial\w*|text\w*|messag\w*|e-?mail\w*|send\w*|book\w*|schedul\w*|remind\w*|alarm\w*|timer\w*|sav\w*|remember\w*|911|988|emergency|police|ambulance)\b/i;

/** High-signal notes always prioritized on casual fast-lane turns. */
const PRIORITY_NOTE_RE =
  /^(?:You are |Voice cadence|Human delight|Current time|Local time|Good news|At most|End on|Keep |Reply |Match |Stay |Natural spoken|Meet |Tone:|Style:)/i;

/** Safety / guard / privacy notes that must never be dropped if present. */
const GUARD_NOTE_RE =
  /\b(?:crisis|988|911|minor|under 18|unverified|guest|sexual|boundary|privacy|do not share|don't make up|never invent)\b/i;

function fastLaneCompactReminderOn(env: Env = process.env): boolean {
  return flagOn('FAST_LANE_COMPACT_REMINDER', env);
}

function selectCompactNotes(turnNotes: readonly string[]): string[] {
  const priority: string[] = [];
  const secondary: string[] = [];
  for (const raw of turnNotes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (PRIORITY_NOTE_RE.test(trimmed)) priority.push(trimmed);
    else if (trimmed.length <= 240) secondary.push(trimmed);
  }
  const kept: string[] = [];
  let chars = 0;
  for (const note of [...priority, ...secondary]) {
    const sep = kept.length > 0 ? 1 : 0;
    if (chars + sep + note.length > MAX_FAST_REMINDER_CHARS) continue;
    kept.push(note);
    chars += sep + note.length;
  }
  return kept;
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
  const kept = selectCompactNotes(turnNotes);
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
  if (held || !fastLaneCompactReminderOn(env) || !words.trim() || !chitChat(words)) {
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
      GUARD_NOTE_RE.test(text)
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
  if (!latestWords.trim() || BANTER_ACTION_RE.test(latestWords)) return false;
  return routeOf(chatCtx).lane === 'fast';
}
