# Outreach that acts like a good friend: one decider, durable actions, measured

Status: plan (docs only). Owner: outreach. Supersedes nothing; extends
`docs/plans/2026-11-07-right-moment-program.md`.

## Why

Two gaps, found by reading the code paths behind the outreach jobs and the call tool:

1. **Proactive notes reach nobody.** The daily scheduler's generic check-ins are blocked on
   purpose (`OUTREACH_GROUNDED_CHECKINS`, `services/outreach/automated-scheduler.ts:196`). Their
   replacement, quote-backed notes (`proactive-channels/pondered-triggers.ts`), sits behind
   `OUTREACH_PONDERED_NOTES`, which defaults off. Even when on, a note is in-app only.
2. **The server confirm path should keep the owner's answer across a re-invoke**, and apply the
   ask-once rule and read-back cap that the legacy path has.

## Principles

- **Fold, don't add.** One decider for "should Ferni reach out now", built from what main
  already has. No second scheduler, no second gate, no second consent check.
- **Safety is part of every slice**, not a later pass. Each slice names its lane and carries red
  rows for a crisis quiet day, a minor, a held turn and a crisis-turn quote.
- **Measured by counts we already log.** No caller text in any metric. Every metric states its
  bad value, so it can go red.
- **Deterministic consent.** The owner's yes is judged by rules (`consent-words.ts`), never by a
  model granting it. A model may only take a yes away.

## What it folds (existing modules, by role)

| Role | Owner after this plan | Absorbs |
|---|---|---|
| Permission (consent, quiet hours, crisis quiet day, minor hold, budget) | `services/messaging/policy.ts` `decide()` | `proactive-channels/channel-policy.ts`; the quiet-day check in `agents/safety/crisis-quiet-window.ts` is called from here, not copied |
| Outbound action approval | `services/actions/action-gate.ts` via `tools/registry/outbound-gate.ts` | nothing new |
| In-call consent | `tools/domains/communication/outreach/outreach-server-confirm.ts` + `consent-window.ts` (the server confirm path, D1) | the legacy confirm path in `outreach-confirm.ts`, deleted after slice 1 is proven on dev |
| Candidates | `services/follow-through/follow-up.ts` (`FollowUp`) | `grounded-checkin.ts` `CheckInItem`, `proactive-channels/triggers.ts` |
| Value / intrusiveness | `follow-through/arbiter.ts` + `appetite.ts` | `decision-engine.ts`, `timing-intelligence.ts` (after a caller proof) |
| Timing | `follow-through/right-moment.ts` | `proactive-call-scheduler.ts` timing half |
| Durable action | `execution/durable-runner.ts` (`DURABLE_WORKFLOW_ENGINE`) | the per-minute pollers in `scheduled-outreach-executor.ts`, `proactive-tick.ts`; `scheduled-jobs/background-delivery-jobs.ts` keeps only a sweep |
| Crisis holds | `services/outreach/crisis-dial-hold.ts`, `agents/safety/crisis-hold-timing.ts`, `memory/writer/facts-backfill.ts` holds | unchanged; every slice calls them |
| Minor hold | the minor hold (`utils/minor-care.ts` `minorHeld`/`careHolds` in a call; slice 4 names the out-of-call source, or adds one, before slice 7) | unchanged; every slice calls it |
| Outcomes | `outreach_log`, `outreach-bq.ts`, `follow-through` close-from-reply | per-run funnel counts (slice 3) |

Before any module is deleted: `pnpm quality:knip` plus a caller grep in the same PR. The list
above names candidates, not proven-dead code.

The durable engine has known gaps that block slice 6: in-process handlers (a restart loses a
running step), list pages capped at 10, and no TTL index on finished runs. Slice 5 closes them.

## Slices (each one PR, about 400 reviewable lines or fewer, flag off by default)

Every slice runs the crisis and privacy suites. "Red rows" are tests that must fail on main
(or on a mutant of the slice) before they pass.

1. **Keep the owner's answer on a re-invoke** (`CONFIRM_KEEP_ANSWER`). Lane: crisis + privacy.
   A re-invoke after an owner turn judges that turn against the stored read-back first. It dials
   once on a yes, and only when the new args equal the stored ones (same person, number,
   purpose); changed args still get a fresh read-back. The ask-once rule and read-back cap apply
   on this path too. Red rows: yes then re-invoke dials once; no or hedge then re-invoke does not
   dial and does not re-ask in a loop; args changed gives a fresh read-back; Ferni audible gives
   no dial; a mutant that skips "judge first" turns a row red; crisis quiet day, minor, held turn
   and crisis-turn rows send nothing.
