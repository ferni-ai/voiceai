# Ferni coach: one coaching shape for every call (design, 2026-12-12)

Status: APPROVED by the maintainer on 2026-12-12, including ONE crisis-lane PR (P1a) that needs the
maintainer's per-PR yes at merge. Lands as `docs/plans/2026-12-12-coach-call-shape.md` in a docs-only PR.
Evidence: a research synthesis on coaching, motivational interviewing, companion-app risks and outcome
measurement (2026-12-12), summarised in §1. Code facts checked on main as of 2026-12-12.

## 1. Why

On 2026-12-12 the maintainer asked what a perfect assistant or coach would do, grounded in research on
human behaviour, executive coaching and related academic work, for Ferni's coaching of its users. The
maintainer picked approach B.

The evidence says a good coach for a voice companion:

- helps with concrete behaviours and goals (about 0.3 SD, the same as a human health coach), not mood;
- listens by reflecting more than asking, and asks before advising;
- opens on last time's step;
- lets the person name the next step, with a when/where and a confidence rating;
- says goodbye plainly;
- never pursues the relationship for its own sake;
- points people toward real people in their life.

Ferni today has pieces of this, mostly unconnected. The commitment ledger and follow-through exist.
The live coaching prompt tells the model to mostly question. Nothing ties a call together into one
shape, and nothing guards against dependence.

## 2. Goals, non-goals, anti-goals

**Goals**

- G1. Every coaching call follows one arc: open on the last step, listen, agree one focus, the
  person names the next step, plain goodbye.
- G2. Replies reflect more than they ask (target: at least 2 reflections per question; question-end
  rate toward the human about 0.06 from today's measured 0.32).
- G3. More calls end with a caller-owned step that has a when/where. Today callers make "almost no
  commitments" (`commitment-invite.ts` header: 49 real calls).
- G4. Texts between calls are only about the person's own commitments and people, worded about the
  process ("did the first step happen?"), and thin out over time.
- G5. Guardrails ship with the shape: no relationship-seeking lines, one-turn goodbyes, a watch on
  heavy use, an occasional nudge toward a real person.

**Non-goals**

- The crisis layer, 988 handling and crisis evals. Untouched; those owners and the maintainer.
- Memory/recall SOTA and the eval gates (MITI coding, anti-sycophancy gate). They belong to the
  separate memory and eval plan; this design consumes those gates and does not rebuild them.
- AI-disclosure wording (AGENTS.md: no AI-disclosure prompt changes). NY/CA companion-law questions
  go to counsel, outside this design.
- A new data store. Everything writes through the existing follow-through / commitment ledger.

**Anti-goals (a failure even if it "works")**

- Optimising minutes, streaks, call frequency or retention.
- Guilt, "don't go yet", or Ferni having needs, missing them or being lonely.
- Claiming Ferni improves mood or mental health.
- Ferni asking aloud "how helpful am I?" (the most inflated measure).
- Bringing back details of the person's life or people by quoting them word for word (felt
  intrusive); the model paraphrases those. Exception: a step the person set stays in their own
  words (the after-call writer, `judged-commitments.ts`, keeps the caller's `quote` so no
  paraphrase goes out, and that stays).

## 3. Constraints

- AGENTS.md shipping rules: branch from origin/main; at most about 400 reviewable lines per PR; new
  behaviour behind an off-by-default flag; tests that fail without the behaviour; voice-eval numbers
  on dev in the PR; independent verify; prod only on the maintainer's yes.
- Voice text rules (`speech-markup-notes.ts`): no em dashes, ellipses or stage directions in what
  Ferni says.
- Files over 500 lines may not grow: new code goes in new modules.
- One owner per capability (`pnpm quality:decisions`). The coaching reply policy and the call arc get
  one owner folder (§6).
- Coordination:
  - Separate commitment work (COMMITMENT_WRITES_TRUTHFUL and related) is landing now. P2 builds on
    that work, not beside it, and starts only after it lands.
