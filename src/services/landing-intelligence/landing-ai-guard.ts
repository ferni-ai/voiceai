/**
 * What a visitor types into the landing page's AI boxes (persona previews and
 * the smart FAQ) is checked before any model sees it. Words that read as a
 * crisis get one fixed reply that points to 988, never a generated one: the
 * page knows nothing about the person and can't stay with them.
 *
 * @module services/landing-intelligence/landing-ai-guard
 */

import { LANDING_CRISIS_LINE, LANDING_CRISIS_REPLY, scoreCrisisLanguage } from '../safety/index.js';

export { LANDING_CRISIS_LINE, LANDING_CRISIS_REPLY };

/** The fixed 988 reply when the visitor's words read as a crisis, else null. */
export function landingCrisisReply(text: string): string | null {
  return scoreCrisisLanguage(text).isCrisis ? LANDING_CRISIS_REPLY : null;
}
