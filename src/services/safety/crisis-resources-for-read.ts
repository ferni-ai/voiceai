/**
 * The resources a crisis read offers, in order. resources[0] is the one both readers use: the
 * spoken reply names it and the LLM injection writes it as "Resource if appropriate".
 *
 * A read that carries any suicidal or self-harm signal leads with 988, whatever type won the
 * read: a suicidal line that also names a relapse or an overdose must still hear 988. 911 is
 * never displaced; 988 then comes second. Nothing is dropped: the winning type's own lines
 * follow, deduped by name. With no such signal the winning type's list is returned as is.
 */
import type { CrisisSignal, CrisisType } from './crisis-detection.js';
import type { CrisisResource } from './crisis-response.js';

const LEADS_WITH_988: ReadonlySet<CrisisType> = new Set(['suicidal_ideation', 'self_harm']);
const EMERGENCY_LINE = '911';

export function resourcesForRead(
  type: CrisisType,
  signals: readonly CrisisSignal[],
  table: Readonly<Record<CrisisType, CrisisResource[]>>
): CrisisResource[] {
  const own = table[type] ?? table.severe_distress;
  const ideation = signals.find((s) => LEADS_WITH_988.has(s.type));
  if (!ideation) return own;
  // That type's own 988 entry, from the table: never a copy.
  const lifeline = table[ideation.type][0];
  // A type that already leads with 988 keeps its own entry and description.
  if (own[0]?.name === lifeline.name) return own;
  const rest = own.filter((r) => r.name !== lifeline.name);
  if (rest[0]?.name === EMERGENCY_LINE) return [rest[0], lifeline, ...rest.slice(1)];
  return [lifeline, ...rest];
}