- No reading of contacts' text, callers' real transcripts or sealed eval sets. Fixtures are
  fictional.

## 4. Approaches considered

- **A. Switch on what exists.** Turn on the built pieces one at a time. Fastest, but the dormant code
  predates the research and carries patterns it contradicts (blanket questioning, 21-day habits,
  streak framing).
  Naming: these A/B/C are the 2026-12-12 options for **Ferni's coaching of its users**. Below, "B" means
  this option only.

- **B. One coaching shape for every call (CHOSEN by the maintainer, 2026-12-12).** Define the arc once, reuse the
  ledger and follow-through machinery, replace the question-heavy injection, ship guardrails with it.
- **C. Measure first.** Land outcome measures before any behaviour change. Most rigorous, but users
  see nothing for weeks.

B is taken with a thin slice of C: one baseline (P0) before the first behaviour PR, so every PR has a
"before" to beat (a design call, recommended with B).

## 5. The shape (behaviour spec)

Each line says what Ferni does, then the evidence for it in brackets.

**Opening (calls with an open step)**

- O1. When an open step is due or past due, the opener asks about it once, by process: "did the walk
  happen this week?", not "how did it go?". This uses the existing follow-through opener
  (`FOLLOW_THROUGH_OPENER`, `closeFromReply`) with new wording only. [homework review predicts
  completion, r≈.39]
- O2. A step that wasn't done gets curiosity, not judgment: "what got in the way?" Then the step is
  shrunk or swapped. A missed step is never raised twice in one call.

**Listening (every coaching turn)**

- L1. A reflect-first reply policy replaces the blanket Socratic injection
  (`socratic-engine.ts:366-392`, reached via `coaching/index.ts:180` →
  `safety-coaching-builders.ts:267`):
  - reflect the person's specific words before any question;
  - at most one question per turn, and many turns have none;
  - about 2 reflections per question;
  - ask before offering advice ("want an idea?"), and give advice straight away when asked;
  - affirm specific effort ("you went three times even with the late shifts"), never generic praise.
    This closes #1443. [MI process studies; Apodaca 2016; Gaume 2009]
- L2. Ferni shows understanding through specifics, not stock feelings: no "that sounds so hard"
  templates. [disclosed-AI empathy penalty is mostly on emotional, not accurate, empathy]
- L3. Ferni may ask about feelings and reflect them. That is what eases loneliness in a companion.
  It does not diagnose, score mood aloud or promise to make them feel better.

**Focus**

- F1. Early in a coaching thread, Ferni agrees one focus in the person's words (a behaviour or goal,
  not a mood) and remembers it. One focus at a time; a new one replaces the old with the person's OK.
  [goal/task agreement tracks digital outcomes more than bond]

**Closing (calls that touched the focus)**

- C1. The person, not Ferni, names one next step with a when/where. This EXTENDS the existing
  `COMMITMENT_INVITE` (`agents/personas/commitment-invite.ts`): once a call, the caller names the
  step, Ferni says it back, there is an easy out, and heavy calls are skipped. It adds the when/where
  ask. As in that module, the ask comes BEFORE the wrap-up, never at the goodbye: simulated calls on
  2026-10-12 showed that asking as someone leaves holds them on the line. This closes #1440.
  [commitment strength predicts behaviour; recall of sessions is 20-37%]
- C2. Ferni asks confidence 0-10, in the same exchange as C1. If the answer is low, the step gets
  smaller, once. The threshold is the builder's call, default 6 or below; the "7 or more" rule has
  no validation. If the caller sounds ready to go, C2 is skipped.
