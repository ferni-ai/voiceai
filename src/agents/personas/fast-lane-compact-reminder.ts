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
 * - `CASUAL_DEPTH=on` sends its own note in place of the style note, on top of the cap (casual-depth-note.ts)
 * - Caps total reminder length to `MAX_FAST_REMINDER_CHARS` (1,100 chars ~ 275 tokens)
 * - Preserves 100% of Vertex explicit context cache (`instructions` + `tools`) and fails
 *   closed (returns full reminder untouched) on any crisis, held, tool, or complex turn.
 *
 * @module agents/personas/fast-lane-compact-reminder
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  casualDepthOn,
  chitChat,
  fastLaneZeroToolsEnabled,
  routeOf,
} from '../model-provider/fast-lane.js';
import { TURN_CONTEXT_SAFETY } from '../multi-agent/pushed-notes.js';
import { TURN_CONTEXT_HEADER } from '../multi-agent/turn-context-header.js';
import { contextPacketEnabled } from '../../config/context-packet-flag.js';
import type { ToldNoteState } from '../shared/prompt-sections.js';
import { casualDepthNote } from './casual-depth-note.js';
import { fastLaneKeepStyleOn, styleBrief } from './fast-lane-style-brief.js';
import { noteToldNote } from './turn-notes-guarded.js';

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

/** told-this-call.ts formatTold: the note, and where its quotes start. */
const TOLD_NOTE = '[Already said this call:';
const TOLD_QUOTES = `Don't say again: `;
/** TOLD_NOTE_SURVIVES_COMPACT=on: the told note's share of MAX_FAST_REMINDER_CHARS. */
const MAX_TOLD_NOTE_CHARS = 300;
/** A quote cut to fit keeps at least this much of its line. */
const MIN_TOLD_QUOTE_CHARS = 30;

function fastLaneCompactReminderOn(env: Env = process.env): boolean {
  return flagOn('FAST_LANE_COMPACT_REMINDER', env);
}

/**
 * The told note in `room` chars: its last quotes go first (the oldest of his recent lines;
 * lines he already said twice come first and stay longest), then the one left is cut
 * shorter. The note itself always stays, even over `room`.
 */
function trimToldNote(note: string, room: number): string {
  const at = note.indexOf(TOLD_QUOTES);
  if (note.length <= room || at < 0) return note;
  const head = note.slice(0, at + TOLD_QUOTES.length);
  const rest = note.slice(head.length);
  const end = rest.search(/" (?=You keep reusing )|"\]$/);
  if (!rest.startsWith('"') || end < 0) return note;
  const quotes = rest.slice(1, end).split('"; "');
  const tail = rest.slice(end + 1);
  const render = (): string => `${head}${quotes.map((q) => `"${q}"`).join('; ')}${tail}`;
  while (quotes.length > 1 && render().length > room) quotes.pop();
  const cut = Math.max(MIN_TOLD_QUOTE_CHARS, quotes[0].length - (render().length - room) - 3);
  if (cut < quotes[0].length - 3) quotes[0] = `${quotes[0].slice(0, cut).trimEnd()}...`;
  return render();
}

