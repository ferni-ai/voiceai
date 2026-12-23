# A much smarter Ferni: three moves

Status: approved by Seth 2026-12-15 ("Build all three, in order"). Roadmap doc:
https://claude.ai/artifact/RjYmqLypP9uoH3WdkifPMh. Code read at origin/main `c4b2d317`.

## Why

The nightly sweep (issue #2407) meets 2 of 30 better-than-human targets. On 2026-12-15 the
judge's `thought` was 2.18 and `feltUnderstood` 2.17 (bar 4), the recall ledger's `update`
bucket was 0 for the third night running, and 7 calls invented a memory. The live model is
Gemini 3.5 Flash at MINIMAL thinking, which keeps the reply gap near 1.3 s; a bigger live model
would cost seconds. The deliberator (`DELIBERATION`, PR #686) thinks beside the call but is off,
was never A/B tested, and thinks at LOW on every Gemini 3.x model.

## The moves, in build order

1. **Let the nightly decide.** `NIGHTLY_ARM_FLAGS` reruns each `depth` line as a caller whose
   own overrides set the flags, and appends an off vs on table with a 95% CI. A `depth`
   capability (decisions, subtext, connections, bad plans) and a `depth-thought` bar target.
   `DELIBERATION` and `PERSON_MODEL_READ` become cohort flags so they can be armed (`DELIBERATION_DEEP` joins them after move 2; its wait is read once per call).
2. **A deep second mind.** `DELIBERATION_DEEP` (off by default): the deliberator on a reasoning
   model at high thinking, still never on the reply's path. Ship rule from
   [the deliberation A/B plan](2026-10-10-in-call-deliberation-ab.md): `thought` +0.3 with the CI
   clear of 0, no guardrail down more than 0.2, 0 offers on `hard-news`, at most $0.10 a call.
3. **Memory that stays true.** Find why the newest value loses in recall (the `update` bucket)
   and fix the reader, behind a flag if live behaviour changes.

Each is one PR from `origin/main` on its own `claude/smarter-*` branch. Nothing turns on in prod
without Seth's OK after dev numbers.

## Measuring

Arm nights: `NIGHTLY_ARM_FLAGS="DELIBERATION=on"` against off, then
`"DELIBERATION=on DELIBERATION_DEEP=on"` against `DELIBERATION=on` once move 2 merges. A flag
counts when two arm nights out of three agree. The held-out recall worlds rotate by day
(`recall-eval.mjs` `pickWorlds`), so compare recall on the same worlds, not night over night.
