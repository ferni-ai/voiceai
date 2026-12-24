# Beat Muse, dots and the frontier (2026-12-19)

Seth, 2026-12-19: "get all other features and capability planned, built and
completely delivered, on the frontier, and prove it award-winning and SOTA."

Tracking: parent issue #5565 (one child issue per move, #5566-#5574).

Research behind this plan: the Dec 18 report "Beat Muse Dots and frontier"
(project files). Short version: Meta's Muse and OpenAI's dots are task agents
in a mascot shell. Neither coaches, voice comes second for both, and both have
trust problems. ChatGPT GPT-Live and Gemini 4 Live made full-duplex voice and
"assign it, hang up" table stakes. Ferni wins on depth: a voice-first coach
that visibly listens, remembers honestly and calls you about what you told it.
Most of that is built and off. Quality is the blocker: nightly humanLikelihood
0.286 against a 0.7 bar, 2 of 30 better-than-human targets (issue #2407).

## Rules for every PR in this plan

- One issue per PR, `Closes #N`, branch from `origin/main`, about 400
  reviewable lines, new behaviour behind an off-by-default flag, both flag
  states tested, a test seen to fail.
- Search open PRs first. Where an open PR already covers a move, land or
  finish it instead of writing a second copy (see "Related work").
- Flags turn on in dev first, prod only after they are heard on dev and Seth
  says yes in his own words. Dev is shared with Seth's terminal session's
  deploy loop; secret changes wait for an empty room and that loop.
- Proof is the nightly sweep on #2407 plus `voice-eval` runs on dev, pasted
  into each PR. No self-graded claims.

## The moves, in build order

| # | Move | Kind | Proof (from #2407 unless noted) |
|---|---|---|---|
| 1 | Dev runs prod's flags; zero false 988, invented memories, invented calls | Finish | crisis false alarm 4→0, invented memory 5→0, invented call 2→0, five clean nights |
| 2 | Coaching shape: react first, ask less (`COACH_REFLECT_FIRST`, plan `2026-12-12-coach-call-shape-plan.md`) | Finish | question-end ≤0.15, reaction-open ≥0.6, humanLikelihood, feltUnderstood |
| 3 | Listening avatar on, with reduced-motion and frame budgets | Finish | visual rapport A/B, FPS on mid-tier Android, reduced-motion e2e |
| 4 | Recall fix and editing memory by voice | Finish | recall ledger 0.121→0.8, first-call recall 1.0, cross-call 0.95 |
| 5 | Ferni calls you in his own voice about what you told him | Finish | followThrough, answer rate, STOP rate |
| 6 | Felt latency: backchannels, patience, "one sec" on tool turns; Duplex spike | Finish, then new | p50 1,303→<1,000 ms, p90 <1,500, tool p50 <1,500 |
| 7 | Promises become tracked life outcomes (`LIFE_OUTCOME_LEDGER`) | Finish | commitments per call, % kept at check-in |
| 8 | Text Ferni back | Owned by the "two-way texting, email and vision" thread | |
| 9 | Honest live reports on calls made for you | Finish | invented call 0, re-asked 0 |
| 10 | One authored character rig that moves with what Ferni means | New | lip-sync and expression ratings, ~0 render cost per minute |

## Related work (as of 2026-12-24)

Merged, build on these:

- Move 4: #5332 (contact numbers in recall), #5450 (forget and correct by id).
- Move 6: #5557 (sub-800 ms end of turn, Rust barge-in).
- Measurement: #5323 (nightly per-caller flag arms) lets each move be A/B'd per
  caller on the same night.
- This plan's own PRs, flags off: #6132 (move 3, one reduced-motion gate),
  #6133 (move 4, voice memory edit), #6134 (move 7), #6138 (move 2, P1a),
  #6139 (move 6, holding line).

Closed without merging on 2026-12-22, so the work is still to do; start from the
child issue, not the closed PR:

- Move 2 and 6 (#5567, #5571): #5535 (live prosody, rupture repair, anti-sycophancy).
- Move 6 (#5571): #5239 (low-level human audio), #5271 (duplex actuator loop).

What is left of move 2 (P1b reflect-first policy, the #5535 work) is tracked in
#6224; what is left of move 6 (the #5239 and #5271 work, and counting calls that
got both a holding line and a real answer) is tracked in #6225.
- Move 5 and 9 (#5570, #5573): #5313 and #5322 (human-assistant outreach outcomes).

## Open owner decisions

- AI disclosure: California SB 243 and EU AI Act Art. 50 against the repo rule
  "No AI-disclosure prompt changes". Seth and legal decide; nothing in this
  plan changes disclosure.
- Prod flag flips (moves 1, 3, 5): Seth's yes per flag after a dev listen.
