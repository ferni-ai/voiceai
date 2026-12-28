/**
 * Talk acts: how far the head moves for the conversation's small moments when
 * mood acting is on (Luxo round 2, A2). The beat on his own stressed words,
 * the nod with his "mm-hmm", and the lift when the turn changes all run today
 * (speech-beats.ts, listen-nods.ts, spring-body.ts) but at 1-2 px. These are
 * the same moments at the size round 2 showed, played on mood acting's head
 * springs, so they add to the mood's pose and settle with its tempo.
 *
 * Peaks are fractions of the head's size (y down is positive) and degrees.
 * The runtime turns a peak into a velocity kick on the channel's spring, so a
 * heavy mood's slow spring moves as far as a light one's, just more slowly.
 */

import type { TalkCueName } from './mood-acting-hook.js';
import type { MoodActName } from './mood-acts.js';

export type TalkCue = TalkCueName;

export interface TalkPeaks {
  y: number;
  rotateDeg: number;
  stretch: number;
}

/** Beats are bigger while he is delighted or proud: he bounces when he is pleased. */
const BEAT_BOOST: Partial<Record<MoodActName, number>> = { delighted: 1.6, proud: 1.35 };

/**
 * The peaks for one cue. `level` is the beat's strength (0-1), `side` the
 * beat's tilt side, `scale` the chosen strength (gentle 0.6, lively 1, bold 1.4).
 */
export function talkPeaks(
  cue: TalkCue,
  mood: MoodActName,
  level: number,
  side: 1 | -1,
  scale: number
): TalkPeaks {
  const peaks = (y: number, rotateDeg: number, stretch = 0): TalkPeaks => ({
    y: y * scale,
    rotateDeg: rotateDeg * scale,
    stretch: stretch * scale,
  });
  switch (cue) {
    case 'beat': {
      const boost = BEAT_BOOST[mood] ?? 1;
      const lift = 0.012 + 0.014 * Math.max(0, Math.min(1, level));
      return peaks(lift * boost, side * 0.9 * boost);
    }
    case 'nod':
      return peaks(0.035, 0.5);
    case 'turnFerni':
      return peaks(-0.035, 0, 0.03);
    case 'turnUser':
      return peaks(0.008, -1.4);
  }
}
