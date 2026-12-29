# Errands end to end (2026-12-28)

Seth, 2026-12-28, on the platform bug hunt: "Lets get it all fixed". The hunt found that
errands have a tested state machine (`services/errands`, step v1), a Firestore store and
outbox (`stores/errand-store.ts`, `stores/errand-outbox.ts`) and a worker tick
(`execution/errand-effects.ts`), but nothing creates an errand, the worker's dispatcher
throws for every effect, and no call result ever reaches an errand. Everything stays
behind `ERRANDS` (off) until a dev call has been heard end to end.

## The flow, and what each PR adds

```
owner on a call ──"find me a dentist for a cleaning"──▶ start (PR 2)
   search places ─▶ create errand ─▶ candidates_found ─▶ line lookups (PR 3)
   ─▶ ask_owner "call Bright Smiles?" (said on the call) ─▶ owner says yes (PR 2)
   ─▶ owner_confirmed (spoken_yes, verified speaker) ─▶ call effect in the outbox
errand job (every minute) ─▶ dispatch call through the on-behalf orchestrator (PR 4)
   ─▶ call result ─▶ call_outcome signal (PR 4) ─▶ booked ─▶ ask "add it to your calendar?"
   ─▶ calendar + reminder effects (PR 5) ─▶ owner notices by push (PR 3)
```

| PR  | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Flag                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| 1   | `services/errands/intake.ts`: the one way to start an errand, put a signal into one (read, step, save, one retry on a lost save), find the owner's open question and say it in words. This plan.                                                                                                                                                                                                                                                                                                                                                                                          | `ERRANDS`                         |
| 2   | Voice tools: the concierge booking tools start an errand while `ERRANDS` is on (search via `discoverBusinesses`), and `answerErrand` records the owner's yes, no or cancel. The yes goes through the outbound read-back gate (`outbound-gate.ts`), so only a heard yes from the verified owner counts. Tools join Ferni's set only while `ERRANDS` is on.                                                                                                                                                                                                                                 | `ERRANDS`                         |
| 3   | Line-type lookup adapter (Twilio Lookup v2 line type), run inline at start so the question is ready on the same call, and by the worker for the outbox rows. Owner notices (`notify_owner`, `ask_owner` not yet answered) as app push.                                                                                                                                                                                                                                                                                                                                                    | `ERRANDS`                         |
| 4   | The job's `call` effect places the call through `placeConciergeBusinessCall` (its flag, holds, number and consent checks) and keeps the call id as the effect's provider ref; each tick reads the stored result of every call in flight (`execution/errand-calls.ts`) and gives the errand its `call_outcome`. Then (4b) the call process saves the booking it agreed (time, confirmation, read-back) on the call result, and the live safety resolver (`services/actions/live-safety.ts`, PR #6087) replaces `resolveSafety: null`. Until both land every call is refused as never sent. | `ERRANDS` + `UNIFIED_ACTION_GATE` |
| 5   | The `calendar` effect adds the booked slot to Ferni's calendar (synced to the owner's connected calendars) with reminders a day and an hour before (`execution/errand-calendar.ts`); the separate `reminder` effect stays refused, since the event carries the reminders. `text`, `cancel_call` and `release_hold` stay refused (owner told, nothing sent) until asked for.                                                                                                                                                                                                               | `ERRANDS`                         |

## Rules kept from the errands design

- Only the outbox drain sends anything, and every outward effect needs a recorded
  `spoken_yes` from a verified speaker plus the action gate (`errand-effects.ts`).
- Step rules are pure and versioned (`step.ts`); intake never edits an errand by hand.
- Fixtures are fictional (555-01xx numbers).

## Rollout

`ERRANDS` is the one switch. The errand job always runs its effects through the
action gate and places errand calls whatever `UNIFIED_ACTION_GATE` and
`CONCIERGE_LIVE_CALLS` say for the rest of the server, since each call already has
the owner's verified yes. It needs `ERRANDS=on` on the agent (the tools and the
booking capture) and on the web server (`deploy/ui-server/env.yaml`, the job), and
the `run-errands` Cloud Scheduler job created. The dev web server can't place calls,
so the first real errand runs in prod on Seth's account, against a business he
picks, heard on the call. Prod only on Seth's word.
