/**
 * The caller's own reason for a follow-up, as a source may pass it on (FOLLOW_THROUGH_REASONS).
 * Kept only when it is short enough to say back whole (no cut-off words put in their mouth), holds
 * no secret (the span guard's rule), doesn't talk to the model, and isn't about a topic they asked
 * Ferni to forget. Anything else is dropped, never the follow-up itself.
 *
 * @module services/stores/follow-up-reason
 */

import { WHY_MAX } from '../follow-through/index.js';
import { isDirective } from '../superhuman/commitment-guard.js';
import { hasSecret } from '../superhuman/commitment-span-guard.js';
import { isForgotten } from '../../memory/recall/session-recall.js';

export function screenedReason(raw: unknown, forgotten: readonly string[]): string | undefined {
  const why = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!why || why.length > WHY_MAX) return undefined;
  if (hasSecret(why) || isDirective(why) || isForgotten(why, forgotten)) return undefined;
  return why;
}
