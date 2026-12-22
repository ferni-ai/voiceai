# Ferni Platform-Wide SOTA & Clean Architecture Rationalization Plan

**Date:** 2026-12-21  
**Baseline:** `origin/main` (`32cb7882`, 6,651 production TypeScript files)  
**Methodology:** Quantitative Codebase Audit -> 2026 Frontier Research -> Rationalize ("What IS vs. What ISN'T") -> Hexagonal DDD Single Owner -> Small (<= 400 reviewable lines) Flag-Gated PRs with Real Callers & Red-Test Proof.

This plan applies the same discipline executed in `docs/plans/2026-12-21-crisis-and-guardrails-architecture.md` across every non-crisis bounded context in Ferni, building on `docs/plans/2026-12-13-sota-transformation-roadmap.md` (`#5189`) and `apps/cli/src/commands/quality/decisions.ts`.

---

## 1. Systemic Root Causes Found Across the Repo

1. **Zero Hexagonal Discipline in 8 of 10 L3 Contexts & 0/19 Graduated Owners**
   - `2,785` architecture violations remain (`1,142` orchestration-internal, `475` context-internal, `438` L3->L1 leaks, `288` vendor SDK leaks, `110` upward).
   - 8 of 10 L3 contexts (`agency`, `understanding`, `growth`, `relationship`, `expression`, `perception`, `affect`, `judgment`) have zero hexagonal subfolders (`domain/`, `ports/`, `adapters/`, `use-cases/`, `delivery/`).
   - All 19 domain capabilities in `apps/cli/src/commands/quality/decisions.ts` remain `provisional: true`, and `397` files (`78,258` LOC) sit in unassigned directories outside `pnpm quality:arch`.
2. **Flag Gridlock & Unwired Code (`448 / 466` Flags Default `off`)**
   - `96.1%` of feature flags default `off` while live calls run `288` English regexes across `78` files and stack `35+` ordering-dependent micro-notes in `src/agents/personas/turn-request.ts`.
   - `18` L3 subsystems (~25,000+ LOC) have zero runtime callers, and `12` of `15` unassigned `frontier`/`sentient` directories are HTTP route-only with zero voice-agent wiring.
3. **Dual Legacy-vs-Live Voice Pipelines & Subsystem Duplication**
   - Live calls run `MULTI_AGENT_MODE=true` (`src/agents/multi-agent/` + `src/agents/personas/`), yet the repo still holds large orphaned single-agent stacks, `12+` emotion/prosody detectors (including two `voice-biomarkers` directories), `9` humanization directories, and `8+` overlapping memory stores.

---

## 2. Ranked Non-Crisis Capabilities (Impact x Debt x SOTA Opportunity)

