# Unified Data Layer (`src/services/data-layer/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, Firestore rules, and layer boundaries live in [AGENTS.md](../../../AGENTS.md) and [ARCHITECTURE.md](../../../ARCHITECTURE.md).

## Role

Bridges **structured domain stores** (`src/services/stores/`: productivity, financial, life data, booking prefs) and **semantic memory** (`src/memory/`) behind a single facade (`index.ts`: `getUnifiedContext`, `searchUserContext`, `buildLLMContext`, `fastSessionStart`/`fastSessionEnd`, `getIntelligentLoader`).

## Key Modules

| File / Folder | Responsibility |
| --- | --- |
| `index.ts`, `types.ts` | Public facade and shared types |
| `hooks/`, `store-hooks.ts`, `hook-generator.ts` | Debounced (~2 s) auto-index hooks called when domain stores mutate |
| `indexing-policy.ts`, `index-expiry.ts`, `held-index-purge.ts` | What gets indexed to semantic memory, TTL expiry, and held-memory purge |
| `query-router.ts`, `semantic-context-builder.ts`, `domain-signals.ts` | Routes queries (`structured` / `semantic` / `hybrid`) and formats LLM context |
| `fast-session-init.ts`, `intelligent-loader.ts`, `session-integration.ts` | Parallel session startup, lazy domain loading, disconnect flush, shutdown handler |
| `memory-cache-manager.ts`, `profile-cache.ts`, `profile-pruning.ts` | Per-user LRU caches with TTL eviction and bounded profile array pruning |
| `firestore-pagination.ts`, `max-per-user.ts`, `ttl-cleanup.ts` | Bounded Firestore queries (`safeQueryAll`, `SAFE_LIMITS`), caps, and TTL cleanup |
| `health.ts`, `monitoring.ts`, `observability.ts`, `name-sync.ts` | Diagnostics, metrics, and cross-store name sync |

## Non-Inferable Invariants & Gotchas

1. **Import hooks from `hooks/*.ts`, never `integrations/`:** `integrations/` holds deprecated wrappers. Every domain-store mutation that affects recall must invoke its hook (e.g., `onCommitmentChange`, `onHabitChange`) rather than bypassing debounce to index directly.
2. **Always flush and prune on session end:** Call `onSessionEnd` / `fastSessionEnd` and `flushPendingChanges()` on disconnect so debounced index writes are not dropped, per-user caches (`clearUserCaches`) are released, and unbounded profile arrays are pruned (`pruneProfileOnSessionEnd`). Register `registerShutdownHandler()` once at process startup.
3. **Never run unbounded Firestore reads:** Use `safeQueryAll` / `recentItemsQuery` (`firestore-pagination.ts`) and enforce `SAFE_LIMITS` / `max-per-user.ts`.
4. **Context builders go through this facade:** Context builders should call `getUnifiedContext` / `searchUserContext` / `buildLLMContext` instead of querying individual domain stores directly.
5. **Respect memory holds & privacy:** Do not index held/forgotten topics; `held-index-purge.ts` and `src/memory/domain/` govern erasure and holds. Note `store-hooks.ts` is in the crisis lane (`scripts/ci/autonomy-policy.json`).
6. **Firestore database separation (`AGENTS.md`):** Prod is `(default)` and dev is `ferni-dev` (`FIRESTORE_DATABASE`). The dev copy (`scripts/devdb/copy-user.ts`) copies only its reviewed allowlist (`scripts/devdb/dev-copy-allowlist.ts`), so a new user subcollection stays in prod until someone reviews it and lists it there.
7. **Code conventions:** Use `createLogger` from `src/utils/safe-logger.js`, no `any` / `as any`, keep files ≤500 lines.

## Commands

```bash
pnpm vitest run src/services/data-layer
pnpm quality:firestore
pnpm ops:ttl-cleanup:dry-run
pnpm quality:arch
```
