# Trigger Intelligence (`src/intelligence/triggers/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, architecture layers, and text-classifier rules live in [AGENTS.md](../../../AGENTS.md) and [ARCHITECTURE.md](../../../ARCHITECTURE.md).

## Role

Detects emotional, temporal, behavioral, anticipatory, and cross-domain life-context triggers using hybrid semantic-embedding + pattern matching, with per-user effectiveness learning.

## Module Map

| Area | Files |
| --- | --- |
| Public barrel & types | `index.ts`, `types.ts`, `user-trigger-profile.types.ts`, `life-context-snapshot.ts` |
| Semantic core & cache | `semantic-trigger-matcher.ts`, `trigger-embedding-service.ts`, `trigger-embedding-cache.ts` |
| Personal & temporal context | `user-trigger-profile-service.ts`, `personal-context-integrator.ts`, `temporal-pattern-detector.ts`, `extractors/` |
| Session & learning | `voice-agent-integration.ts`, `effectiveness-calculator.ts` |
| Anticipatory triggers | `anticipatory-signal-learner.ts`, `anticipatory-trigger-engine.ts` |
| Cross-domain synthesis | `domain-data-collectors.ts`, `life-context-aggregator.ts`, `synthesis-trigger-generator.ts` |
| Specialized triggers | `anniversary-detector.ts`, `commitment-reminder.ts`, `pattern-callback.ts`, `recall-trigger-engine.ts` |

## Non-Inferable Invariants & Gotchas

1. **Always keep hybrid matching with pattern fallback (`semantic-trigger-matcher.ts`):** Default weights are `0.6` semantic (threshold `0.65`) and `0.4` pattern (threshold `0.5`). Keep `fallbackToPattern: true` so embedding errors degrade gracefully instead of silently dropping triggers.
2. **Warm and cache embeddings (`trigger-embedding-cache.ts`):** Initialize persona trigger embeddings during session warmup and rely on the two-tier cache (in-memory LRU max 1000 + Firestore `trigger_embeddings`, 7-day TTL). Never recompute trigger embeddings per turn.
3. **Session lifecycle (`voice-agent-integration.ts`):** Pair `loadUserTriggerContext(userId, sessionId)` on start with `saveUserTriggerContext(sessionId)` on disconnect so learned trigger boosts persist and session state does not leak.
4. **Effectiveness learning bounds (`effectiveness-calculator.ts`):** Multipliers are clamped to `0.5x–1.5x` with an `8%` exploration rate over a 30-day rolling window to prevent feedback-loop suppression.
5. **Anticipatory trigger safeguards (`anticipatory-trigger-engine.ts`):** Enforces minimum confidence (`0.7`), minimum partial input length (`15` chars), max `3` triggers per session, `2`-minute cooldown, and topic/time blacklists. Do not weaken these guards without eval proof.
6. **Whole-word matching (`AGENTS.md`):** Pattern/keyword classifiers on user text must match whole words, never substrings.
7. **Non-blocking hot path:** Never block turn latency on analytics recording; keep thresholds configurable rather than hardcoded.
8. **Code conventions:** Use `createLogger` from `src/utils/safe-logger.js`, no `any` / `as any`, keep files ≤500 lines.

## Commands

```bash
pnpm vitest run src/intelligence/triggers/__tests__/
pnpm quality:arch
pnpm typecheck
```
