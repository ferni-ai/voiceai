# Utilities (`src/utils/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, layer rules, and capability owners live in [AGENTS.md](../../AGENTS.md), [ARCHITECTURE.md](../../ARCHITECTURE.md), and this folder's [AGENTS.md](./AGENTS.md).

## Role & Layer Rule

Low-level, stateless (or explicitly resettable) infrastructure utilities shared across `src/`.

- **Inward-only imports (`pnpm quality:arch`):** `src/utils/` may **never** import from higher layers (`services/`, `agents/`, `tools/`, `memory/`, `intelligence/`, `personas/`). When a higher layer needs notifications from a utility, expose a callback registration hook here (e.g., `registerCircuitBreakerCallback` in `circuit-breaker.ts`).

## Key Modules

| Area | Modules |
| --- | --- |
| Logging & redaction | `safe-logger.ts`, `redacted-log-values.ts`, `log-redaction.ts`, `log-pii-key-redaction.ts`, `log-hold-back.ts`, `url-redaction.ts` |
| Resilience & concurrency | `circuit-breaker.ts`, `rate-limiter.ts`, `request-coalescer.ts`, `async.ts`, `safe-fire-and-forget.ts`, `background-task.ts` |
| Lifecycle & timers | `session-registry.ts`, `interval-manager.ts`, `managed-interval.ts`, `session-bindings.ts` |
| Firestore & storage safety | `firestore-utils.ts`, `safe-firestore.ts`, `firestore-db-pin.ts`, `shared-firestore.ts`, `firestore-query.ts`, `load-before-save.ts`, `synthetic-write-guard.ts` |
| Tokens & security | `linked-token-use.ts`, `token-encryption.ts`, `token-at-rest.ts`, `ddos-protection.ts`, `outbound-url-guard.ts`, `admin-key-auth.ts` |
| Validation & formatting | `validation.ts`, `text-sanitization.ts`, `date-parser.ts`, `id-generator.ts`, `caller-clock.ts`, `time-zone.ts` |
| Safety & holds | `minor-care*.ts`, `safety-whole-word.ts`, `phrase-match.ts`, `write-hold.ts`, `crisis-memory-hold.ts`, `sexual-topic-hold.ts`, `dialable-number.ts` |

## Non-Inferable Invariants & Gotchas

1. **Always use `createLogger` / `getLogger` (`safe-logger.ts`), never `console.*`:** Pass structured context first and stringify errors (`{ error: String(err) }`).
2. **Consented-clone voice ID redaction is centralized:** The persona roster registers IDs via `registerRedactedLogValues` (`redacted-log-values.ts`) at boot, and the logger replaces them everywhere with `[consented-clone]`. Do not add ad-hoc per-call-site masking.
3. **Linked OAuth token telemetry (`AGENTS.md`):** Call `noteLinkedTokenUse(provider, uid, state)` (`linked-token-use.ts`) on linked token reads so tool outcome logs record hashed attribution (`bqHash('user', uid)`, never raw `uid`).
4. **Request coalescer has no queue (`request-coalescer.ts`):** Reaching `maxPending` fails immediately with `"Too many pending requests"`. Callers must handle with jittered exponential backoff or fallback (no tight retry loops) and pass `cloneResult` when sharing mutable arrays/objects.
5. **Firestore writes reject `undefined`:** Always pass payloads through `removeUndefined` or `cleanForFirestore` (`firestore-utils.ts`).
6. **Never leak unmanaged timers:** Register recurring intervals via `interval-manager.ts` / `managed-interval.ts` and stateful registries via `session-registry.ts` so shutdown and unit tests can clean up cleanly.
7. **Protected lane files:** `minor-care*.ts`, `safety-whole-word.ts`, `dialable-number.ts`, `phrase-match.ts`, `write-hold.ts`, `crisis-memory-hold.ts`, and `sexual-topic-hold.ts` are on the crisis lane (`scripts/ci/autonomy-policy.json`).
8. **Code conventions:** Export reusable utilities from `index.ts` (provide a `reset*` helper if stateful), no `any` / `as any`, keep files ≤500 lines.
9. **One phone mask:** Logs, screens and model prompts show a phone number only through `maskPhone` (`privacy/phone-mask.ts`): `maskPhone(phone)` gives `"***4567"`.

## Commands

```bash
pnpm vitest run src/utils/__tests__/
pnpm quality:arch
pnpm typecheck
```
