/**
 * The caller's profile as a prompt reads it, with what they asked to forget
 * left out (FORGET_EVERY_READER: forget-every-reader.ts profileForCaller).
 *
 * An allowlist, not a denylist: every field is filtered except the few in
 * PROFILE_PASS_THROUGH (identity, contact and routing, and fixed-vocabulary
 * settings), so a free-text field added to the profile later is filtered
 * from the day it lands. Filtering walks the value: a string about a
 * forgotten topic is dropped; a list loses every item with any text about
 * one (a key moment, a summary, a life event: whole, never left half-empty
 * for a reader to trip on); an object is walked field by field; numbers,
 * booleans and dates pass. A string is checked at any level the walk reaches;
 * an object or list at level MAX_DEPTH or deeper (a field's own value is level
 * 1, a list's items level 2) is dropped unread, and so is a list item holding
 * one: the walk doesn't open it, so it can't say it isn't about a forgotten
 * topic. The stored profile is never changed.
 *
 * @module memory/recall/forget-profile
 */
/** True when a text is about something the caller asked to forget. */
type ForgottenCheck = (text: string) => boolean;

/**
 * Profile fields that pass unfiltered: who the caller is and how to reach
 * them, and settings from a fixed vocabulary. Everything else is filtered.
 */
export const PROFILE_PASS_THROUGH: ReadonlySet<string> = new Set([
  'id',
  'userId',
  'name',
  'preferredName',
  'linkedIdentifiers',
  'voiceSketch',
  'onboarding',
  'contactInfo',
  'location',
  'relationshipStage',
  'communicationStyle',
  'speakingPace',
  'humorAppreciation',
  'investmentExperience',
  'lifeStage',
  'riskProfile',
  'currentSessionId',
  'currentEnergyLevel',
]);

/** A field's own value is level 1; an object or list at this level or deeper is dropped unread. */
const MAX_DEPTH = 6;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || v instanceof Date) return false;
  return typeof (v as { toDate?: unknown }).toDate !== 'function'; // a Firestore Timestamp passes
}

/** What the walk opens: a list or a plain object (a date or Timestamp is a value). */
function isContainer(v: unknown): v is unknown[] | Record<string, unknown> {
  return Array.isArray(v) || isPlainObject(v);
}

/**
 * Every string in a value at level `depth`, joined: what a list item is about,
 * read whole. Null when it holds an object or list at level MAX_DEPTH or deeper,
 * which scrub drops unread too.
 */
function allText(value: unknown, depth: number): string | null {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  if (depth >= MAX_DEPTH) return isContainer(value) ? null : '';
  const parts: string[] = [];
  for (const v of Array.isArray(value) ? value : Object.values(value)) {
    const text = allText(v, depth + 1);
    if (text === null) return null;
    if (text) parts.push(text);
  }
  return parts.join(' ');
}

/** The value with what is about a forgotten topic left out; undefined when all of it is. */
function scrub(value: unknown, forgotten: ForgottenCheck, depth: number): unknown {
  if (typeof value === 'string') return forgotten(value) ? undefined : value;
  if (!isContainer(value)) return value;
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(value)) {
    return value.filter((item) => {
      const text = allText(item, depth + 1);
      return text !== null && !forgotten(text);
    });
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const kept = scrub(v, forgotten, depth + 1);
    if (kept !== undefined) out[k] = kept;
  }
  return out;
}

/** The profile, filtered by `forgotten` (see the module doc); a new object. */
export function scrubProfile<P extends object>(profile: P, forgotten: ForgottenCheck): P {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(profile)) {
    const kept = PROFILE_PASS_THROUGH.has(k) ? v : scrub(v, forgotten, 1);
    if (kept !== undefined) out[k] = kept;
  }
  return out as P;
}
