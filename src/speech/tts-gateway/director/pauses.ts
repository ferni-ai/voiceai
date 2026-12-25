/**
 * Pause planning and rendering.
 *
 * Planning: every pause point in a segment gets a kind and a human duration
 * from four buckets (spec §4.1: clause 150-300 ms, thought 300-600 ms,
 * pre-reveal 600-900 ms, plus comedicBeat 380-500 ms behind
 * EXPRESSIVE_REGISTERS=on), with deterministic jitter from the text so pauses
 * are not metronomic and tests are repeatable. These become `pause`
 * RustEvents: P1/P2 only log them; P3 can render them as PCM silence.
 *
 * Rendering adds no pauses. Native <break> is not sent until a measured test
 * on the one-context-per-reply path says it is safe (owner ruling; stacked
 * breaks made Sonic hallucinate, and a break splits the generation), and
 * extra punctuation would add pauses: Sonic pauses ~310 ms at a comma and
 * 230-790 ms at a mid-sentence "..." (dev measurement 2026-10-03,
 * ferni-breaks-measured.md). What rendering does is remove the one pause the
 * listener hears as a break: the LLM's mid-sentence ellipsis. Removing it took
 * the pause out in every offline render; a comma in its place did not.
 *
 * @module speech/tts-gateway/director/pauses
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { quirksAllowed, type PlayfulGateSnapshot } from '../../../utils/playful-gate.js';
import {
  COMEDIC_BEAT_MAX_MS,
  COMEDIC_BEAT_MIN_MS,
  type ComedicBeatPlan,
} from '../../reply-audio-plan.js';
import type { PauseKind, RustEvent } from './types.js';

export const PAUSE_RANGES: Readonly<Record<PauseKind, readonly [number, number]>> = {
  clause: [150, 300],
  thought: [300, 600],
  preReveal: [600, 900],
  comedicBeat: [COMEDIC_BEAT_MIN_MS, COMEDIC_BEAT_MAX_MS],
};

/** Instance-scoped per-call cadence ceiling for comedic beats (zero module state). */
export interface ComedicBeatCadence {
  readonly beatsUsed: number;
  readonly lastBeatTurn?: number;
  readonly turnsSeen?: number;
}

interface ComedicBeatContext {
  readonly personaId?: string;
  readonly valence?: 'heavy' | 'bright' | 'inquisitive' | 'neutral';
  readonly playfulGate?: PlayfulGateSnapshot | null;
  readonly cadence?: ComedicBeatCadence;
  readonly turnNumber?: number;
  readonly env?: Env;
}

interface ComedicBeatResult {
  readonly event?: RustEvent;
  readonly plan?: ComedicBeatPlan;
  readonly nextCadence: ComedicBeatCadence;
  readonly blockedReason?:
    'flag_off' | 'gate_blocked' | 'heavy_valence' | 'call_cap' | 'turn_gap' | 'no_pivot';
}

const MAX_COMEDIC_BEATS_PER_CALL = 2;
const MIN_COMEDIC_BEAT_TURN_GAP = 4;
const MAX_CLOSING_CLAUSE_WORDS = 6;
const MIN_SETUP_WORDS = 2;

const PERSONA_BEAT_PROFILE: Readonly<
  Record<string, { weight: number; range: readonly [number, number] }>
> = {
  alex: { weight: 1.0, range: [430, COMEDIC_BEAT_MAX_MS] },
  'alex-chen': { weight: 1.0, range: [430, COMEDIC_BEAT_MAX_MS] },
  ferni: { weight: 0.95, range: [410, 490] },
  nate: { weight: 0.95, range: [410, 490] },
};
const DEFAULT_BEAT_PROFILE: { weight: number; range: readonly [number, number] } = {
  weight: 0.55,
  range: [COMEDIC_BEAT_MIN_MS, 430],
};