2. **Widen the yes list from measured phrases** (`CONSENT_NATURAL_YES`). Lane: privacy. A fixed
   list of natural yeses ("yeah go ahead", "sure, call them", "please do"), with a hard refusal for
   hedges and negations ("yes but", "wait", "not yet", "actually no", "hold on"). One red row per
   refusal. Flips only with the owner's yes.
3. **Outreach funnel counts** (no flag; log only). Lane: normal. Per run: candidates, each block
   reason, sends, opens, replies, opt-outs. Counts only via `utils/job-run.ts`. Red row: a run with
   one blocked and one sent candidate emits both counts; a mutant that drops a reason fails.
4. **Pondered notes: hold checks** (no behaviour change). Lane: crisis + privacy. Prove that
   `pondered-triggers.ts` respects the crisis quiet day, the minor hold and the crisis memory hold,
   and never quotes a held or crisis turn. Rows for each, plus the proactive-call quiet-day hold.
   This slice names the out-of-call source for the minor hold, or adds one, before slice 7.
5. **Durable engine gaps.** Lane: normal. Out-of-process handlers (a restart resumes the step),
   paging past 10, TTL index on finished runs. Red rows: kill mid-step resumes once; page 11 is
   reached; an expired run is gone.
6. **Outreach actions become named durable tasks** (`OUTREACH_DURABLE_ACTIONS`). Lane: crisis +
   privacy. One task per (user, follow-up, version); the run is idempotent; the per-minute
   poller becomes a sweep. Red rows: a retried task sends once; a task scheduled before a crisis
   signal does not send after it; a version bump replaces, never doubles.
7. **One decider** (`OUTREACH_DECIDER`). Lane: crisis + privacy. `decide()` becomes the single
   permission call for notes, texts and calls; candidates come from `FollowUp`; timing from
   `right-moment.ts`. Red rows: every existing sender reaches `decide()` (grep proof); quiet day,
   minor, opt-out and budget each block in one place.
8. **Note-waiting push** (`OUTREACH_NOTE_PUSH`). Lane: privacy. A web push says a note is
   waiting, with no member words (D2 default). Red row: the push payload never contains note text.
9. **Randomized hold-out** (`OUTREACH_HOLDOUT`). Lane: normal. A small share of eligible proactive
   sends is withheld, so lift can be measured rather than assumed (D3). Red row: a crisis or
   safety message is never held out.

Order: 1 first, then 3 and 4 in parallel, then pondered notes on in dev, then 2 (on the owner's
yes), 5, 6, 7, 8 and 9.

## Metrics (counts from existing logs; each has a red value)

| Metric | From | Good | Red |
|---|---|---|---|
| Owner yes to dial, one read-back | agent log: `preview stored`, `caller said yes, sending` per request | most requests | any request with 3+ read-backs, or a yes with no dial |
| Read-backs per request | same | close to 1 | rising week over week |
| Sends after a no, or to a changed person | confirm logs, audited sample | 0 | any |
| Reply within 24 h of a grounded note | `outreach_log.outcome`, `outreach_events` | rising | falling 2 weeks running |
| Opt-outs and complaints | opt-out stores, STOP keywords, push disabled | rare | above the hold-out arm's rate |
| Sends inside a crisis quiet day, to a minor, or quoting a held turn | funnel counts + audit | 0 | any |
| Promise follow-through on time | follow-through closed done / due | high | any week below the last |
| Lift vs hold-out (next-call rate) | slice 9 | above 0 | at or below 0 |

Reply rate alone is never the target: opt-outs and complaints are guardrails, because companion
apps that chase engagement drift into guilt and pressure.

Baselines and live numbers stay out of this repo; they are kept in the private evidence folder.

## Decisions

- **D1 (decided).** The server confirm path survives: it reads the stored action, the one source
  of truth. Two confirm paths let their guards drift apart. After slice 1 brings the guards to the
  server path and is proven on dev, a later PR deletes the legacy path, with knip and a caller grep.
- **D2 (default).** If a push slice ships, the push carries no member words, only that a note is
  waiting. Quoting a member on a lock screen needs the owner's yes.
- **D3 (decided).** A small randomized hold-out, yes. Crisis and safety messages are never in it;
  they are not proactive sends.
Third-party calling does not widen in this plan.

## Research behind the shape

- Decide at each possible moment whether to act, ask or wait, priced against the cost of
  interrupting: just-in-time adaptive interventions (Nahum-Shani et al., 2018) and mixed-initiative
  design (Horvitz, 1999).
- Prompt effects fade within weeks (HeartSteps), so vary content and keep a hold-out.
- Receptivity is predictable from time and context (Kunzler et al., 2019).
- People underestimate how much a reach-out is appreciated, most of all when it is a surprise
  (Liu et al., 2022): rare and specific beats frequent.
