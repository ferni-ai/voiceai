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
import {
  worldFactLinesFor,
  worldFactsNoteFor,
} from '../../intelligence/world-model/temporal/in-call-load.js';
import { createLogger } from '../../utils/safe-logger.js';
import { crisisNoMemoryRecallOn } from '../processors/turn-processor/crisis-memory-recall.js';

const log = createLogger({ module: 'CrisisWorldFacts' });

export interface WorldFactsOptions {
  readonly packet: boolean;
  /** True when the turn has crisis guidance, risk noted on the call, or no call id. */
  readonly held: boolean;
}

/**
 * The world-fact lines (or legacy single note) for this turn's request, or none
 * when the turn is crisis-held and CRISIS_NO_MEMORY_RECALL=on.
 */
export function worldFactsFor(
  caller: Parameters<typeof worldFactLinesFor>[0],
  lifeAt: Parameters<typeof worldFactLinesFor>[1],
  { packet, held }: WorldFactsOptions,
  env: Env = process.env
): string[] {
  const facts = packet ? worldFactLinesFor(caller, lifeAt) : [worldFactsNoteFor(caller, lifeAt)];
  if (!held || !crisisNoMemoryRecallOn(env)) return facts;
  const count = facts.filter(Boolean).length;
  if (count > 0) log.info({ held: count }, 'CRISIS_WORLD_FACTS_HELD');
  return [];
}