/** FNV-1a: a cheap, stable hash for duration jitter. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function pauseDuration(kind: PauseKind, seed: string): number {
  const [lo, hi] = PAUSE_RANGES[kind];
  return lo + (hash(`${kind}:${seed}`) % (hi - lo + 1));
}

function beatProfile(personaId: string | undefined): {
  weight: number;
  range: readonly [number, number];
} {
  const key = personaId?.trim().toLowerCase() ?? '';
  if (key in PERSONA_BEAT_PROFILE) return PERSONA_BEAT_PROFILE[key];
  if (key.startsWith('nate-')) return PERSONA_BEAT_PROFILE.nate;
  if (key.startsWith('alex-')) return PERSONA_BEAT_PROFILE.alex;
  return DEFAULT_BEAT_PROFILE;
}

function stripMarkup(text: string): string {
  return text.replace(/<[^>]+>/g, ' ').replace(/\[[^\]]+\]/g, ' ');
}

function countWords(text: string): number {
  return stripMarkup(text).trim().split(/\s+/).filter(Boolean).length;
}

const DASH_PIVOT = /^(.+?)\s*(?:—|--|\s–\s|\s-\s)\s*([^—–]+)$/;
const DRY_CONTRAST_PIVOT =
  /^(.+?)\s*[;:]\s*((?:spoiler|naturally|obviously|apparently|plot twist|shocking|except|turns out|zero regrets|still no)\b[^;:]*)$/i;
const INTERNAL_SENTENCE_END = /[.!?]\s+\S/;

function detectComedicPivot(
  segment: string
): { atWordIndex: number; closingWords: number } | undefined {
  const clean = stripMarkup(segment).trim();
  if (!clean) return undefined;
  const match = DASH_PIVOT.exec(clean) ?? DRY_CONTRAST_PIVOT.exec(clean);
  if (!match) return undefined;
  const setup = match[1].trim();
  const closing = match[2].trim();
  const closingBody = closing.replace(/[.!?…"')]+$/, '');
  if (INTERNAL_SENTENCE_END.test(closingBody)) return undefined;
  const setupWords = countWords(setup);
  const closingWords = countWords(closing);
  if (setupWords < MIN_SETUP_WORDS) return undefined;
  if (closingWords < 1 || closingWords >= MAX_CLOSING_CLAUSE_WORDS) return undefined;
  return { atWordIndex: setupWords, closingWords };
}

/**
 * Plan a 380-500 ms comedic beat silence gap on dry contrast / punchline pivots.
 *
 * Strictly behind EXPRESSIVE_REGISTERS=on, fail-closed via quirksAllowed(),
 * blocked on heavy valence, and capped at 2 beats per call, >= 4 turns apart
 * via instance-scoped cadence state.
 */
export function planComedicBeat(
  segment: string,
  ctx: ComedicBeatContext,
  events?: RustEvent[]
): ComedicBeatResult {
  const prev: ComedicBeatCadence = ctx.cadence ?? { beatsUsed: 0, turnsSeen: 0 };
  if (!flagOn('EXPRESSIVE_REGISTERS', ctx.env)) {
    return { nextCadence: prev, blockedReason: 'flag_off' };
  }
  const turn =
    typeof ctx.turnNumber === 'number' && Number.isFinite(ctx.turnNumber)
      ? ctx.turnNumber
      : (prev.turnsSeen ?? 0) + 1;
  const untouched: ComedicBeatCadence = {
    beatsUsed: prev.beatsUsed,
    lastBeatTurn: prev.lastBeatTurn,
    turnsSeen: Math.max(prev.turnsSeen ?? 0, turn),
  };
  if (!quirksAllowed(ctx.playfulGate)) {
    return { nextCadence: untouched, blockedReason: 'gate_blocked' };
  }
  if (ctx.valence === 'heavy') {
    return { nextCadence: untouched, blockedReason: 'heavy_valence' };
  }
  if (prev.beatsUsed >= MAX_COMEDIC_BEATS_PER_CALL) {
    return { nextCadence: untouched, blockedReason: 'call_cap' };
  }
  if (prev.lastBeatTurn !== undefined && turn - prev.lastBeatTurn < MIN_COMEDIC_BEAT_TURN_GAP) {
    return { nextCadence: untouched, blockedReason: 'turn_gap' };
  }
  const pivot = detectComedicPivot(segment);
  if (!pivot) {
    return { nextCadence: untouched, blockedReason: 'no_pivot' };
  }
  const profile = beatProfile(ctx.personaId);
  const [lo, hi] = profile.range;
  const durationMs = lo + (hash(`comedicBeat:${ctx.personaId ?? ''}:${segment}`) % (hi - lo + 1));
  const event: RustEvent = {
    type: 'pause',
    anchor: { atWordIndex: pivot.atWordIndex },
    params: {
      kind: 'comedicBeat',
      durationMs,
      render: 'pcm-silence',
      personaWeight: profile.weight,
    },
  };
  if (events) applyBeatToEvents(events, event);
  return {
    event,
    plan: { atWordIndex: pivot.atWordIndex, durationMs },
    nextCadence: {
      beatsUsed: prev.beatsUsed + 1,
      lastBeatTurn: turn,
      turnsSeen: untouched.turnsSeen,
    },
  };
}

