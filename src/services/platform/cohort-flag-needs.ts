/**
 * Cohort flags that do nothing unless other cohort flags are on too, split from
 * cohort-flags.ts (which re-exports both) to keep that file under its size limit.
 *
 * @module services/platform/cohort-flag-needs
 */
import type { CohortFlag } from './cohort-flags.js';

/**
 * A switch that does nothing unless these are on too (the memory stack
 * builds on itself). WORLD_MODEL_TEMPORAL also needs AFTER_CALL_EXTRACTION,
 * which is the agent's own (it is read after the call and feeds commitments).
 */
export const COHORT_FLAG_NEEDS: Partial<Record<CohortFlag, CohortFlag[]>> = {
  RECALL_EPISODES: ['SEMANTIC_RECALL'],
  RECALL_VECTOR_INDEX: ['SEMANTIC_RECALL'],
  WORLD_FACTS_IN_CALL: ['WORLD_MODEL_TEMPORAL'],
  FOLLOW_THROUGH_TEXTS: ['FOLLOW_THROUGH_IMPORT'], // texts send follow-ups the import wrote
  OUTREACH_PONDERED_NOTES: ['PONDERING'], // notes send what pondering wrote
  TURN_MEMORY_RERANK: ['TURN_MEMORY_RRF_SCALE'], // the judge reads the rescaled cosines
  DATES_IN_HELLO: ['DATES_THAT_MATTER', 'WORLD_MODEL_TEMPORAL'], // the hello raises dates they store
  FACTS_DUAL_WRITE: ['MEMORY_FACTS'], // the writer proposes nothing while the facts store is off
  NATURAL_COURSE_CHANGE: ['BARGE_IN_ACK_WORDS'], // it picks the phrase; that flag adds any at all
};

/** Flags set on whose prerequisites are not: "RECALL_EPISODES needs SEMANTIC_RECALL". */
export function missingPrerequisites(flags: Record<string, string | undefined>): string[] {
  const out: string[] = [];
  for (const [flag, needs] of Object.entries(COHORT_FLAG_NEEDS)) {
    if (flags[flag] !== 'on') continue;
    const missing = (needs ?? []).filter((n) => flags[n] !== 'on');
    if (missing.length > 0) out.push(`${flag} needs ${missing.join(', ')}`);
  }
  return out;
}
