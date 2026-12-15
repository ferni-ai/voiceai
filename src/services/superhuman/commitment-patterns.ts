/**
 * Linguistic patterns for detecting caller commitments and target timeframes.
 * Extracted from commitment-keeper.ts to keep files modular and under the 500-line ratchet.
 *
 * @module services/superhuman/commitment-patterns
 */

import type { CommitmentType } from './commitment-keeper.js';

export interface CommitmentPatternRule {
  readonly pattern: RegExp;
  readonly type: CommitmentType;
  readonly weight: number;
}

export const COMMITMENT_PATTERNS: readonly CommitmentPatternRule[] = [
  // Strong intentions
  { pattern: /\bi('m| am) going to\b/i, type: 'intention', weight: 0.7 },
  { pattern: /\bi('ll| will)\b/i, type: 'intention', weight: 0.6 },
  {
    pattern:
      /\bill\s+(text|call|email|send|start|do|make|go|finish|talk|try|write|clean|work|meet|pay|fix|book|schedule|exercise|run|quit|stop|read)\b/i,
    type: 'intention',
    weight: 0.65,
  },
  { pattern: /\bi need to\b/i, type: 'intention', weight: 0.65 },
  { pattern: /\bi have to\b/i, type: 'intention', weight: 0.6 },
  { pattern: /\bi('ve| have) got to\b/i, type: 'intention', weight: 0.65 },
  { pattern: /\bi want to\b/i, type: 'intention', weight: 0.5 },

  // Gen-Z / casual slang & spoken contractions
  { pattern: /\bgonna\b/i, type: 'intention', weight: 0.65 },
  { pattern: /\bi('m| am)? ?gonna\b/i, type: 'intention', weight: 0.7 },
  { pattern: /\bfinna\b/i, type: 'intention', weight: 0.7 },
  { pattern: /\bboutta\b/i, type: 'intention', weight: 0.65 },
  { pattern: /\bdeadass (gonna|going to|finna)\b/i, type: 'intention', weight: 0.85 },
  { pattern: /\blowkey (need to|gotta|gonna)\b/i, type: 'intention', weight: 0.6 },
  { pattern: /\bhighkey (need to|gotta|gonna)\b/i, type: 'intention', weight: 0.7 },
  { pattern: /\bno cap,? i('m| am)?\b/i, type: 'intention', weight: 0.7 },
  { pattern: /\bi gotta\b/i, type: 'intention', weight: 0.65 },
  { pattern: /\b(i'mma|imma|ima)\b/i, type: 'intention', weight: 0.7 },
  { pattern: /\bfr fr\b/i, type: 'intention', weight: 0.5 },
  { pattern: /\bbet,\s*(i('ll| will|'m| am)?|ill)\b/i, type: 'promise', weight: 0.7 },

  // ESL / non-native speaker future constructions
  { pattern: /\bi (will|must) (to )?do\b/i, type: 'intention', weight: 0.6 },
  { pattern: /\bi must to\b/i, type: 'intention', weight: 0.55 },
  { pattern: /\bi am going for to\b/i, type: 'intention', weight: 0.65 },
  {
    pattern: /\btomorrow i (will |am |)(start|do|make|go|call|join|begin)\b/i,
    type: 'intention',
    weight: 0.65,
  },
  {
    pattern:
      /\b(next week|this week|starting monday|starting tomorrow|this month)\s+i('m| am)\s+\w+ing\b/i,
    type: 'intention',
    weight: 0.65,
  },
  { pattern: /\bi (am )?(make|do) (start|begin)\b/i, type: 'intention', weight: 0.55 },
  { pattern: /\bi (will |am )?definitely\b/i, type: 'intention', weight: 0.6 },

  // Conditional & temporal present-continuous intentions ("Once I finish X, I'm taking Y")
  {
    pattern:
      /\b(once|after|as soon as|when) i (finish|complete|wrap up|get through|submit)[^,.;!?]*,\s*i('m| am)\s+\w+ing\b/i,
    type: 'intention',
    weight: 0.7,
  },
  {
    pattern: /\bstarting my\b[^.!?]*\b(journey|routine|habit|plan|program|workout|diet)\b/i,
    type: 'goal',
    weight: 0.75,
  },
  { pattern: /\bthis is the (year|month|week|day) i\b/i, type: 'decision', weight: 0.8 },
  { pattern: /\bi('m| am) finally ready to\b/i, type: 'decision', weight: 0.75 },

  // Implicit / hedged intentions
  { pattern: /\bmaybe i should\b/i, type: 'intention', weight: 0.4 },
  { pattern: /\bi (keep|kept) telling myself\b/i, type: 'intention', weight: 0.5 },
  { pattern: /\bi (really )?(should|ought to)\b/i, type: 'intention', weight: 0.5 },

  // Indirect commitments
  {
    pattern: /\bconsider (it|that|the \w+) (as )?(good as )?done\b/i,
    type: 'promise',
    weight: 0.75,
  },
  { pattern: /\bsay less\b/i, type: 'intention', weight: 0.65 },
  { pattern: /\bi got (you|this|it)\b/i, type: 'intention', weight: 0.6 },
  { pattern: /\b(say no more|no need to ask twice)\b/i, type: 'promise', weight: 0.7 },
  { pattern: /\b(count on|you can count on) (me|it)\b/i, type: 'promise', weight: 0.8 },
  { pattern: /\bi('ll|'d) bet (i'm|i am|i'll)\b/i, type: 'intention', weight: 0.55 },

  // Archaic / formal / British & Australian dialect
  { pattern: /\bupon the morrow\b/i, type: 'intention', weight: 0.55 },
  { pattern: /\bi shall\b/i, type: 'intention', weight: 0.65 },
  {
    pattern: /\bshall (find|ensure|complete|deliver|ring|call|write|start)\b/i,
    type: 'intention',
    weight: 0.6,
  },
  { pattern: /\bby (eod|end of day|close of business|cob)\b/i, type: 'intention', weight: 0.7 },
  { pattern: /\bme (finish|do|make|complete|send)\b/i, type: 'intention', weight: 0.55 },
  { pattern: /\bno (you )?worry\b/i, type: 'promise', weight: 0.5 },

  // Double negative patterns
  { pattern: /\bnot as (though|if) i('m| am)? not\b/i, type: 'intention', weight: 0.6 },
  { pattern: /\bi('m| am) not not going to\b/i, type: 'intention', weight: 0.6 },
  {
    pattern: /\bit('s| is) not (like|that) i (won't|wouldn't)\b/i,
    type: 'intention',
    weight: 0.55,
  },

  // Formal / legal patterns
  { pattern: /\b(hereby|herewith) (undertake|commit|agree)\b/i, type: 'promise', weight: 0.7 },
  { pattern: /\bthe undersigned\b/i, type: 'promise', weight: 0.65 },
  { pattern: /\bensure (the|that|its)\b/i, type: 'intention', weight: 0.55 },
  { pattern: /\bfacilitate (the|delivery|completion)\b/i, type: 'intention', weight: 0.55 },
  { pattern: /\bprior to (the|conclusion|end)\b/i, type: 'intention', weight: 0.5 },

  // UK / AU slang
  { pattern: /\bgive it a (fair )?crack\b/i, type: 'intention', weight: 0.6 },
  { pattern: /\bshe'll be (right|apples)\b/i, type: 'promise', weight: 0.55 },
  { pattern: /\bno worries,? (i'll|i will)\b/i, type: 'promise', weight: 0.7 },

  // Additional ESL patterns
  { pattern: /\bi am will be\b/i, type: 'intention', weight: 0.5 },
  { pattern: /\bi am the person who (does|will)\b/i, type: 'intention', weight: 0.55 },
  { pattern: /\bby the time of\b/i, type: 'intention', weight: 0.5 },

  // Promises
  { pattern: /\bi promise\b/i, type: 'promise', weight: 0.9 },
  { pattern: /\bi swear\b/i, type: 'promise', weight: 0.85 },
  { pattern: /\bi commit to\b/i, type: 'promise', weight: 0.9 },
  { pattern: /\bon god\b/i, type: 'promise', weight: 0.8 },

  // Goals
  { pattern: /\bmy goal is\b/i, type: 'goal', weight: 0.8 },
  { pattern: /\bi('m| am) working on\b/i, type: 'goal', weight: 0.6 },
  { pattern: /\bi('m| am) trying to\b/i, type: 'experiment', weight: 0.5 },

  // Boundaries
  { pattern: /\bi need to stop\b/i, type: 'boundary', weight: 0.7 },
  { pattern: /\bi('m| am) done with\b/i, type: 'boundary', weight: 0.75 },
  { pattern: /\bno more\b/i, type: 'boundary', weight: 0.6 },

  // Conversations
  { pattern: /\bi need to (talk|speak) to\b/i, type: 'conversation', weight: 0.8 },
  { pattern: /\bi('m| am) going to (tell|ask|confront)\b/i, type: 'conversation', weight: 0.75 },
  {
    pattern: /\bi have to have (a|that)( \w+)? conversation\b/i,
    type: 'conversation',
    weight: 0.85,
  },
  {
    pattern: /\bi need to have (a|that)( \w+)? conversation\b/i,
    type: 'conversation',
    weight: 0.85,
  },

  // Decisions
  { pattern: /\bi('ve| have) decided\b/i, type: 'decision', weight: 0.85 },
  { pattern: /\bi('m| am) going to (quit|leave|end)\b/i, type: 'decision', weight: 0.8 },
  {
    pattern: /\bi('m| am) going to start (my own|a) (business|company|practice)/i,
    type: 'decision',
    weight: 0.85,
  },
  { pattern: /\bthat('s| is) it,? i('m| am)\b/i, type: 'decision', weight: 0.7 },
];

export const TIME_PATTERNS: ReadonlyArray<{
  readonly pattern: RegExp;
  readonly daysFromNow: number;
}> = [
  { pattern: /\btoday\b/i, daysFromNow: 0 },
  { pattern: /\btonight\b/i, daysFromNow: 0 },
  { pattern: /\btomorrow\b/i, daysFromNow: 1 },
  { pattern: /\bthis week\b/i, daysFromNow: 5 },
  { pattern: /\bnext week\b/i, daysFromNow: 10 },
  { pattern: /\bthis weekend\b/i, daysFromNow: 4 },
  {
    pattern: /\b(by|starting) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
    daysFromNow: 7,
  },
  { pattern: /\bsoon\b/i, daysFromNow: 3 },
];
