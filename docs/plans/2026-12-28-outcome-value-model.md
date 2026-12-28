# Delayed-outcome value model and outcome study (breakthrough move 7)

Issue #6387, move 7. Parent plan: `docs/plans/2026-12-28-intelligence-breakthrough.md`.

## Why

Every number Ferni is tuned on today is read within the call: an LLM judge's score, a humanness
score, a turn-taking score. A friend is judged on what happens to the person weeks later. Two
findings make that the frontier:

- Slingshot's Ash (arXiv 2609.14648, Sept 2026, the company's own study) trained a value model
  with behaviour heads at several horizons. It used the model to rank its own candidate replies,
  then ran a three-week A/B with about 6,700 users per arm. Retention rose 2 to 3 points, and so
  did positive affect, insight and behavioural activation.
- Companion use carries dose-related risk. In the OpenAI/MIT study (arXiv 2503.17473), more
  daily use went with more loneliness, less socialising and more dependence (correlational). In
  trials, effects shrink against an active comparator. In a 2026 JMIR pilot, a purpose-built bot
  did not beat plain ChatGPT.

So the target must be the person's life outcomes, never engagement. And the claim must survive
an active comparator.

## What exists (on main, off)

- **Life-outcome ledger**: `services/outcomes/life-outcome-ledger.ts` (LIFE_OUTCOME_LEDGER),
  `bogle_users/{uid}/life_outcomes`. It holds consent-gated numbers only, at 30/90/365-day
  horizons. Commitment check-ins feed it (`check-in-ledger.ts`).
- **Wellbeing and social-vitality micro check-ins**: `outcome-micro-checkin.ts`. Two questions,
  at least 14 days apart, and never when the person is distressed.
- **Stepped-wedge and N-of-1 lift estimator**: `stepped-wedge-attribution.ts`. Its
  `ENGAGEMENT_ONLY_PROXY_METRICS` already rejects session duration, call count, streaks and app
  opens as outcomes.
- **Per-person forecast ledger**: ontology predictions scored by sentient calibration. Move 4
  (#6412) writes the first forecasts.

Nothing new is needed to collect outcomes. What is missing is a model that links what Ferni does
in a call to those outcomes, and a study that can show cause.

## Part A: the value model (offline only)

**Target.** For each call, the change in the person's verified outcomes over the next 7 and
30 days:

- commitment closure (check-ins: kept 1, partly 0.5, not yet 0);
- the wellbeing composite from micro check-ins;
- offline social contact (micro check-in, second question).

Retention, minutes and call count are never targets. Of these, only "called back within 7 days"
may be used, as a feature, and only alongside a dependence head that it cannot outweigh.

**Features per call.** These are logged already or cheap to log, and carry no words:

- did Ferni follow through on something;
- did the person name a next step;
- did they say "you got that wrong";
- did Ferni widen their world (mention a friend or family member, nudge toward people);
- reply-shaping flags in force;
- call length.

**Heads.** Commitment kept at the next check-in, wellbeing change, social-contact change, and a
**dependence head**. The dependence head fires on more calls per week while social contact falls
(the pattern the MIT study saw).

**Use.** The model only ranks. It never writes replies or prompts.

1. Nightly: rank the deliberator's candidate next-call openers and briefs (best-of-N, off the
   voice path).
2. Eval: score prompt variants on replayed calls, next to the judge numbers, as a second opinion
   no LLM judge controls.
3. Never optimise against the dependence head's opposite. A variant that lifts the value score
   and also lifts the dependence head is rejected.

**Gate before any use.** The model has to beat a per-person base rate out of sample. Use the same
prequential Brier test as move 4. Until it does, it is a report, not a ranker. This needs many
people with months of check-ins, so Part A starts as logging plus a monthly report.

**Code.** It lives in `services/outcomes/` next to the ledger: a pure model in a `value-model.ts`
module, and a nightly job behind a new default-off flag. It should be one PR for the logging and
one for the report. Ranking comes later, behind its own flag.

## Part B: an outcome study with an active comparator

This is a design to pre-register. **Running it is Seth's decision**, because it involves real
people, consent and possibly ethics review. Nothing here recruits anyone.

- **Question.** Over 8 weeks, does Ferni improve wellbeing and commitment follow-through more
  than an active comparator, without raising dependence or cutting human contact?
- **Arms** (1:1:1, randomised at sign-up, opt-in adults only, minors excluded):
  1. Ferni as shipped.
  2. Ferni with memory, person model and follow-through off (plain warm chat). This isolates
     "understands you over time", the claim the breakthrough plan makes.
  3. A structured journaling prompt by text, the same number of touches a week. This is the
     active comparator.
- **Primary outcome.** WHO-5 change from week 0 to week 8.
- **Secondary outcomes.** Commitment closure rate, the three-item UCLA loneliness scale, offline
  social contacts per week (self-report), and goal attainment scaling.
- **Safety and dependence outcomes.** Emotional-reliance items, problematic-use items, and calls
  per week against social contacts. Pre-set harm rule: if arm 1 shows more loneliness or
  dependence than arm 3 at week 4 at a pre-set threshold, stop that arm.
- **Follow-up.** Week 12, four weeks after use ends. Most published trials stop at 8 weeks;
  durability is the gap in the literature.
- **Size.** A WHO-5 difference of 5 points (SD about 20), two-sided alpha 0.05, power 0.8, gives
  about 250 analysed per arm. Allowing 35% dropout (the Kai trial's rate) means about 390
  enrolled per arm. A smaller pilot (about 60 per arm) checks feasibility and dropout first.
- **Analysis.** Pre-registered: intention to treat, a mixed model with a baseline covariate, and
  Holm correction across the secondaries. The stepped-wedge estimator is the in-product check,
  not the trial analysis.
- **Data.** Numbers only, in the existing consent-gated ledger. No transcripts leave the product.
  People can erase their data at any time (the ledger already supports erase and export).

## Decisions for Seth

1. Whether to run the pilot, and who reviews it (an IRB or an independent ethics reviewer).
2. Whether arm 2 is acceptable to offer: it is a lesser product for 8 weeks.
3. AI disclosure in the consent form. The study cannot run in New York or the EU without it
   (NY companion law, EU AI Act Art. 50). This is Seth and counsel's call, as the parent plan
   says.

## Order

1. Logging PR: the per-call features above, flag off, numbers only.
2. Monthly report PR: the value model fitted offline, scored with prequential Brier against the
   base rate.
3. Pilot, only on Seth's yes.
4. Ranking, only after step 2 shows skill above 0.
