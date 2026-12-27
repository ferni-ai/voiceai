/**
 * Turn understanding: one closed-set reading of each caller turn, meant to
 * replace the per-feature regexes and word lists. Shadow only for now.
 *
 * @module understanding
 */
export * from './schema.js';
export * from './reader.js';
export * from './llm-teacher.js';
export * from './compare.js';
export { clash } from './teacher-prompts.js';
// When a caller's words put a time, on their own calendar (memory's fact validity, #4664)
export {
  eventState,
  resolveTime,
  sentenceTense,
  warmTemporalParser,
  type EventState,
  type ResolvedTime,
} from './temporal/index.js';
export {
  classifyTurnSinglePass,
  type ReadOnlyLookupHint,
  type SinglePassClassifierOptions,
  type SinglePassTurnClassification,
} from './single-pass-classifier.js';
export { projectTurnReadingToUnderstanding } from './domain/project-turn-reading.js';
export type { TurnMood, TurnMove, TurnUnderstanding } from './domain/understanding-contract.js';
