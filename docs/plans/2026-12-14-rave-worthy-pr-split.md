# Rave-Worthy Assistant & Coach: PR Split Plan (<= 400 Reviewable Lines Each)

Date: 2026-12-14  
Base: `origin/main` (independent from `feat/low-level-human-audio`'s 7-PR split in `docs/plans/2026-12-13-low-level-human-audio.md`)

Every new behavior ships behind an off-by-default flag, passes `pnpm typecheck` and `pnpm quality:arch`, and is verified on `ferni-dev` before prod rollout.

## Serial PR Sequence

1. **PR A — Intelligence & Subtext Lift (`bth.ts`: `0.682 -> 1.000`, `0.533 -> 0.985`)**
   - `src/services/superhuman/commitment-patterns.ts` (new), `src/services/superhuman/commitment-keeper.ts` (net `-139` lines), `src/utils/commitment-filters.ts`
   - `src/services/trust/subtext-detectors.ts` (new), `src/services/trust/reading-between-lines.ts`
   - Proof: `pnpm tsx scripts/eval-gate/bth.ts` + commitment/trust Vitest suites.

2. **PR B — Semantic Router Canonical Bridge (`68.0% -> 89.2%` coverage)**
   - `src/tools/semantic-router/domain-bridge/{mappings-core,mappings-productivity,mappings-wellness}.ts`
   - Proof: `pnpm tsx scripts/tool-retrieval/router-examples.ts` + `domain-bridge-real-tools.test.ts`.

3. **PR C — Done Reports Loop (PRs 2–4 of `2026-12-12-done-reports.md`) + Daily Note Scheduler**
   - `src/services/owner-reports/{finished-work,daily-note,on-it-summary,index}.ts`
   - `src/services/outreach/owner-report-senders.ts` (export `defaultReportSenders`)
   - `src/api/{on-it-deps,on-it-route}.ts`, `src/api/scheduled-jobs/{delight-and-reports-jobs,job-paths,index}.ts`, `infra/cloud-scheduler-delivery.yaml`
   - Proof: `done-reports-loop.test.ts`, `on-it-deps.test.ts`, `scheduler-parity.test.ts`.

4. **PR D — Dual-Speed Subconscious Strategist & Outcome-Adaptive Coach**
   - Flags: `src/config/flags/{SUBCONSCIOUS_STRATEGIST,OUTCOME_ADAPTIVE_COACH}.ts`
   - `src/services/coaching/{subconscious-strategist,outcome-adaptive-coach,index}.ts`
   - `src/services/llm/subconscious-strategist-adapter.ts`
   - `src/agents/processors/superhuman-coaching-wire.ts`, `src/agents/processors/injection-builders/safety-coaching-builders.ts`
   - Proof: `subconscious-and-adaptive-coach.test.ts`, `superhuman-coaching-wire.test.ts`.

5. **PR E — Proactive Budget S5 & Rust Acoustic-to-Avatar Micro-Expressions**
   - `src/agents/processors/live-superhuman-reads.ts`
   - `src/agents/realtime/{acoustic-avatar-bridge,index}.ts`
   - `src/agents/multi-agent/{human-audio-plane,human-audio-plane-helpers}.ts`
   - Proof: `live-superhuman-reads.test.ts`, `acoustic-avatar-bridge.test.ts`, `human-audio-plane-avatar.test.ts`.

6. **PR F — Magic First Call, Keepsake Artifacts, Shared Lore & Bi-Temporal Recall Filter**
   - Flags: `src/config/flags/{MAGIC_FIRST_CALL,KEEPSAKE_ARTIFACTS}.ts`
   - `src/services/coaching/{magic-first-call,keepsake-artifacts}.ts`
   - `src/agents/voice-agent/after-call-delight.ts`
   - `src/services/stores/keepsakes-store.ts`, `src/api/{keepsakes-route,engagement-routes}.ts`, `scripts/devdb/copy-user.ts`
   - `src/memory/recall/{inside-jokes-recall,fact-validity-recall}.ts`
   - Proof: `delight-magic-and-keepsakes.test.ts`, `after-call-delight.test.ts`, `keepsakes-route.test.ts`, `copy-user.test.ts`, `superseded-recall.test.ts`.

7. **PR G — Web & iOS UI Cards for Done Reports & Keepsake Artifacts**
   - `apps/web/src/ui/{on-it-done-reports,keepsakes-panel}.ui.ts` + `apps/web/tests/ui/on-it-and-keepsakes.test.ts`
   - `apps/ios-native/App/{DoneReportsCardView,KeepsakeArtifactsView}.swift`
   - Proof: `cd apps/web && pnpm vitest run tests/ui/on-it-and-keepsakes.test.ts` + `swiftc -parse`.

8. **PR H — Delight Eval Scorer & 5-Stage Validated Rollout Plan**
   - `scripts/voice-eval/delight-metrics.mjs` + `scripts/voice-eval/__tests__/delight-metrics.test.mjs`
   - `scripts/flags/rave-rollout-plan.ts` (39 safe flags validated across 5 stages; 3 experimental `CRISIS_CLASSIFIER_*` flags intentionally excluded after live Vertex + `ferni-dev` testing showed recall regressions or false 988 overrides)
   - Proof: `delight-metrics.test.mjs` + `pnpm tsx scripts/flags/rave-rollout-plan.ts`.

9. **Post-Merge Glue (lands cleanly once PRs C, D, F merge)**
   - `src/agents/voice-agent/after-call-delight.ts` (connects PR D strategist + PR F keepsakes after call disconnect)
   - `src/api/scheduled-jobs/{delight-and-reports-jobs,job-paths,index}.ts` + `infra/cloud-scheduler-delivery.yaml` (connects PR C daily note + PR F monthly becoming letter)
   - `src/agents/multi-agent/{human-audio-plane,human-audio-plane-helpers}.ts` (connects PR E avatar bridge to `feat/low-level-human-audio`)

## Live Rollout After Merge

1. Confirm `lk room list --project ferni-dev` is empty.
2. Print and apply Stages 1–5 one stage at a time on `ferni-dev`:
   ```bash
   pnpm tsx scripts/flags/rave-rollout-plan.ts --project ferni-dev --config livekit.toml
   ```
3. Run live audio evals (`scripts/voice-eval/run.sh`) and inspect `delight-metrics.mjs`, `coach-metrics.mjs`, and `temporal-physics.mjs` before promoting to `ferni-prod`.
