# Turn Understanding (`L3:understanding`)

Canonical single-pass turn reading, temporal resolution, and pure turn-policy projection.

## Structure

- `index.ts`: Public `L3:understanding` entry point.
- `schema.ts`: Closed-set `TurnReading` schema (`speech_act`, `affect_text`, `affect_situation`, `arousal`, `sarcasm`, `crisis_signal`, `humor_cue`, `action_claim`, `time_expressions`).
- `domain/understanding-contract.ts`: The live turn-shaping contract (`TurnUnderstanding`, its move and mood words). `agents/personas` aliases it as `Understanding`, `Mood` and `CallerMove`; nothing re-declares it.
- `domain/project-turn-reading.ts`: Pure hexagonal projection mapping canonical `TurnReading` into that contract with strict crisis/distress/sarcasm invariants.
- `reader.ts`, `llm-teacher.ts`, `compare.ts`: Swappable timeout-bounded turn readers and student/teacher escalation.
- `temporal/`: Caller-calendar temporal resolution for fact validity.

## Rules

- Keep `domain/` pure (zero I/O, zero vendor SDKs, zero flag reads).
- Any non-`'none'` `crisis_signal` or `'distress'` affect must strictly suppress `laughFits`, `adviceFits`, and murmur `reaction`.
