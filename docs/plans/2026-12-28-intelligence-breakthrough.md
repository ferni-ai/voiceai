# Intelligence breakthrough: seven moves beyond the 100 (2026-12-28)

Issue: #6387. Seth, 2026-12-28: "Go ahead and do it all". This builds on the project report "Ferni intelligence breakthrough" (Dec 28 research) and the list of 100 frontier moves.

## Thesis

Frontier models have saturated single-exchange tests. Big Bench Audio is at 96 to 99.8%, and text empathy is rated above crisis responders. Where they still fail is understanding over time. On SimpleToM, behaviour prediction lags explicit mental-state naming, and a mental-state reminder at reply time closes much of the gap (GPT-4o: 49.5% to 82.8%). Memory profiles also raise sycophancy, and LLM judges score empathy higher than human experts do. Ferni wins by understanding one person better each month, and by proving it with numbers no LLM judge controls.

Most of the parts already exist on main, off and never measured. Each move consolidates, wires and measures what exists. A new copy of an existing module is not allowed (AGENTS.md "One way to do each thing").

## Moves, owners, proof

| # | Move | Owner | Builds on | Proof (gate) |
|---|------|-------|-----------|--------------|
| 1 | Nightly tests that can't be gamed: a hidden holdout, canary scenarios, a second caller model, a same-build noise floor, and per-dimension judge calibration | this plan | `scripts/voice-eval/nightly/` (after the nightly repair lands) | A canary that passes fails the night. Judge-human agreement is reported for each dimension. A change counts only above the noise floor. |
| 2 | One nightly memory pass checked against raw transcripts | this plan | `src/memory/dynamic/fact-supersession.ts` (MEMORY_VALIDITY); replaces the overlapping consolidation modules | A/B on fixed recall worlds with a stale-memory penalty |
| 3 | The slow mind hands the voice a behaviour prediction, not a list of traits | person-understanding work | THEORY_OF_MIND, PERSON_MODEL_READ, DELIBERATION_DEEP | Three-arm applied theory-of-mind eval |
| 4 | A per-person prediction log, scored against that person's base rate | this plan | new module with a read port | Brier score below the base-rate Brier score per person; pattern insight is gated on it |
| 5 | Paired sycophancy probes: the same conflict told from each side | this plan | the nightly judge | Side-flip agreement rate is at or under target and blocks a release |
| 6 | Matched-pair tone eval: same words, different delivery | this plan (eval); voice work owns the tone modules | the existing vocal-tone flags | Ferni's next action differs by delivery where it should |
| 7 | A delayed-outcome value model and an outcome-study design | this plan | the life outcome ledger | Pre-registered design with an active comparator and dependence measures |

## Order

Move 4 and move 5 first: both are new code with no overlap. Move 6's eval next. Then move 1 once the nightly repair merges, then move 2, then move 7.

## Rules

- Every move ships behind a default-off flag (or as an eval that changes nothing live), with its target metric in the PR.
- Nothing turns on in dev until the nightly repair's first comparison is in. Prod only after dev nights.
- AI disclosure is not changed in prompts. Notices under the NY companion law and EU AI Act Art. 50 are a decision for Seth and counsel.
