# Personality Module (`src/personality/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, clean-architecture rules, and layer boundaries live in [AGENTS.md](../../AGENTS.md) and [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Role & Clean Architecture Map

Emotional intelligence, relationship depth, vulnerability honoring, pattern surfacing, and growth milestone tracking.

| Folder / File | Layer & Responsibility |
| --- | --- |
| `domain/` | **Pure logic (ZERO I/O):** immutable value objects (`RelationshipDepth`, `EmotionalState`, `AnticipatedEmotion`), entities (`PersonalityProfile`, `EmotionalPattern`, `VulnerabilityDeposit`, `GrowthMilestone`), domain services (`anticipation-engine.ts`, `timing-calculator.ts`, `vulnerability-scorer.ts`), and port interfaces (`domain/interfaces/`) |
| `application/` | Use cases: `build-personality-context.ts` (LLM prompt context + profile cache) and `record-emotional-moment.ts` |
| `infrastructure/` | I/O adapters: `firestore-personality-repository.ts`, `in-memory-personality-repository.ts`, `adapters/` (`voice-analyzer-adapter.ts`, `emotion-detector-adapter.ts`), `legacy-bridge.ts` |
| `v2/index.ts` | Public entry point (`createPersonalityService`, `createTestPersonalityService`, factory exports) |
| `bridge/` | Unified recording path (`personality-bridge.ts`, `signal-dispatchers.ts`) feeding both `RelationshipEngine` and `PersonalityService v2`, plus frontend EQ dispatch |
| `emotional-data-shape.ts` | Allowed shape contract for `emotional_data` points |

## Non-Inferable Invariants & Gotchas

1. **Zero I/O in `domain/` (`pnpm quality:arch`):** `domain/` must never import Firestore, network clients, or adapters. Inject persistence and analyzers via port interfaces in `domain/interfaces/`.
2. **Profile cache in `application/build-personality-context.ts`:** Profiles are cached in memory (30 s TTL, LRU max 100) and invalidated by `recordMoment()`. In unit tests, call `clearProfileCache()` between cases to avoid cross-test leakage.
3. **Unified recording via `bridge/personality-bridge.ts`:** Turn handlers record significant moments through `recordUnifiedMoment()` so `RelationshipEngine`, `PersonalityService v2`, and frontend EQ signals stay in sync.
4. **Frontend EQ signal mapping gotchas (`bridge/signal-dispatchers.ts`):**
   - Emotion anticipation uses `dispatchAnticipationSignal` (not `dispatchAnticipatoryPresence`, which is for time-of-day context).
   - Vulnerability levels map to frontend types as: `sacred → growth`, `vulnerable → admission`, `personal → reflection`, `surface → uncertainty`.
5. **Firestore collections (`firestore-personality-repository.ts`):** Stored under `bogle_users/{userId}/{personality_profiles,emotional_patterns,vulnerability_deposits,growth_milestones}`. The dev copy (`scripts/devdb/copy-user.ts`) leaves them in prod: it copies only its reviewed allowlist.
6. **Crisis lane files:** `bridge/personality-bridge.ts` and `infrastructure/firestore-personality-repository.ts` are on the crisis lane (`scripts/ci/autonomy-policy.json`).
7. **Test isolation:** Use `createTestPersonalityService()` (backed by `in-memory-personality-repository.ts`) rather than live Firestore in unit tests.
8. **Code conventions:** Use `createLogger` from `src/utils/safe-logger.js`, no `any` / `as any`, keep files ≤500 lines.

## Commands

```bash
pnpm vitest run src/personality/
pnpm quality:arch
pnpm typecheck
```
