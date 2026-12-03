/**
 * "Where their life stands" (WORLD_FACTS_IN_CALL, in-call-load.ts) never reaches a crisis reply
 * when CRISIS_NO_MEMORY_RECALL is on.
 *
 * The world facts are built from what is stored about the caller (their job, their plans), and
 * ride the turn reminder on every request, a crisis-guided one included. With the flag on, a
 * turn exits-held.ts holds (a reply with crisis guidance, or any turn of a call with crisis risk
 * noted; a call whose risk can't be read is held too) carries none, in the legacy note or the
 * context packet: a crisis reply speaks only from what the caller says now
 * (crisis-memory-recall.ts; the owner's ruling of 2026-11-26). Ordinary turns, and every turn
 * with the flag off, are unchanged.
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

type LifeAt = Parameters<typeof worldFactsNoteFor>[1];

/**
 * The world facts for this turn's reminder: the packet's lines, or the legacy note as one line;
 * none on a turn whose exits are held (exits-held.ts) with CRISIS_NO_MEMORY_RECALL on.
 */
export function worldFactsFor(
  call: object | undefined,
  lifeAt: LifeAt,
  turn: { packet: boolean; held: boolean },
  env: Env = process.env
): string[] {
  const facts = turn.packet ? worldFactLinesFor(call, lifeAt) : [worldFactsNoteFor(call, lifeAt)];
  if (!turn.held || !crisisNoMemoryRecallOn(env)) return facts;
  const held = facts.filter(Boolean).length;
  if (held > 0) log.info({ held }, 'CRISIS_WORLD_FACTS_HELD'); // a count, never the facts
  return [];
}