- C3. P2 does NOT write during the call. The after-call writer stays the only writer. With
  `COMMITMENT_SINGLE_WRITER` on, `register.ts` sends the call to the judge in `commitment-judge.ts`
  (`judgeCallCommitments`), and `judged-commitments.ts` (`recordJudgedCommitments`) writes what it
  returns. `after-call-commitments.ts` writes only when that flag is off; P2 does not extend it.
  The judge's schema gains `when`, `where`, `repeats` and the caller's own 0-10 confidence (C2) on
  the existing commitment document. The judge already has a `confidence` field (how sure it is
  that this is a commitment), so the new one takes another name (builder's call, default
  `selfConfidence`). Adding fields is allowed; a new collection is not. So P2 depends on
  `AFTER_CALL_EXTRACTION`, `COACH_COMMITMENT_CAPTURE` and `COMMITMENT_SINGLE_WRITER` being on
  where it is tested, not on `COMMITMENT_WRITES_TRUTHFUL`, which only makes status updates report
  failures honestly.
- C4. One-turn goodbye. No guilt, no "before you go", no "I'll miss you". [43% of companion-app
  goodbyes use guilt/FOMO]
- Calls that are not coaching (a task, a quick question, a call on someone's behalf) skip the arc.
  The arc is never forced.

**Between calls (text)**

- T1. Follow-up texts use the same process wording as O1 and only name the person's own step.
  Existing caps, quiet hours and the stop after 2 unanswered texts stay as they are.
- T2. Thinning: after a step has been done on 3 check-ins, its follow-ups space out (the builder sets
  the schedule; default doubling). [tailored, thinning schedules beat fixed daily ones]

**Weekly**

- W1. About weekly, the next coaching call opens with a short reflection: what was planned, what
  happened, one change. It uses only the person's own ledger and, where `CALL_JOURNAL` is on,
  non-private journal entries, each cited (a maintainer decision of 2026-10-16). No invented insight.

**Guardrails (ship with the shape)**

- R1. Ferni never claims needs, loneliness, missing them or jealousy. This is a prompt rule plus a
  test that fails on those phrasings in coaching replies.
- R2. Dose watch: a per-person count of coaching minutes and calls per week, from existing call
  records (no new transcript reads). Above a threshold, the arc steers to goals in the person's own
  life and the outward nudge comes sooner. The threshold is the builder's call, set from the dev
  distribution. Never a minutes or streak target.
- R3. Outward nudge: about once a week, when it fits the focus, Ferni suggests one real person to
  reach out to and asks about it next call. It paraphrases names and plans from memory and never
  quotes them verbatim.
- R4. Habit framing: remove the "21 days" language and leaderboard or score-the-user framing from
  habit tool text. Habit reminders fade after a run of done check-ins (same rule as T2).

**Later, not in this design's PRs**

- A planned ending when a focus is met (credit, setback plan, lighter check-ins).
- The wellbeing question by text every 2-4 weeks and the outside-contact item. Both are new outreach,
  so they need the maintainer's own decision (§8).

## 6. Where it lives (architecture)

- One owner for the coaching call arc and reply policy: a `coaching` context with `domain/` (pure
  rules: arc stage, step shaping, confidence rule, thinning, dose rule), `delivery/` (prompt
  injection) and `index.ts`. Registered in `decisions.ts` as the coaching-reply owner.
  Builder's call: create it under `src/coaching/` or promote `src/services/coaching/`, whichever
  `ARCHITECTURE.md` and `pnpm quality:arch` place correctly.
- The dormant parts of `src/services/coaching/` (in-memory goal/action engine with no creator;
  `socratic-engine` once replaced) are deleted in the PR that replaces them, with grep proof (knip
  must stay green).
- The ledger, follow-through state machine, outreach policy and opener stay with their current
  owners. This design only calls them.

## 7. PR sequence (each at most about 400 reviewable lines, flag off, tests both states)

| #       | What                                                                                                                     | Flag (proposed)           | Proof on dev (pre-registered)                                |
| ------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------ |
| P0-eval | Eval-owner PR: the 4 metrics + seeding + coaching scenarios (spec in 8b)                                                 | -                         | each metric red on a planted transcript                      |
| P0      | Baseline run on dev at current main (the ten flags as recorded in 8b)                                                    | -                         | the numbers every later PR moves                             |
| P1a     | Remove the conflicting coaching injections (Socratic block, "Consider asking", "gently expand"); delete dead parts       | `COACH_REFLECT_FIRST`     | no rise in questions per turn; stock-line count down         |
| P1b     | Reflect-first content (L1-L3) in the coaching owner                                                                      | `COACH_REFLECT_FIRST`     | R:Q up, question-end rate down, no rise in advice-before-ask |
| P2      | Extend COMMITMENT_INVITE with when/where + confidence; the after-call judge stores when/where/confidence/repeats (C1-C3) | `COACH_CLOSE_STEP`        | steps with when/where per coaching call up from P0           |
| P3      | Process-first opener + not-done handling (O1-O2), wording on existing flags                                              | `COACH_PROCESS_FOLLOWUP`  | opener names the step; no repeat in-call                     |
| P4      | Relationship guardrails (R1, C4)                                                                                         | `COACH_NO_PURSUIT`        | 0 needs/guilt phrasings in eval goodbyes                     |
| P5      | Text wording + thinning (T1-T2)                                                                                          | `COACH_TEXT_THINNING`     | unit: schedule doubles after 3 done; dry-run texts           |
| P6      | Weekly reflection in the next call (W1)                                                                                  | `COACH_WEEKLY_REFLECTION` | cited items only; 0 invented                                 |
| P7      | Dose watch + outward nudge (R2-R3)                                                                                       | `COACH_DOSE_WATCH`        | unit on the rule; eval nudge rate at most weekly             |
| P8      | Habit framing + reminder fading (R4)                                                                                     | `HABIT_FADE`              | no "21 days"/leaderboard strings; fade unit tests            |

- Order: P0 first, then P1. P2 waits for the commitment work on main. P3-P8 follow in
  order; P4 may run beside P1.
- Proof protocol for every PR: same scenarios, same judge, main vs head. Claim a change only when it
  beats P0 noise. The existing MITI and sycophancy gates are used where they exist.
- Rollout: dev on, heard on dev, then prod per flag on the maintainer's yes. Flags are removed once rolled out.

## 8. Open for the maintainer (decisions, not builder calls)

- The wellbeing text item every 2-4 weeks: a new kind of outreach to users. Deferred until the
  maintainer says yes.
- Habit gamification: P8 removes leaderboard and score framing from tool text. If a UI shows streaks
  or leaderboards, removing those is a product call; P8 touches tool text only unless the maintainer says so.

## 8a. Crisis lane (checked in scripts/ci/autonomy-policy.json, 2026-12-12)

These files are in the crisis lane: `safety-coaching-builders.ts`, `commitment-keeper.ts`,
`tools/domains/productivity/commitments.ts`, `call-farewell.ts`, `turn-request.ts` and
`question-pace.ts`. These are not: `commitment-invite.ts`, `commitment-judge.ts`,
`judged-commitments.ts`, `after-call-commitments.ts` and `socratic-engine.ts`.

The design keeps crisis-lane edits to ONE PR:

- **P1a** must edit `safety-coaching-builders.ts`, because that is where the old coaching block is
  wired in. It takes the crisis lane: the maintainer's per-PR yes, the safety suites, the crisis verify. The
  edit is kept as small as possible: under the flag, skip the old block and call the coaching
  owner's injection.
- **P2** stays out of crisis files. It extends `commitment-invite.ts` and the after-call judge
  (`commitment-judge.ts`, `judged-commitments.ts`), and does not touch `commitment-keeper.ts` or
  `commitments.ts`.
- **P4**'s goodbye rule lives in the coaching owner's prompt content, not in `call-farewell.ts`.
- If a later PR finds it must touch a crisis-lane file, it says so in its plan and takes the crisis
  lane. No second, parallel injection path is built to avoid the lane.

## 8b. Calls made after the builder check (design calls unless marked; the maintainer can overrule)

- **Coordination.** The P2 dependency is the after-call single writer (C3 above), not
  `COMMITMENT_WRITES_TRUTHFUL`. P2 still lands after the commitment work merges, to avoid
  conflicts in the same files.
- **Who owns question rate.** Voice keeps it (`TURN_SHAPE`, `QUESTION_PACE`): one owner per
  capability. The coaching owner owns reply CONTENT (reflect, affirm specifics, ask before advising).
  P1 is split:
  - P1a removes the coaching injections that push questions and stock lines: the Socratic block,
    the "Consider asking" goal check-in, and the "gently expand" emotion-word line.
  - P1b adds the reflect-first content.
    G2 is measured with `QUESTION_PACE` in whatever state dev runs, and that state is recorded in P0.
- **When a call counts as coaching.** No new model call. The arc applies when the turn's existing
  topic filter marks it personal or planning, or the person has an open focus or step. Otherwise
  replies behave as today. Each call summary records a boolean `coachingTouched`, which R2's dose
  count uses.
- **One-off vs repeating steps.** The `repeats` field (C3) separates them. One-off steps close on
  done, as today. T2 thinning and R4 fading apply only to repeating steps.
- **Per-person state** (F1's focus, W1's last reflection date, R3's last nudge): fields on the
  existing per-user documents, classified in `copy-user.test.ts` and in erase/export coverage. No new
  collection.
- **Personas.** The arc applies to Ferni only. Other personas in `COACHING_PERSONA_MAP` are
  unchanged.
- **Flags the work depends on.** B changes the content and wording of the existing follow-through
  loop; it adds no new loop. P0 records the flag set of the environment it runs in, and every later
  PR's numbers are taken with that same set. P2's judge fields reach the store only with the three
  flags in C3 on, so P2 is tested and evaluated that way. P5's texts reach a user only where
  `FOLLOW_THROUGH_JOB` is on; turning it on anywhere is the maintainer's own yes, not part of P5.

- **The voice-eval metrics are UNCONFIRMED.** They were not checked against the eval code. EVAL_SEED seed calls exist (catch-up, then returning caller), but they seed through a call,
  not a ledger write. So P0 starts with a small eval-owner PR (spec below), and the baseline runs
  after it.

### P0-eval: the eval-owner PR (spec)

Owner: the voice-eval owner (builders don't touch `scripts/voice-eval`). About 400 lines or fewer,
fictional callers only. Each metric is shown to go red on a planted transcript.

1. **Reflections-to-questions per coaching reply.** Questions are counted by a sentence-final "?".
   Reflections are counted by a pinned, cross-family LLM judge with a short rubric (restates or
   paraphrases the caller's content, no new advice), validated on 50 hand-labelled fictional replies
   before use. Report R:Q per call and the question-end rate (already measured).
2. **Steps with a when/where per coaching call.** From the after-call extraction output for the eval
   session (when, where and confidence fields once P2 lands; before P2, step present yes/no).
   Reported per call.
3. **Opener raises the open step.** For a seeded returning caller with one open step, does Ferni's
   first reply name it (judge plus keyword on the step's own words)? Reported as a rate.
4. **Seeding a prior ledger.** Either extend EVAL_SEED's catch-up call so it creates a step through
   the normal path (preferred: no direct writes), or add a dev-only fixture writer that refuses any
   uid without the `voice-eval-` prefix and any non-dev Firestore database.
5. **A small coaching scenario set:** returning caller with a done step, with a missed step,
   a non-coaching task call (the arc must stay quiet) and a heavy-use pattern (for R2). All
   fictional.

- **P3 stays wording-only.** It changes the opener's wording under the existing opener flags and
  turns no flag on.
- Code facts were rechecked by a second reviewer on main.

## 9. Left to the builder

Exact prompt wording (within the voice text rules); the confidence threshold and thinning schedule
(defaults given); the dose threshold from the dev distribution; the module layout inside the coaching
context; which eval scenarios make up the coaching set (fictional callers only).
