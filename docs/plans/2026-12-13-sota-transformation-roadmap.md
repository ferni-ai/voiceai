# Ferni (`voiceai`) SOTA Transformation Roadmap — Rationalize, Normalize, Fold & Simplify

Tracking issue: #5189
Date: 2026-12-13

## Core Operating Laws

Every PR in this transformation obeys four rules (alongside `AGENTS.md` and `docs/agent/operating-model.md`):

1. **Rationalize First ("What IS vs. What ISN'T")**: Classify every overlapping tree, provider, flag, and abstraction as **Canonical Keeper**, **Fold Into Keeper**, or **Delete** before modernizing. Never bolt a "v2" beside a "v1".
2. **Normalize to One Contract**: One L2 type per shared-kernel concept, one bounded context per capability, one L1 port per vendor/I/O boundary, one typed HTTP middleware stack, one `UnifiedActionGate` for all outbound side effects.
3. **Fold & Delete in the Same PR**: When behavior folds into its canonical owner, delete the duplicate file, shim, or graduated flag immediately with grep proof and lock the lower baseline in the same commit.
4. **Net-Negative LOC Discipline**: Small single-concern PRs (≤ 400 reviewable lines), branched from `origin/main`, new runtime behavior behind off-by-default flags, verified by `pnpm typecheck`, targeted Vitest suites, and repo ratchets.

---

## Master Rationalization Matrix ("What IS vs. What ISN'T")

