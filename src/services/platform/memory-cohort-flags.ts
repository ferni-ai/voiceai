/**
 * The memory flags a cohort or an override may set, spread into COHORT_FLAGS
 * (cohort-flags.ts) and kept here with when each is read. Each read was checked:
 * it runs after applyCallerFlags and is never cached across calls, or it runs
 * after the call and asks per person.
 *
 * @module services/platform/memory-cohort-flags
 */
export const MEMORY_COHORT_FLAGS = [
  // Read on each turn's persona context, never at boot (intelligence-builders.ts getPersonaBuilder
  // and isBriefedArrival, peter-research-insights :253); the cache holds the loaded builder only.
  'PERSONA_BRIEFING_ALEX',
  'PERSONA_BRIEFING_JORDAN',
  'PERSONA_BRIEFING_MAYA',
  'PERSONA_BRIEFING_NAYAN',
  'PERSONA_BRIEFING_PETER_HANDOFF',
  'HANDOFF_DESK', // read at each handoff (orchestrator.ts writeDesk), never at boot
  // Read when a memory tool runs and on each turn's nearest-facts search, never at boot
  // (remembered-facts.ts, honest-memory.ts, stored-fact-vectors.ts).
  'REMEMBER_TO_RECALL',
  'MEMORY_TOOLS_HONEST',
  // The UI server's text chat asks per person, never process.env (chat-remember-to-recall.ts).
  'CHAT_REMEMBER_TO_RECALL',
  // After the call, per person: dualWriteFacts reads both through personFlagOn or envForCaller
  // (facts-dual-write.ts).
  'FACTS_DUAL_WRITE',
  'MEMORY_FACTS',
  // Wave 2/10/H0 per-caller & per-tool rollout switches: read per call / per tool / after call,
  // never cached at boot (ontology entity-writer, facts-dual-write, outbound-gate, saga-runner,
  // life-outcome-ledger).
  'ONTOLOGY_CORE',
  'ONTOLOGY_CLAIM_V2',
  'UNIFIED_ACTION_GATE',
  'SAGA_COMPENSATING_ROLLBACK',
  'LIFE_OUTCOME_LEDGER',
] as const;
