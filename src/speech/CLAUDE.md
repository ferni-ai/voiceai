# Speech Module (`src/speech/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, shipping rules, and invariants live in [AGENTS.md](../../AGENTS.md), [ARCHITECTURE.md](../../ARCHITECTURE.md), and [docs/decisions/register.md](../../docs/decisions/register.md).

## Role & Current Voice Stack

Production voice runs on the **Cartesia cascade** (Ink-2 STT → Gemini 3.5 Flash on Vertex → Cartesia Sonic TTS; pipeline factory in `src/agents/model-provider/factory.ts`). Older references to Sonata as the sole TTS provider or GCE deployments are retired.

- `cartesia-expressiveness.ts` and `cartesia-context-patch.ts` are active domain utilities (emotion mapping, prosody continuity) — do not delete them.
- Post-LLM per-reply speed/volume/pause rewriting was removed; a live reply's delivery is decided once per reply on the TTS path.
- Canonical SSML lives in [src/ssml/CLAUDE.md](../ssml/CLAUDE.md) (`../ssml/index.js`); `src/speech/` re-exports or builds on it.

## Key Subdirectories

| Directory | Responsibility |
| --- | --- |
| `orchestrator/` | Unified coordination entry point (`getOrchestrator`) |
| `session-mgmt/` | **Critical:** `session-service.ts` (`createSessionManager`) and `session-cleanup.ts` |
| `config/` | Centralized tunable thresholds (`speech-config.ts`) |
| `tts-gateway/`, `tts/`, `providers/` | TTS gateway, Cartesia patches, bulkheads, provider adapters |
| `adaptive-ssml/`, `humanization/`, `naturalness/` | Adaptive SSML (`alive-voice.ts`, `contextual-laughter.ts`), behavior loader, fillers |
| `audio-processing/`, `audio-prosody/`, `audio-dsp/`, `fft-analyzer/` | Breath, tremor, energy/volume dynamics, real-time prosody, iterative FFT |
| `backchanneling/`, `backchanneling-ext/`, `live-backchanneling/` | Standard, enhanced, live, and adaptive backchanneling |
| `anticipation/`, `response-anticipation/`, `sesame-inspired/` | Streaming intent + prosody anticipation during user speech |
| `output-control/`, `coordination/`, `turn-taking/`, `graceful-interrupt/` | Cognitive speech, turn prediction, interruption handling |
| `voice-management/`, `voice-manager/`, `voice-profiles/`, `voice-quality/` | Dynamic persona voice loading (`persona-voice-loader.ts`), emotion matching, session voice manager |
| `human-listening-pipeline/`, `voice-biomarkers/`, `ambient-reactivity/` | Multi-signal listening pipeline and ambient cues |
| `metrics/`, `monitoring/`, `types/` | Speech latency/quality metrics and runtime type guards |

Root-level files such as `breath-detection.ts`, `speech-context.ts`, and `voice-manager.ts` are backward-compatible re-export shims. Import from the bounded-context subdirectory for new code.

## Non-Inferable Invariants & Gotchas

1. **Every stateful service must be session-scoped.** Use `createSessionManager` (`session-mgmt/session-service.ts`) with `get*Service(sessionId)` and `reset*Service(sessionId)` (prefer `reset*` over legacy `remove*`).
2. **Register every new service in `session-cleanup.ts`.** Calling `cleanupSpeechSession(sessionId)` on disconnect prevents cross-session state leaks and unbounded `Map` growth.
3. **`emergencySpeechCleanup()` is async.** Always `await` it so all service maps finish clearing.
4. **Spoken text rules (`docs/decisions/register.md` D4):** Never emit em dashes, ellipses, or stage directions in spoken text (`src/agents/personas/speech-markup-notes.ts`).
5. **Never laugh during heavy moments.** `adaptive-ssml/heavy-moment.ts` (crisis lane) and `contextual-laughter.ts` suppress laughter during grief, distress, or crisis.
6. **Hot-path performance:** Audio prosody autocorrelation is O(n²) — cap buffers to ≤5 s. Prefer `HumanListeningPipeline.quickAnalyze()` on real-time turns, and call `clearFFTCaches()` if memory grows in long-lived workers.
7. **Persona voice data comes from bundles.** Load backchannels, catchphrases, and expressions via `persona-voice-loader.ts` from `src/personas/bundles/`, not hardcoded persona lists.
8. **File size & logging:** Keep files ≤500 lines (ratchet), use `createLogger` from `src/utils/safe-logger.js` (never `console.*`), and no `any` / `as any`.

## Commands

```bash
pnpm vitest run src/speech/__tests__/
pnpm typecheck
pnpm quality:arch
```