| Domain | Verified Sprawl (2026-12-12) | Canonical SOTA Keeper (**What IS**) | Fold / Retire / Delete (**What ISN'T**) | Normalized Contract |
|---|---|---|---|---|
| **1. Memory & World Model** | 425 files / 115k LOC across 10 trees | `src/memory/` (`ontology/` + `unified-store/`) | Delete `conversational-memory/`; fold & delete `voice-memory`, `proactive-memory`, `memory-lane`, `superhuman-memory`, `memory-intelligence`, `services/memory`, `visual-memory` | Single bi-temporal graph + hybrid dense/BM25/temporal retrieval via `src/memory/index.ts` |
| **2. Tool Routing & Agency** | 257 files / 111k LOC (`tools/semantic-router/` = 82.7k) | Native structured Gemini tool calling + `src/tools/domains/*` + `UnifiedActionGate` + durable workflows | Retire `legacy-fallback-executor.ts` (2,194L), legacy `tools/semantic-router/` layers, fragmented `action-tracker` / `background-agents` / `workflows` / `tasks` | Typed MCP / Zod schemas → native tool call → 100% `UnifiedActionGate` (0 bypasses) → durable Cloud Workflows / Temporal |
| **3. Prompt Assembly & Context** | 151 files / 44k LOC (`context-builders/` = 42.1k) | KV-cache-first pipeline (`explicit-cache-llm.ts` + `prefix-cache.ts` + lean `src/context/`) | Collapse 144 dynamic builders; delete per-turn prefix mutators | Immutable `[Persona + Rules + Tools + Session Profile]` prefix (>85% Vertex cache hit) + compact per-turn delta |
| **4. Voice, Speech & Humanization** | 189 files / 59k LOC across 13 dirs + `meaningful-silence.ts` (2,479L) | `cartesia-cascade.ts` + `gemini-native-audio.ts` + Rust `rust-audio` EOU + lean `L1 speech` & `L3 expression` | Retire `speech/sonata`, `conversation/humanizer`, `agents/gce`, `ollama-llm-adapter`, retired `openai-realtime`; fold 13 speech/humanization dirs → 2 | One `VoicePipeline` port, learned multimodal EOU replacing heuristics, live MOS/WebRTC RTP telemetry |
| **5. Observability, Latency & Cost** | 58 files / 20.5k LOC across 4 dirs | `finops.ts`, `bq-events.ts` (Storage Write API), OpenTelemetry SDK, live `eval_results` | Fold & delete `cost-tracking.ts`, `latency-tracker.ts`, `e2e-latency-tracker.ts`, redundant profilers & RAM-only singletons | One L1 Telemetry Facade: E2E OTel traces + BQ Storage Write API + FinOps + Redis/stateless counters |
| **6. Session & Turn Orchestration** | Top god-files (`turn-handler.ts` 2,723L, `agent-setup.ts` 2,341L, etc.) + 3 session dirs | Thin L4 `src/agents/voice-agent/` + single `src/services/session/` | Fold `session-ext/` & `session-manager/` into `session/`; split god-files into ≤350L stages; 0 module-level caller state | Explicit session-scoped pipeline; `quality:module-state --max=0` |
| **7. HTTP API & Server** | `src/servers/api/index.ts` (1,471L hand-rolled `http.createServer`) | Typed Hono router with central middleware | Delete hand-rolled `if (pathname.startsWith(...))` router & per-route CORS/auth boilerplate | Default-deny auth, unified CORS, bounded Zod validation, Redis rate limiting, OpenAPI spec |
| **8. Shared Kernel & Feature Flags** | 379 flags; 53 duplicate kernel types; 910 unassigned files | `src/types/` (L2 kernel) + <50 active flags + online experimentation | Delete ~330 graduated/expired flags; collapse `PersonaId`, `RelationshipStage`, `ConversationTurn`, `ContextInjection`; purge 241 knip unused files | 1 L2 declaration per kernel type; 30-day flag TTL in CI; 0 unassigned `src/` files |
| **9. Outcomes & Continuous Evals** | `life-outcome-ledger.ts` / `outcome-micro-checkin.ts` (0 callers); `eval_results` (0 rows) | Closed-loop outcome engine + automated prod eval flywheel | Retire ungrounded self-grading scripts | Daily prod sampling → LLM-judge rubric → `ferni_events.eval_results` → automated canary rollback |
| **10. Cloud Infra & Supply Chain** | 2 infra dirs (`infra/` + `infrastructure/`); shared `johnb-2025`; `--ingress all`; 0 `@sha256:` pins | Single `infra/` (Terraform + GCS remote state + Cloud Armor) + isolated `ferni-prod`/`ferni-dev` | Merge `infrastructure/` into `infra/`; pin all Docker `FROM` digests; isolate blast radius from `aim-consultant` | 100% Terraform, External HTTPS LB + Cloud Armor WAF (`internal-and-cloud-load-balancing`), SLSA + `@sha256:` |

---

## Execution Waves & Hard Exit Gates

- **Wave 0 — Safety & Immediate Rationalization** *(Sprint 1–2)*:
  - `W0.1`: Eliminate all 4 module-level per-caller state hazards & lock `quality:module-state --max=0`.
  - `W0.2`: Fold `session-ext/` + `session-manager/` → `session/`; fold & delete dead `cost-tracking.ts` + `latency-tracker.ts`; retire dead Sonata / GCE / Ollama adapters.
  - `W0.3`: Close all 77 `UnifiedActionGate` outbound send/write bypasses (`action-gate-bypass-baseline.json` → 0) by channel (calendar, reminders, email, SMS, SIP).
  - `W0.4`: Pin 100% of Docker base images by `@sha256:` digest with SLSA provenance in CI.
- **Wave 1 — De-Bloating & Single Source of Truth**:
  - `W1.1`: Purge 241 unused `knip` prod files + ≥90% unused exports (`tsc` heap 8 GB → ≤4 GB).
  - `W1.2`: Retire ~330 graduated/expired feature flags (`379 → <50`; eliminates BigQuery `call_events` 200-flag cap overflow permanently).
  - `W1.3`: Collapse duplicate L2 kernel types (`ContextInjection` 5→1, `ConversationTurn` 11→1, `PersonaId` 19→1, `RelationshipStage` 18→1).
  - `W1.4`: Burn down `format-baseline` (646 → 0), `console.*` (→ 0), stale TODOs (>90d), and ESLint warnings (4,948 → 0).
- **Wave 2 — Clean Architecture, Typed API & Distributed State**:
  - Break all 21 static & 969-file lazy cycles; classify 910 unassigned files; burn down 2,946 `quality:arch` violations → 0.
  - Fold 13 fragmented speech/humanization trees → 2 clean contexts.
  - Migrate `src/servers/api/index.ts` (1,471L) → typed Hono router with default-deny auth + Zod + OpenAPI.
  - Decompose top 10 god-files (>1,800L) into ≤350L single-purpose modules; back RAM-only metrics/rate-limit maps with Redis/OTel.
- **Wave 3 — Unified Observability, BQ Storage Write & Continuous Eval Flywheel**:
  - Fold 4 telemetry trees → 1 L1 observability facade with W3C `traceparent` E2E OTel tracing (`Browser → Cloud Run → LiveKit → STT → LLM → Tool → TTS`) + adaptive Sentry traces.
  - Migrate `bq-events.ts` from legacy `insertAll` to `@google-cloud/bigquery-storage` Write API.
  - Wire 5% privacy-scrubbed prod sampling → LLM-judge rubric → `ferni_events.eval_results` + automated canary rollback + sequential online experimentation.
- **Wave 4 — Frontier Voice Pipeline & KV-Cache-First Prompts**:
  - Collapse 144 `context-builders` into strict prefix-stable prompt + per-turn delta (>85% Vertex cache hit rate in `turn_metrics`).
  - Replace heuristic `meaningful-silence.ts` with learned semantic+acoustic EOU; bring `gemini-native-audio.ts` to full tool/crisis/voice-eval parity (<500ms glass-to-glass).
  - Stream WebRTC `RTCStatsReport` + async UTMOS/NISQA perceptual MOS telemetry into `turn_metrics`.
- **Wave 5 — Unified Bi-Temporal Memory, MCP Durable Agency & Isolated Infra**:
  - Converge 8 memory trees → `src/memory/ontology/` + `unified-store/` with explicit `valid_from`/`valid_to`, contradiction/supersession, hybrid retrieval, and verified hard-forget.
  - Wire `life-outcome-ledger.ts` & `outcome-micro-checkin.ts` into live turn/post-call hooks feeding `followthrough_outcomes`.
  - Retire `legacy-fallback-executor.ts` + 82k custom `semantic-router/` in favor of typed MCP contracts + durable Cloud Workflows / Temporal errands.
  - *(Requires Seth Approval)* Consolidate `infrastructure/` → `infra/`, enable GCS Terraform remote state, isolate `ferni-prod`/`ferni-dev` GCP projects from `johnb-2025`/`aim-consultant`, and front API with External HTTPS LB + Cloud Armor WAF (`--ingress internal-and-cloud-load-balancing`).
