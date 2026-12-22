# Spontaneous micro-speech (`src/speech/spontaneous/`)

Pure `L3:expression` sub-entry owning persona-distinct, D4-clean, session-anti-repeat
micro-speech used when an agent waits on a slow tool, bridges into a post-lookup reply,
holds the floor in `MindPacedBridge`, or pivots mid-thought.

## Rules

- `domain/spontaneous-speech.ts` is pure: zero I/O, zero flag reads, zero `any`.
- Every phrase obeys D4 voice-text hygiene (`src/agents/personas/speech-markup-notes.ts`):
  no em dashes, no en dashes, no ellipses, no stage directions, no ALL-CAPS emphasis.
- `grave: true` always returns `null` so casual fillers never play in heavy moments.
- L4 callers import only `src/speech/spontaneous/index.js` and gate activation behind
  `HUMAN_SPONTANEOUS_SPEECH` (off by default).
