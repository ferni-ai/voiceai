# Emotion Analysis (`L3:affect`)

Pure affect modeling and acoustic emotion analysis for Ferni.

## Structure

- `index.ts`: Public `L3:affect` entry point.
- `domain/acoustic-affect-vector.ts`: Pure hexagonal domain projecting caller-relative prosodic deltas (`pitchRelSt`, `energyRelDb`, `rateRel`, `pitchSlopeStPerS`) into a continuous `AcousticAffectVector` (`valence`, `arousal`, `tension`, `fatigue`, `voiceWordsMismatch`, `state`, and D4-clean `attunementHint`). Strictly suppresses attunement hints when `crisisActive` is true.
- `hume.ts`: Optional external Hume emotion adapter (legacy / non-default).

## Rules

- Keep `domain/` free of Firestore, vendor SDKs, and flag reads (L4 callers pass flag state and prosody readings in).
- Every spoken attunement hint must obey D4 speech hygiene (no em dashes, ellipses, or stage directions) and yield to active crisis guidance.
