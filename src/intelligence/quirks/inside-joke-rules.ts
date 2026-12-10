/**
 * Pure domain types, constants, fail-closed gate checks, and topic-tag matching
 * for the inside-joke & Petty-Detail Wink ledger.
 *
 * @module intelligence/quirks/inside-joke-rules
 */

export const COOL_OFF_MS = 72 * 60 * 60 * 1_000;
export const MIN_CALL_GAP = 3;
export const MAX_CALLBACKS = 3;
export const MAX_MISSES = 2;

const MAX_CUE_CHARS = 160;
const ACTIVE_PLAYFULNESS = new Set<string>(['subtle', 'lively', 'unfiltered']);

export type InsideJokeKind = 'inside_joke' | 'preference_quirk';
export type InsideJokeStatus = 'active' | 'retired';
export type InsideJokeOutcome = 'laughed' | 'mentioned' | 'neutral' | 'missed';

/** Structural gate snapshot compatible with PlayfulGateSnapshot (no safety imports). */
export interface QuirkGateSnapshot {
  readonly state?: string;
  readonly suppressPlayfulSounds?: boolean;
  readonly suppressCelebrations?: boolean;
  readonly heavyCallSticky?: boolean;
  readonly sessionPlayfulness?: 'quiet' | 'subtle' | 'lively' | 'unfiltered';
  readonly audienceScope?: string;
  readonly minorHeld?: boolean;
}

export interface InsideJokeEntry {
  readonly id: string;
  readonly kind: InsideJokeKind;
  readonly cue: string;
  readonly topicTags: readonly string[];
  readonly originAtMs: number;
  readonly laughVerified: boolean;
  readonly timesCalledBack: number;
  readonly missCount: number;
  readonly lastCalledBackAtMs: number | null;
  readonly lastCalledBackCallIndex: number | null;
  readonly status: InsideJokeStatus;
}

export interface InsideJokeHint {
  readonly entryId: string;
  readonly kind: InsideJokeKind;
  readonly cue: string;
  readonly matchedTags: readonly string[];
  readonly promptNote: string;
}

/** Injected Ontology node store port backed by existing user-scoped ontology storage. */
export interface InsideJokeOntologyPort {
  readonly listNodes: (
    ownerKey: string
  ) => readonly InsideJokeEntry[] | Promise<readonly InsideJokeEntry[]>;
  readonly upsertNode: (ownerKey: string, entry: InsideJokeEntry) => void | Promise<void>;
  readonly getLastCallbackCallIndex?: (
    ownerKey: string
  ) => number | null | undefined | Promise<number | null | undefined>;
  readonly setLastCallbackCallIndex?: (ownerKey: string, callIndex: number) => void | Promise<void>;
}

const normalizeTag = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .trim();

export function normalizeTags(tags: readonly string[] | undefined): readonly string[] {
  if (!tags || tags.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = normalizeTag(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export const sanitizeCue = (raw: string): string =>
  raw.replace(/\s+/g, ' ').trim().slice(0, MAX_CUE_CHARS);

export const isValidCallIndex = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

export function isGateOpen(
  snapshot: QuirkGateSnapshot | null | undefined,
  minorHeld: boolean | undefined,
  gatePredicate?: (snapshot: QuirkGateSnapshot) => boolean
): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false;
  if (snapshot.state !== 'none') return false;
  if (snapshot.suppressPlayfulSounds === true || snapshot.suppressCelebrations === true) {
    return false;
  }
  if (snapshot.heavyCallSticky === true) return false;
  if (snapshot.minorHeld === true || minorHeld === true) return false;
  if (snapshot.audienceScope !== 'solo_verified_owner') return false;
  if (
    snapshot.sessionPlayfulness !== undefined &&
    !ACTIVE_PLAYFULNESS.has(snapshot.sessionPlayfulness)
  ) {
    return false;
  }
  return gatePredicate === undefined || gatePredicate(snapshot);
}

export function matchTagsForTurn(
  entryTags: readonly string[],
  topicTags?: readonly string[],
  utterance?: string
): readonly string[] {
  if (entryTags.length === 0) return [];
  const explicit = new Set<string>(normalizeTags(topicTags));
  const tokens = utterance ? (utterance.toLowerCase().match(/[a-z0-9]+/g) ?? []) : [];
  const words = new Set<string>(tokens);
  for (const tag of explicit) {
    for (const part of tag.split(' ')) if (part) words.add(part);
  }
  const phrase = ` ${tokens.join(' ')} `;
  return entryTags.filter(
    (tag) => explicit.has(tag) || (tag.includes(' ') ? phrase.includes(` ${tag} `) : words.has(tag))
  );
}

export const formatHintNote = (kind: InsideJokeKind, cue: string): string =>
  kind === 'inside_joke'
    ? `[Optional light callback if it fits naturally (skip if it feels forced): ${cue}.]`
    : `[Optional petty-detail wink if it fits this topic naturally (never force it): ${cue}.]`;

export function normalizeEntry(entry: InsideJokeEntry): InsideJokeEntry {
  const retired =
    entry.status === 'retired' ||
    entry.timesCalledBack >= MAX_CALLBACKS ||
    entry.missCount >= MAX_MISSES;
  return {
    ...entry,
    cue: sanitizeCue(entry.cue),
    topicTags: normalizeTags(entry.topicTags),
    status: retired ? 'retired' : 'active',
  };
}
