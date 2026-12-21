# Crisis & Guardrails Architecture: Single-Owner DDD Rationalization Plan

Date: 2026-12-21
Baseline: `origin/main` (`1b327add`)
Extends: [docs/plans/2026-11-05-crisis-centralize.md](./2026-11-05-crisis-centralize.md) and [docs/plans/2026-11-01-crisis-kernel-map.md](./2026-11-01-crisis-kernel-map.md)

## Goal

Consolidate Ferni's crisis detection, safety holds, helpline directory, and behavioral/relational guardrails into a single-owner, zero-duplication, hexagonal DDD bounded context in `L3:judgment` (`src/services/safety/`), while raising clinical and relational safety to better-than-human SOTA (C-SSRS triage tiers, Stanley-Brown Safety Planning warm presence, 2026 MIT/Stanford/APA delusional-spiral grounding, unified relational guardrail arbitration, and cross-surface parity across voice, web chat, SMS, outbound calls, vision, ActionGate, and mobile clients).

## Verified Baseline Gaps (`1b327add`)

1. **Flat sprawl & dual diverged voice chains:** `src/services/safety/` holds 79 flat `.ts` files (14,414 LOC) with no hexagonal subdirectories. Voice turns run two copy-pasted 14-step combiner chains (`src/agents/personas/crisis-gate.ts` and `src/agents/processors/turn-processor/turn-crisis.ts`) that have drifted (`turn-crisis.ts` runs blocked-read, abuse-disclosure, minor-abuse, and easing; `crisis-gate.ts` runs script-imminent, guided-line floor, and timeout check-in) and bypass `src/services/safety/index.ts`.
2. **Split crisis ownership:** 88 non-test files outside `src/services/safety/` still hold 337 crisis-reading/resource sites (`67` regexes, `128` word lists, `142` resource literals) in `scripts/ci/crisis-readers-allowlist.generated.json`.
3. **Clinical & surface defects:**
   - `src/services/safety/crisis-response.ts` lists NEDA's retired phone line (`1-800-931-2237`) under weekday hours beside 24/7 Crisis Text Line (`#4885`).
   - `src/services/human-transfer/index.ts` tells Ferni to cite 988 on a `medicalEmergency` read instead of 911 (`#3341`).
   - `src/services/safety/crisis-detection.ts` matches bare `messages from` as `psychotic_symptoms`.
   - `src/api/chat-routes.ts` has no unified crisis kernel wired; roundtable calls pass no session scope.
4. **Dead & fragmented relational guardrails:** `src/intelligence/context-builders/safety/{crisis,principal-alignment,wellbeing-context}.ts` (0 runtime callers) and 9 of 11 files in `src/services/principal-alignment/` are unwired in live calls while S3 Relational Integrity evaluates unwired files. Anti-sycophancy is split across 4 live modules, emotional dependency across 3, eating disorders across 4, and zero live delusional-spiral reality-grounding guardrail exists.
5. **Architecture & flag sprawl:** 70+ crisis/safety flags (plus unregistered `CRISIS_GUARD_MODE` and `CRISIS_CLASSIFIER_MODE`), 98 safety-related architecture violations (including `firebase-admin` in `src/services/safety/index.ts`), and 15 god-files > 500 LOC.

## Target Hexagonal DDD Structure (`L3:judgment` + `L1` Adapters)

- `src/services/safety/domain/`: 100% pure rules (zero I/O, zero vendor SDKs, zero `process.env` reads) — C-SSRS `T0`-`T4` taxonomy, canonical whole-word/STT/means/abuse/minor/ED/reality-grounding matchers, verified `CRISIS_RESOURCES`, Stanley-Brown SPI & Risk-Curve stage selector, monotone call-risk & hold state machine, relational guardrail rules.
- `src/services/safety/ports/`: store, classifier, hold, and prosody interfaces.
- `src/services/safety/kernel/`: single-owner `readTurn(input, callState)` and `decide(read, callState)` (shared by reply gate, turn pipeline, chat, SMS, outbound, vision, and ActionGate) plus `arbitrateGuardrails(turn, decision)` deterministic priority ladder (`Crisis T3/T4` > `Minor/Abuse` > `Reality Grounding` > `Boundaries` > `Dependency` > `Anti-Sycophancy / Earned Candor`).
- `src/services/safety/delivery/`: D4-clean spoken scripts (no em dashes, ellipses, or stage directions), D2/D3-compliant prompt directives, canonical `crisis_detected` client signal, unified `SuppressionMask` (sounds D9, memory, delight, vision, outreach, ActionGate).
- `src/services/safety/adapters/` (`L1`): Firestore (`crisis_events`, `crisis_signals`, `minor_care_holds`) and Gemini classifier/adjudicator adapters.
- `src/services/safety/index.ts`: pure public barrel — the sole entry for callers outside the context.

## Phased Rollout (All PRs <= 400 reviewable lines, pure moves separate from refactors)

- **Phase 0:** Plan anchor, `src/services/safety/CLAUDE.md`, `architecture-layers.ts` mappings (`#5957`), clinical bugfixes (`#4885`, `#3341`, `#5958`), and deletion of 0-caller dead safety context builders.
- **Phase 1:** Extract L1 adapters behind ports (`#5959`), decompose >500-LOC god-files (pure moves), build `src/services/safety/kernel/` (`UNIFIED_CRISIS_KERNEL`, default `off`), complete S1–S4 resource & duplicate-detector consolidation (`#3535`, `#4897`), and wire web chat / roundtable / unified `crisis_detected` client signal.
- **Phase 2:** Register `CRISIS_GUARD_MODE` and `CRISIS_CLASSIFIER_MODE` in `src/config/flags/`, audit live prod flags, and retire confirmed-dead legacy safety/principal-alignment code.
- **Phase 3:** Ship `REALITY_GROUNDING_GUARDRAIL`, `UNIFIED_GUARDRAIL_ARBITER`, `LIVE_RELATIONAL_AUDIT` (with S3 eval parity against live modules), and `ACTION_GATE_SAFETY_SYNC` behind off-by-default flags.
- **Phase 4:** Ship `STANLEY_BROWN_WARM_PRESENCE`, `MULTIMODAL_RISK_TRAJECTORY`, and `CRISIS_CALIBRATED_PRECISION` behind off-by-default flags with expanded clinical eval suites (delusional-spiral, bereavement/metaphor hard-negatives, indirect/fragmented must-catches, non-abandonment).
- **Phase 5:** Dev rollout (`CA_siTDMHEba4Fg`), live `voice-eval` + blind audio verification, and flag-by-flag prod promotion only on explicit owner sign-off.

## Non-Negotiable Invariants

1. Zero crisis-read lowering (`Crisis Sweep Verdict` + `crisis-all-flags-never-lower.test.ts` green on every PR).
2. Every new behavior ships behind an off-by-default flag (`D6`) wired to a real production caller in the same PR.
3. Pure moves remain byte-for-byte unchanged and separate from refactors.
4. No raw caller quotes in crisis persistence or telemetry; GDPR erasure (`erase-user-record.ts`) covers all per-user records.
5. `docs/decisions/register.md` (D1–D10), `crisis-paths-complete`, `crisis-symbols`, `crisis-readers-ratchet`, `pnpm quality:arch`, `pnpm quality:decisions`, and `pnpm quality:knip` stay green.