/** What `sent` carries of the turn's told note, by size; undefined when there is none. */
function toldNoteState(turnNotes: readonly string[], sent: string): ToldNoteState | undefined {
  const note = turnNotes.map((n) => n.trim()).find((n) => n.startsWith(TOLD_NOTE));
  if (!note) return undefined;
  if (sent.includes(note)) return { state: 'kept', chars: note.length, sentChars: note.length };
  const at = sent.indexOf(TOLD_NOTE);
  const end = sent.indexOf(']', at);
  return at < 0 || end < 0
    ? { state: 'dropped', chars: note.length, sentChars: 0 }
    : { state: 'trimmed', chars: note.length, sentChars: end - at + 1 };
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

interface NoteClasses {
  told: string | undefined;
  elastic: string[];
  priority: string[];
  secondary: string[];
}

/** The turn's notes by class; `told` is set only when `keepTold`. */
function classifyNotes(notes: readonly string[], keepTold: boolean): NoteClasses {
  const hasElastic = notes.some((n) => /^Voice cadence/i.test(n.trim()));
  let told: string | undefined;
  const elastic: string[] = [];
  const priority: string[] = [];
  const secondary: string[] = [];
  for (const raw of notes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (hasElastic && !ELASTIC_NOTE_RE.test(trimmed) && SHORT_CAP_CONFLICT_RE.test(trimmed)) {
      continue;
    }
    if (keepTold && trimmed.startsWith(TOLD_NOTE)) told = trimmed;
    else if (ELASTIC_NOTE_RE.test(trimmed)) elastic.push(trimmed);
    else if (PRIORITY_NOTE_RE.test(trimmed)) priority.push(trimmed);
    else if (trimmed.length <= 240) secondary.push(trimmed);
  }
  return { told, elastic, priority, secondary };
}

/** CASUAL_DEPTH=on: its note, in place of the style note's essentials. */
function depthOf({ turnNotes, words, session }: CompactParams, env: Env): string | null {
  if (!casualDepthOn(env) || !turnNotes.some((n) => styleBrief(n) !== null)) return null;
  return casualDepthNote(words, turnNotes, session);
}

function selectCompactNotes(params: CompactParams, env: Env): string[] {
  const { turnNotes } = params;
  const depth = depthOf(params, env);
  const brief = depth ?? briefOf(turnNotes, env);
  // The style note itself never competes for room when its brief is sent.
  const notes = brief ? turnNotes.filter((n) => styleBrief(n) === null) : turnNotes;
  // TOLD_NOTE_SURVIVES_COMPACT=on: the told note is kept, cut to fit (trimToldNote).
  const keepTold = flagOn('TOLD_NOTE_SURVIVES_COMPACT', env);
  const { told, elastic, priority, secondary } = classifyNotes(notes, keepTold);
  // Its room is held first, so no other note can push it out; it is sent after the priority notes.
  const toldNote = told === undefined ? undefined : trimToldNote(told, MAX_TOLD_NOTE_CHARS);
  const kept: string[] = [];
  // The depth note goes on top of the cap, so it never costs another note its place.
  let chars = (brief && !depth ? brief.length + 1 : 0) + (toldNote ? toldNote.length + 1 : 0);
  const add = (note: string): void => {
    const sep = kept.length > 0 ? 1 : 0;
    if (chars + sep + note.length > MAX_FAST_REMINDER_CHARS) return;
    kept.push(note);
    chars += sep + note.length;
  };
  [...elastic, ...priority].forEach(add);
  if (toldNote) kept.push(toldNote);
  secondary.forEach(add);
  // Nothing fits: the start of the notes goes along, as it does without the depth note.
  if (depth && kept.length === 0) {
    kept.push(...[notes.join('\n').slice(0, MAX_FAST_REMINDER_CHARS)].filter(Boolean));
  }
  return brief ? [...kept, brief] : kept;
}

interface CompactParams {
  readonly words: string;
  readonly turnNotes: readonly string[];
  readonly fullJoined: string;
  readonly held: boolean;
  readonly env?: Env;
  /** Told what became of the told note (turn-receipt-session.ts); read for a hard call. */
  readonly session?: object;
}

/**
 * Compact per-turn reminder text on safe casual fast-lane turns.
 * Returns `fullJoined` unchanged when flag is off, turn is held/crisis/complex, or already compact.
 * With CONTEXT_PACKET=on the packet is sent instead, so nothing is reported.
 */
export function compactFastLaneReminder(params: CompactParams): string {
  const text = compacted(params);
  const { session, env = process.env } = params;
  if (session && !contextPacketEnabled(env)) {
    const told = toldNoteState(params.turnNotes, text);
    if (told) noteToldNote(session, told);
  }
  return text;
}

function compacted(params: CompactParams): string {
  const { words, turnNotes, fullJoined, held, env = process.env } = params;
  if (held || !fastLaneCompactReminderOn(env) || fullJoined.length <= MAX_FAST_REMINDER_CHARS) {
    return fullJoined;
  }
  if (!words.trim() || !chitChat(words) || turnNotes.some((n) => GUARD_NOTE_RE.test(n))) {
    return fullJoined;
  }
  const kept = selectCompactNotes(params, env);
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
