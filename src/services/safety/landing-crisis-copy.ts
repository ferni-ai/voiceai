/**
 * What ferni.ai's public AI boxes (persona previews, the smart FAQ) say about
 * crisis help. The page knows nothing about the visitor and can't stay with
 * them, so it points to 988 in fixed words and never lets a model write this.
 *
 * @module services/safety/landing-crisis-copy
 */

/** The one line the landing copy uses wherever it names crisis help. */
export const LANDING_CRISIS_LINE = "If you're in crisis in the US, call or text 988, any hour.";

/** The fixed reply when a visitor's words read as a crisis. */
export const LANDING_CRISIS_REPLY =
  "I'm really glad you said something. I'm not the right help for this, but people are, right now: in the US, call or text 988, any hour. Anywhere else, please call your local emergency number.";