| Rank | Capability / Bounded Context | Files / LOC | Arch Viols (Out / In) | Primary Rationalization & 2026 SOTA Target |
|---:|---|---:|---:|---|
| 1 | **Turn Understanding, Context & Live Turn Orchestration** (`L3:understanding` + `L4:personas` + `context-builders`) | 721f / 205k | 167 / 255 | Collapse 2 turn understanders into one hexagonal `src/understanding/` reader; replace 35+ ordering-dependent regex micro-notes with declarative Turn Policy & immutable KV-cache prefix (`>85%` prefix hit rate); retire confirmed zero-caller legacy builders; graduate `spoken-reply` (`#3537`). |
| 2 | **Agency, Tooling & Assistant Core** (`L3:agency`: `tools/`, `actions/`, `calendar/`, `scheduling/`, `tasks/`) | 1,138f / 404k | 662 / 366 (261 vendor) | Introduce pure L3 `ToolSpec` port + L1 LiveKit adapter (`src/tools/adapters/livekit-tool.ts`) eliminating `258` `@livekit/agents` vendor leaks (`90.6%` of repo vendor debt); burn `33` ActionGate send-bypasses to `0`; retire orphaned `semantic-router/` layers & `legacy-fallback-executor.ts`; graduate `tool-registry` (`#3546`), `tool-grant` (`#3539`), and Assistant Core single-writers (`#3958`). |
| 3 | **Memory, Recall & Knowledge Graph** (`L3:memory`) | 388f / 103k | 83 / 278 | Converge overlapping stores onto hexagonal `src/memory/` with single `recall()` (`#3543`) and single `admit()` (`#3540`); add bi-temporal `valid_from`/`valid_to` supersession & closed-loop post-call sleep consolidation (`MEMORY_BI_TEMPORAL`, `LIVE_SLEEP_CONSOLIDATION`). |
| 4 | **Proactive Outreach, Messaging Policy & Commitments** (`L4->L3:outreach`) | 452f / 135k | 94 (L4) | Promote `src/services/outreach/` to the 11th L3 bounded context; collapse `25` outside quiet-hours files onto `messaging/policy.ts#decide()` (`#3541`) and `10` Twilio callers onto one L1 telephony adapter (`#3542`, `#3547`); wire closed-loop causal timing (`OUTREACH_CAUSAL_TIMING`). |
| 5 | **Growth, Coaching & Longitudinal Outcomes** (`L3:growth`) | 255f / 114k | 158 / 312 | Retire confirmed zero-caller dead trees & route-only scaffolds; extract L1 Firestore ports (`79` L1 leaks -> `0`); ship evidence-based Motivational Interviewing Change-Talk / Sustain-Talk coaching (`MI_CHANGE_TALK_COACHING`) and closed-loop life outcomes (`CLOSED_LOOP_LIFE_OUTCOMES`). |
| 6 | **Perception, Affect & Multimodal Expression** (`L3:perception` + `affect` + `expression`) | 420f / 108k | 164 / 228 | Retire remaining `speech/sonata/` code and zero-caller backchanneling/humanizer duplicates; merge duplicate `voice-biomarkers` packages; extract LiveKit/Cartesia SDKs into L1 adapters (`#3545`); wire baseline-calibrated audio-direct affect into live attunement & causal EOU (`MULTIMODAL_AFFECT_ATTUNEMENT`). |
| 7 | **Relationship, Trust & Identity / Personas** (`L3:relationship` + `identity`) | 456f / 165k | 165 / 432 | Split unassigned `services/identity/` and `services/voice/` into L3 domain vs L1 adapters; graduate `persona-voice` (`#3536`), `handoff` (`#3544`), and `minor-status` (`#3538`); consolidate 3 trust directories and extract L1 Firestore ports (`78` L1 leaks -> `0`). |

---

## 3. Execution Waves & Hard Guardrails

Every PR in this program follows the repo's clean-engineering contract:
- Branched from `origin/main`, `<= ~400` reviewable lines, `Closes #N`, single concern.
- Pure-move decompositions strictly separated from behavioral refactors.
- Every new behavior behind an off-by-default flag (`pnpm flags:new`) with a real production caller in the same PR.
- Zero new `pnpm quality:arch`, `pnpm quality:knip`, `pnpm quality:decisions`, or `ratchet.ts` regressions; red-test proof in every PR description; fictional test fixtures only.

### Initial Kickoff Waves
- **Domain 2.1 (`#6010`):** Add L1 LiveKit tool port adapter (`src/tools/adapters/livekit-tool.ts`, registered in `architecture-layers.ts` L1) and migrate initial tool domains off direct `@livekit/agents` imports.
- **Domain 1.1 (`#6011`):** Audit and delete confirmed zero-caller dead cognitive/understanding trees and map remaining unassigned live directories in `architecture-layers.ts`.
- **Follow-on Waves:** Execute `D1.2–D1.5`, `D2.2–D2.5`, `D3.1–D3.5`, `D4.1–D4.4`, `D5.1–D5.4`, `D6.1–D6.4`, and `D7.1–D7.4` sequentially as small, independently mergeable PRs, accompanied by flag retirement (`448` off-by-default flags -> `<60` active) and continuous prod eval validation.