/** Pause marks inside a segment, and the kind each one is heard as. */
const INTERNAL_MARK = /(\.\.\.|…|[.!?]|[,;:]|\s[—–-]|—)(?=\s)/g;

function kindOf(mark: string): PauseKind {
  const m = mark.trim();
  if (m === '...' || m === '…') return 'preReveal';
  if (m === ',' || m === ';') return 'clause';
  return 'thought'; // sentence ends, colons, dashes
}

function finalKind(segment: string): PauseKind {
  const t = segment.trimEnd().replace(/["')\]]+$/, '');
  if (/(?:\.\.\.|…)$/.test(t)) return 'preReveal';
  if (/[.!?:]$/.test(t)) return 'thought';
  return 'clause';
}

const wordsBefore = (text: string, index: number): number =>
  text.slice(0, index).split(/\s+/).filter(Boolean).length;

function pauseEvent(kind: PauseKind, anchor: RustEvent['anchor'], seed: string): RustEvent {
  return {
    type: 'pause',
    anchor,
    params: { kind, durationMs: pauseDuration(kind, seed), render: 'punctuation' },
  };
}

function applyBeatToEvents(events: RustEvent[], event: RustEvent | undefined): void {
  if (!event || !('atWordIndex' in event.anchor)) return;
  const at = event.anchor.atWordIndex;
  const idx = events.findIndex(
    (e) =>
      e.type === 'pause' &&
      'atWordIndex' in e.anchor &&
      (e.anchor.atWordIndex === at || e.anchor.atWordIndex === at + 1)
  );
  if (idx >= 0) events[idx] = event;
  else events.push(event);
}

/** The pauses a listener hears in this segment, internal ones first. */
export function planPauses(segment: string, comedic?: ComedicBeatContext): RustEvent[] {
  const text = segment.trim();
  const events: RustEvent[] = [];
  INTERNAL_MARK.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INTERNAL_MARK.exec(text)) !== null) {
    const at = wordsBefore(text, m.index + m[0].length);
    events.push(pauseEvent(kindOf(m[1]), { atWordIndex: at }, `${text}#${m.index}`));
  }
  if (text) events.push(pauseEvent(finalKind(text), { edge: 'segment-end' }, text));
  if (comedic) applyBeatToEvents(events, planComedicBeat(text, comedic).event);
  return events;
}

/**
 * An ellipsis with more of the sentence after it (a lowercase word, perhaps
 * past a tag): "that's just... huge", "window...reminds", "drop... [laughter] just".
 */
const MID_SENTENCE_ELLIPSIS = /\s*(?:\.\.\.|…)((?:\s|<[^>]*>|\[[^\]]*\])*)(?=[a-z])/g;

/**
 * Drop mid-sentence ellipses; keep a trailing-off one at the end of a
 * sentence or turn. Words and markup are kept, joined by single spaces.
 */
export function removeMidSentenceEllipses(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text.replace(MID_SENTENCE_ELLIPSIS, (_m, between: string, offset: number) => {
    removed++;
    const kept = between.trim();
    if (offset === 0) return kept ? `${kept} ` : '';
    return kept ? ` ${kept} ` : ' ';
  });
  return { text: out, removed };
}

/** Commas per 100 words: Sonic pauses ~310 ms at each (logged for a later lever). */
export function commaDensity(text: string): { commas: number; words: number } {
  return {
    commas: (text.match(/,/g) ?? []).length,
    words: text.split(/\s+/).filter(Boolean).length,
  };
}
