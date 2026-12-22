/**
 * The crisis lines generateCrisisResponse (crisis-response.ts) reads for one crisis, in order:
 * the crisis type's own CRISIS_RESOURCES list, or severe_distress's when the type has none.
 *
 * A critical substance crisis ("I took too many pills") may be an overdose under way, so it
 * leads with 911 and 988 and puts Poison Control before SAMHSA: the order the spoken crisis
 * script gives (crisis-guard-replies.ts), emergency help first, then 988. The entries are the
 * table's own objects, found by name, never copies. A missing name logs one error (line names
 * only) and the lines that were found are still read, followed by the substance list, so a
 * renamed entry never leaves the reply with no line at all.
 *
 * Its own file because crisis-response.ts is over the 500-line limit. It takes the table as a
 * parameter and imports only types from crisis-response.ts, so neither reads the other at load.
 *
 * @module services/safety/crisis-resources-for-read
 */
import { createLogger } from '../../utils/safe-logger.js';
import type { CrisisSeverity, CrisisType } from './crisis-detection.js';
import type { CrisisResource } from './crisis-response.js';

const log = createLogger({ module: 'CrisisResourcesForRead' });

type ResourceTable = Readonly<Record<CrisisType, readonly CrisisResource[]>>;

/** The lines a critical substance crisis reads first, by CRISIS_RESOURCES name, in order. */
const CRITICAL_SUBSTANCE_FIRST = ['911', '988 Suicide & Crisis Lifeline', 'Poison Control'];

/** The first entry in the table with this name. crisis-lines.ts reads its lines through it. */
export function firstNamed(table: ResourceTable, name: string): CrisisResource | undefined {
  return Object.values(table)
    .flat()
    .find((r) => r.name === name);
}

export function resourcesForRead(
  table: ResourceTable,
  type: CrisisType,
  severity: CrisisSeverity
): readonly CrisisResource[] {
  const own = table[type] ?? table.severe_distress;
  if (type !== 'substance_crisis' || severity !== 'critical') return own;

  const first: CrisisResource[] = [];
  const missing: string[] = [];
  for (const name of CRITICAL_SUBSTANCE_FIRST) {
    const found = firstNamed(table, name);
    if (found) first.push(found);
    else missing.push(name);
  }
  if (missing.length > 0) {
    log.error({ missing }, 'Critical substance crisis lines missing from CRISIS_RESOURCES');
  }
  return [...first, ...own.filter((r) => !first.some((f) => f.name === r.name))];
}
