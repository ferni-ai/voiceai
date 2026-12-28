/**
 * Deduplicated quirk variety selection and humanizing-moment composition
 * extracted from `BundleRuntimeEngine`.
 */

import {
  getSessionVarietyTracker,
  type PersonalityExpression,
  type ThemeCategory,
} from '../../services/session-variety-tracker.js';
import { pickContradiction, pickGuiltyAdmission, pickRegret } from './runtime-inner-world.js';
import { pickMentorQuote, pickSignaturePhrase } from './runtime-embodied-presence.js';
import type { BundleInnerWorld, BundleSensoryWorld } from './types.js';

export function selectQuirkItem(
  items: string[] | undefined,
  idPrefix: string,
  fallbackTheme: ThemeCategory,
  sessionId?: string
): string | null {
  if (!items?.length) return null;

  if (sessionId) {
    const tracker = getSessionVarietyTracker();
    const expressions = items.map((content, i): PersonalityExpression => ({
      id: `${idPrefix}-${i}`,
      theme: tracker.detectTheme(content) || fallbackTheme,
      content,
    }));
    const selected = tracker.selectWithVariety(sessionId, expressions);
    return selected?.content || null;
  }

  return items[Math.floor(Math.random() * items.length)] ?? null;
}

export function pickHumanizingMoment(
  innerWorld: BundleInnerWorld | null,
  sensoryWorld: BundleSensoryWorld | null
): { type: string; content: string } | null {
  const options: Array<() => { type: string; content: string } | null> = [
    () => {
      const admission = pickGuiltyAdmission(innerWorld);
      return admission ? { type: 'vulnerability', content: admission } : null;
    },
    () => {
      const contradiction = pickContradiction(innerWorld);
      return contradiction
        ? { type: 'contradiction', content: `${contradiction.belief}, but ${contradiction.but}` }
        : null;
    },
    () => {
      const regret = pickRegret(innerWorld);
      return regret ? { type: 'regret', content: regret } : null;
    },
    () => {
      const phrase = pickSignaturePhrase(sensoryWorld);
      return phrase ? { type: 'signature', content: phrase } : null;
    },
    () => {
      const mentor = pickMentorQuote(sensoryWorld);
      return mentor
        ? { type: 'mentor', content: `${mentor.mentor} once told me: "${mentor.quote}"` }
        : null;
    },
  ];

  const shuffled = options.sort(() => Math.random() - 0.5);
  for (const option of shuffled) {
    const result = option();
    if (result) return result;
  }

  return null;
}
