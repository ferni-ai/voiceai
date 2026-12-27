/**
 * The live turn-shaping contract: what one read of a caller's turn tells the reply path.
 *
 * The one owner of the move and mood words. agents/personas (turn-understanding.ts,
 * caller-move.ts) and this context's projection read these types; none re-declares them.
 *
 * @module understanding/domain/understanding-contract
 */

/** What the caller's turn does, in the turn shape's terms. */
export type TurnMove = 'request' | 'about_ferni' | 'ack' | 'share' | 'lookup';

export type TurnMood =
  'venting' | 'tender' | 'bad_news' | 'funny' | 'surprise' | 'excited' | 'neutral';

export interface TurnUnderstanding {
  /** What the caller's turn does, in the turn-shape's terms. */
  move: TurnMove;
  /** Answering it well needs a tool (a timer, a reminder, music, a look-up, saving something). */
  needsTool: boolean;
  mood: TurnMood;
  /** The caller laughed or is clearly joking. */
  laughed: boolean;
  /** A friend would laugh at this. */
  laughFits: boolean;
  /** Light enough that Ferni could ask their take on something small in his own life. */
  adviceFits: boolean;
  /** They are wrapping up the call. */
  wantsToEnd: boolean;
  /** A one-to-three word reaction a friend might make while listening, or null. */
  reaction: string | null;
}
