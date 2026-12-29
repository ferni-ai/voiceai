/**
 * The voice-expression flags a cohort or an override may set, spread into COHORT_FLAGS
 * (cohort-flags.ts) and kept here with when each is read. Each read runs after
 * applyCallerFlags, from process.env as applied, and is never cached across calls, so the
 * nightly can arm them for one eval caller (docs/plans/2026-11-26-nightly-flag-arms.md) and a
 * test caller can hear them on dev while every other dev call keeps the agent's own values.
 *
 * NAME_GATE_V2 stays out: its scripted-line gate is installed when the session is created
 * (call-session.ts, session-creator.ts), and it runs in the crisis lane's reply path.
 *
 * @module services/platform/expression-cohort-flags
 */
export const EXPRESSION_COHORT_FLAGS = [
  // Read each time a backchannel is picked, never at boot: pickContextualBackchannel
  // (backchannel-context.ts), the breath-valley arbiter's pickFreshToken and the v5 hub's
  // valence read (breath-valley-backchannel.ts, frontier-v5-frame-hub.ts), all from process.env.
  'LIVING_BACKCHANNEL_V2',
  // Read when a tool wait's line is due (never-silent-tool-wait.ts resolveWaitLine) and when the
  // mind-paced bridge speaks (mind-paced-bridge.ts), never at boot.
  'HUMAN_SPONTANEOUS_SPEECH',
  // Read on each acknowledgment after a barge-in (speech-wrapper.ts getBargeInAcknowledgment),
  // the same read as BARGE_IN_ACK_WORDS, which it needs.
  'NATURAL_COURSE_CHANGE',
  // Read on each reply's stream: the name gate (name-gate.ts withNameGate) and the TTS
  // gateway's falling vocative (name-intonation.ts withFallingVocative). Needs the agent's own
  // NAME_GATE and NAME_FALLING_INTONATION on.
  'NAME_FALLING_SPLIT',
  // Read at each handoff (handoff-own-words.ts handoverLine).
  'HANDOFF_OWN_WORDS',
  // Read as each reply streams (sonic-micro-disfluency.ts withSonicMicroDisfluency) and as each
  // turn's notes are built (human-micro-speech.ts, beyond-frontier-human-behaviors.ts). Needs the
  // agent's own SONIC_MICRO_DISFLUENCY on for the replies.
  'NATURAL_TRANSITIONS',
  // Read once per reply, and what it counts comes from the call's own history (lead-in-gate.ts
  // withLeadInGate, called by crisis-gate.ts gatedReply). It never edits a crisis-guided reply.
  'LEAD_IN_GATE',
  // Read as each turn's style reminder is built (repeat-aware.ts repeatNoteFor, from
  // turn-request-style.ts styleFor), from process.env, never at boot.
  'REPEAT_AWARE',
  // Read as each turn's reminder is built (caller-self-repair.ts selfRepairNoteFor, through
  // correction-repair.ts correctionNotesFor), from process.env, never at boot.
  'CALLER_SELF_REPAIR',
] as const;
