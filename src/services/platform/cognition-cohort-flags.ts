/**
 * The thinking flags a cohort or an override may set, spread into COHORT_FLAGS
 * (cohort-flags.ts) and kept here with when each is read. Each read runs after
 * applyCallerFlags and is never cached across calls, so the nightly sweep can arm
 * them for one eval caller (docs/plans/2026-11-26-nightly-flag-arms.md) and a
 * cohort can try them before the agent's own flag goes on.
 *
 * THEORY_OF_MIND and MIND_NOTE_PREDICTION are read mid-call from process.env and
 * after the call through envForCaller (agents/theory-of-mind-register.ts), never
 * from the next caller's applied flags.
 *
 * @module services/platform/cognition-cohort-flags
 */
export const COGNITION_COHORT_FLAGS = [
  // Read on each turn's request, never at boot (agents/personas/fast-lane-style-brief.ts).
  'FAST_LANE_KEEP_STYLE',
  // Read on each turn's request, never at boot (fast-lane.ts, fast-lane-compact-reminder.ts).
  'CASUAL_DEPTH',
  // Read on each turn's request, never at boot (agents/personas/fast-lane-compact-reminder.ts).
  'TOLD_NOTE_SURVIVES_COMPACT',
  // Read on each reply's told record, never at boot (agents/personas/self-story.ts).
  'SELF_STORY_PAST_NARRATION',
  // Read when a persona is set up, after applyCallerFlags (turn-observers.ts installDeliberation).
  'DELIBERATION',
  // Read as each caller turn is shaped, never at boot (agents/personas/turn-length.ts).
  'ONE_REPLY_LENGTH',
  // Read as each reply is recorded on the turn receipt (agents/personas/cut-reply-guard.ts).
  'REPEAT_REPORT_NARROW_SAFETY',
  // Read when a persona is set up: the model by geminiThink, the wait by the Deliberator.
  'DELIBERATION_DEEP',
  // Read when a persona is set up (agent-setup.ts startCallSheet via call-sheet/index.ts).
  'PERSON_MODEL_READ',
  // Read on each turn's request, never at boot (caller-words-last.ts, notes-before-words.ts).
  'CALLER_WORDS_LAST',
  'DIRECTOR_NOTES_BEFORE_WORDS',
  // Read when a persona is set up (agent-setup.ts mind note) and after the call via envForCaller.
  'THEORY_OF_MIND',
  'MIND_NOTE_PREDICTION',
] as const;
