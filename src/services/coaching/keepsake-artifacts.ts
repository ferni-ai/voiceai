/**
 * Keepsake Artifacts (KEEPSAKE_ARTIFACTS):
 * 1. Post-call "What shifted today" 3-line card (re-readable, grounded, concise).
 * 2. Monthly "Who you're becoming" narrative letter celebrating real growth,
 *    completed commitments, obstacles overcome, and shared moments.
 *
 * Privacy & safety:
 * - Suppressed on crisis calls or empty/trivial calls.
 * - Filters out any line touching forgottenTopics.
 * - Obeys voice text rules (no em dashes or ellipses).
 *
 * @module services/coaching/keepsake-artifacts
 */

import { isForgotten } from '../../memory/index.js';

export interface WhatShiftedInput {
  readonly sessionId: string;
  readonly dateIso: string;
  readonly mainTopic: string;
  readonly shiftObserved: string;
  readonly tinyNextStep?: string;
  readonly crisisCall?: boolean;
  readonly forgottenTopics?: readonly string[];
}

export interface WhatShiftedCard {
  readonly sessionId: string;
  readonly dateIso: string;
  readonly title: string;
  readonly whatWeNamed: string;
  readonly whatShifted: string;
  readonly oneTinyStep: string | null;
}

export interface MonthlyBecomingInput {
  readonly userId: string;
  readonly callerName: string;
  readonly monthLabel: string; // e.g. "December 2026"
  readonly completedCommitments: readonly string[];
  readonly recurringThemes: readonly string[];
  readonly momentsOfCourage: readonly string[];
  readonly sharedLoreBits?: readonly string[];
  readonly forgottenTopics?: readonly string[];
}

export interface MonthlyBecomingLetter {
  readonly userId: string;
  readonly monthLabel: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly evidenceCount: number;
}

function cleanText(raw: string): string {
  return raw
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/…|\.{3,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build a 3-line post-call "What shifted today" keepsake card, or null if
 * suppressed by crisis, empty content, or forgotten-topic rules.
 */
export function buildWhatShiftedCard(input: WhatShiftedInput): WhatShiftedCard | null {
  if (input.crisisCall) return null;
  const forgotten = input.forgottenTopics ?? [];
  const topic = cleanText(input.mainTopic);
  const shift = cleanText(input.shiftObserved);
  if (!topic || !shift) return null;
  if (isForgotten(topic, forgotten) || isForgotten(shift, forgotten)) return null;

  const rawStep = input.tinyNextStep ? cleanText(input.tinyNextStep) : '';
  const safeStep = rawStep && !isForgotten(rawStep, forgotten) ? rawStep : null;

  return {
    sessionId: input.sessionId,
    dateIso: input.dateIso,
    title: 'What shifted today',
    whatWeNamed: topic,
    whatShifted: shift,
    oneTinyStep: safeStep,
  };
}

/**
 * Build a monthly "Who you're becoming" narrative letter grounded strictly in
 * concrete wins, courage moments, and themes from the caller's own month.
 * Returns null if there is not enough grounded evidence (never invents fluff).
 */
export function buildMonthlyBecomingLetter(
  input: MonthlyBecomingInput
): MonthlyBecomingLetter | null {
  const forgotten = input.forgottenTopics ?? [];
  const keep = (items: readonly string[] | undefined): string[] =>
    (items ?? []).map(cleanText).filter((s) => s.length > 0 && !isForgotten(s, forgotten));

  const wins = keep(input.completedCommitments);
  const courage = keep(input.momentsOfCourage);
  const themes = keep(input.recurringThemes);
  const lore = keep(input.sharedLoreBits);
  const evidenceCount = wins.length + courage.length;

  if (evidenceCount < 2) return null;

  const name = cleanText(input.callerName) || 'Friend';
  const month = cleanText(input.monthLabel);
  const paragraphs: string[] = [];

  paragraphs.push(
    `${name}, looking back at ${month}, it is easy to rush straight to the next goal and miss how much you actually moved.`
  );

  if (wins.length > 0) {
    const sample = wins.slice(0, 3).join(', ');
    paragraphs.push(
      `You followed through on ${wins.length} real ${wins.length === 1 ? 'commitment' : 'commitments'} this month, including ${sample}. That is not luck. That is evidence of who you are becoming.`
    );
  }

  if (courage.length > 0) {
    paragraphs.push(
      `What stood out most was your honesty when it counted: ${courage.slice(0, 2).join(' and ')}.`
    );
  }

  if (themes.length > 0) {
    const closingLore = lore.length > 0 ? ` Even with ${lore[0]} along the way.` : '';
    paragraphs.push(
      `The thread running through ${month} was ${themes.slice(0, 2).join(' and ')}.${closingLore} Keep building gently from here.`
    );
  }

  return {
    userId: input.userId,
    monthLabel: month,
    title: `Who you are becoming (${month})`,
    paragraphs,
    evidenceCount,
  };
}
