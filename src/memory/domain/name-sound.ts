/**
 * How the caller says a name of someone in their life, taught by the caller (SAY_NAMES_RIGHT).
 *
 * A pronunciation is the name as written and a lowercase sounds-like respelling ("shiv-awn"),
 * which Sonic reads as written (speech/pronunciation-memory/team-names.ts: capitalised syllables
 * get spelled out letter by letter, so a respelling is never capitalised). It belongs to the one
 * caller who taught it and is said only on their calls; the shared team dictionary never holds
 * callers' names.
 *
 * Pure: no I/O, no flags.
 *
 * @module memory/domain/name-sound
 */

export interface NameSound {
  /** The name as written, as the caller's people are named ("Siobhan"). */
  readonly name: string;
  /** A lowercase sounds-like respelling ("shiv-awn"). */
  readonly soundsLike: string;
  /** When the caller taught it (ISO). */
  readonly taughtAt: string;
}

const MAX_CHARS = 40;
/** One or two words of letters, with an inner hyphen or apostrophe ("Mary-Kate", "O'Neill"). */
const NAME = /^\p{L}+(?:['’-]\p{L}+)*(?: \p{L}+(?:['’-]\p{L}+)*)?$/u;
/** Lowercase letters in syllables split by hyphens or spaces ("shiv-awn", "mah ree"). */
const SOUNDS_LIKE = /^\p{Ll}+(?:[- ]\p{Ll}+)*$/u;

/** The name, trimmed and single-spaced, when it is one a person goes by; else null. */
export function nameOf(name: string): string | null {
  const clean = name.trim().replace(/\s+/g, ' ');
  return clean.length <= MAX_CHARS && NAME.test(clean) ? clean : null;
}

/** The respelling, trimmed, when Sonic can read it as written; else null. */
export function soundsLikeOf(soundsLike: string): string | null {
  const clean = soundsLike.trim().replace(/\s+/g, ' ');
  return clean.length <= MAX_CHARS && SOUNDS_LIKE.test(clean) ? clean : null;
}

/** The store key for a name: case and apostrophe style don't make a second entry. */
export function nameSoundKey(name: string): string {
  return name.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, '_');
}
