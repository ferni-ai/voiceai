/**
 * What each sidekick becomes when Ferni acts it out (the sidekickActing switch).
 *
 * Every prop is a stroke drawing (Lucide geometry, 24 x 24), so it can draw
 * itself on stroke by stroke and off again (SF Symbols 7's Draw On / Draw Off).
 * Each prop has one small act of its own, so a note never moves like a dice
 * (Pixar's secondary action), and a word only where the shape could be misread
 * (NN/g; the 2026-12-05 review's row C). No prop ever adds a feature to his
 * face: expression stays shape and motion only (Seth, 2026-12-08).
 *
 * Pure data and pure rules, no DOM.
 *
 * @module ui/sidekick-acting/props
 */

/** The one small thing a prop does once it has drawn on. */
export type PropAct =
  | 'settle' // drops a little and settles, like a bookmark slipped in
  | 'bob' // two bobs with a tilt, like a note on the beat
  | 'tumble' // one tumble, then lands with a squash
  | 'scribble' // a few quick strokes back and forth, like writing
  | 'glow' // brightens once, like a bulb switching on
  | 'sway' // swings slowly side to side, like a falling leaf
  | 'breathe'; // swells and eases back, slowly

export interface ActingProp {
  /** Inner SVG paths, stroke only, 24 x 24 viewBox. */
  readonly paths: string;
  readonly act: PropAct;
  /** i18n key of the word shown under him, only where the shape could be misread. */
  readonly wordKey?: string;
}

const BOOKMARK = '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>';
const NOTE =
  '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>';
const DICE =
  '<rect width="16" height="16" x="4" y="4" rx="3"/><path d="M9 9h.01"/><path d="M15 15h.01"/><path d="M12 12h.01"/>';
const PEN =
  '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>';
const BULB =
  '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>';
const LEAF =
  '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>';
const RING = '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>';
const PEOPLE =
  '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 21a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18.5 14.5A6.5 6.5 0 0 1 21.5 21"/>';

/**
 * Sidekick icon name -> its acted prop. Icons not listed keep their own drawing
 * (passed in by the caller) with the gentle 'breathe' act.
 */
export const ACTING_PROPS: Readonly<Record<string, ActingProp>> = {
  bookmark: { paths: BOOKMARK, act: 'settle', wordKey: 'sidekicks.remembering' },
  music: { paths: NOTE, act: 'bob' },
  headphones: { paths: NOTE, act: 'bob' },
  dice: { paths: DICE, act: 'tumble' },
  gamepad: { paths: DICE, act: 'tumble' },
  pen: { paths: PEN, act: 'scribble', wordKey: 'sidekicks.journal' },
  lightbulb: { paths: BULB, act: 'glow' },
  leaf: { paths: LEAF, act: 'sway' },
  wind: { paths: RING, act: 'breathe', wordKey: 'sidekicks.breathe' },
  hand: { paths: PEOPLE, act: 'settle', wordKey: 'sidekicks.handingOff' },
};

/** Icons that add nothing once he acts: the new persona's own arrival says it. */
export const SKIPPED_WHEN_ACTING: ReadonlySet<string> = new Set(['sparkle']);

/** Inner paths of a full `<svg>` string, for icons with no acted prop. */
export function innerPaths(svg: string): string {
  const match = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(svg);
  return match?.[1] ?? '';
}

// ----------------------------------------------------------------------------
// Restraint: a prop is rare, or it stops meaning anything
// ----------------------------------------------------------------------------

/** No prop within this long of the last one. */
export const PROP_GAP_MS = 20_000;
/** The same prop at most once in this long. */
export const SAME_PROP_GAP_MS = 120_000;
/** Cues the person started themselves (a game, a journal entry, a breath): never held back. */
const ASKED_FOR: ReadonlySet<string> = new Set(['dice', 'gamepad', 'pen', 'wind', 'leaf', 'hand']);

export interface PropHistory {
  lastAt: number | null;
  lastByIcon: ReadonlyMap<string, number>;
}

/** Whether a prop may show now, given when props last showed. */
export function propAllowed(icon: string, now: number, history: PropHistory): boolean {
  if (ASKED_FOR.has(icon)) return true;
  if (history.lastAt !== null && now - history.lastAt < PROP_GAP_MS) return false;
  const same = history.lastByIcon.get(icon);
  return same === undefined || now - same >= SAME_PROP_GAP_MS;
}
