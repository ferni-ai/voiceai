/**
 * Keep stored world facts (WORLD_FACTS_IN_CALL) out of crisis replies when
 * CRISIS_NO_MEMORY_RECALL=on (#4646).
 *
 * World facts describe where the caller's life stands (job, people, plans).
 * On an ordinary turn, they ride the turn reminder as before. On a held turn
 * (crisis-guided reply, risk noted on the call, or missing call id), with
 * CRISIS_NO_MEMORY_RECALL=on, they are withheld and only a count is logged
 * (never fact values, caller names, or quotes).
 *
 * @module agents/personas/crisis-world-facts
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { crisisNoMemoryRecallOn } from '../processors/turn-processor/crisis-memory-recall.js';

const log = createLogger({ module: 'CrisisWorldFacts' });

/**
 * Filter stored world facts for this turn's request: returns them unchanged on
 * an ordinary turn or when CRISIS_NO_MEMORY_RECALL is off, and withholds them
 * on a crisis-held turn (logging only the withheld count).
 */
export function withoutHeldWorldFacts(
  facts: string[],
  held: boolean,
  env: Env = process.env
): string[] {
  if (!held || !crisisNoMemoryRecallOn(env)) return facts;
  const count = facts.filter(Boolean).length;
  if (count > 0) log.info({ held: count }, 'CRISIS_WORLD_FACTS_HELD');
  return [];
}
