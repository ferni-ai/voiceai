# Tools Module (`src/tools/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, shipping rules, and layer boundaries live in [AGENTS.md](../../AGENTS.md), [ARCHITECTURE.md](../../ARCHITECTURE.md), and [docs/decisions/register.md](../../docs/decisions/register.md).

## Role & Key Directories

Domain-organized tool definitions, registry, dynamic retrieval/routing, schema validation, and execution orchestration for LiveKit voice agents.

| Path | Responsibility |
| --- | --- |
| `domains/` | All domain tool collections (see [domains/CLAUDE.md](./domains/CLAUDE.md)); auto-registered via `domains/index.ts` |
| `registry/` | Central `ToolRegistry` (`index.ts`), `createDomainExport` (`loader.ts`), `ToolDefinition` / `ToolContext` (`types.ts`) |
| `semantic-router/` | Intent-to-tool routing and domain bridge (see [semantic-router/CLAUDE.md](./semantic-router/CLAUDE.md)) |
| `retrieval/`, `dynamic-loader/` | Per-turn tool retrieval (`TOOL_RETRIEVAL=live`) and lazy loading within the prod tool cap |
| `orchestrator/`, `execution/`, `gateway/` | Multi-tool chains (`tool-composer.ts`), execution wrappers, tool gateway |
| `utils/` | `tool-wrapper.ts` (`wrapToolDefinition`, `createEnhancedTool`, `success`/`failure`), formatters |
| `schemas/` | JSON tool schemas (`*.schema.json`) and generated Gemini/markdown artifacts |
| `handoff/` | Teammate handoff tools, consent, and transfer aliases |
| `experiments/` | Tool A/B experiments (see [experiments/CLAUDE.md](./experiments/CLAUDE.md)) |
| `builder.ts`, `validation.ts`, `lifecycle.ts`, `deprecation.ts`, `rate-limiter.ts` | Core tool infrastructure |

## Non-Inferable Invariants & Gotchas

1. **Domain-named, never persona-named (`AGENTS.md`):** Place new tools in `domains/<domain>/` and register via `createDomainExport` in `domains/<domain>/index.ts` and `domains/index.ts`. Never put persona names in tool filenames or IDs — personalize from `ToolContext`.
2. **Strict tool honesty:** Every registered tool must have a real `execute` implementation and **never return invented or placeholder data** to a live call. Missing API key or missing data must return an honest, speech-friendly `"unavailable"` response — never raw JSON or stack traces.
3. **One owner per capability (`pnpm quality:decisions`):** Do not duplicate registry, routing, or handoff logic. Do not call other tools directly from inside a tool — compose multi-step flows through `orchestrator/`.
4. **Spoken output rules (`docs/decisions/register.md` D4):** Tool responses read aloud or summarized by Ferni should avoid raw technical errors, em dashes, ellipses, and stage directions.
5. **Tool schemas are generated:** After editing `schemas/*.schema.json`, run `pnpm tools:schemas:validate` and `pnpm tools:schemas:generate` (also enforced by `.husky/pre-commit`).
6. **Linked-account token tracking (`AGENTS.md`):** Any tool reading a linked OAuth token must call `noteLinkedTokenUse(provider, uid, state)` (`src/utils/linked-token-use.ts`; `user-oauth-store` already calls it).
7. **Routing budget:** Routing or loader changes must hold under `TOOL_RETRIEVAL=live` and the prod tool cap without regressing first-word latency.
8. **LIFX alias:** `lifx-lights` (behind `SMART_HOME_LIFX`) is served by `domains/smart-home/` via `DOMAIN_ALIASES`.
9. **Crisis/safety paths:** `domains/crisis/`, `domains/human-transfer/`, `registry/loader.ts`, and several files under `domains/` and `semantic-router/` are in the crisis lane (`scripts/ci/autonomy-policy.json`).
10. **Code conventions:** Validate parameters with Zod, use `createLogger`/`getLogger` from `src/utils/safe-logger.js` (never `console.*`), no `any` / `as any`, keep files ≤500 lines, and place unit tests beside the domain in `__tests__/`.

## Commands

```bash
pnpm vitest run src/tools
pnpm tools:schemas:validate
pnpm validate:tools
pnpm quality:arch && pnpm quality:decisions
```
