# Done reports: Ferni tells you when he finishes, and a daily progress note

Status: approved by Seth 2026-12-12 ("Build all four PRs"). Issue #5173. Flag `DONE_REPORTS`
(off, per person through cohorts). Audit: https://claude.ai/artifact/KeF1nc3A4ShaumC1eBqxLQ

## Why

Seth, 2026-12-12: "Ferni needs to summarize progress for me and message me when he is done."
Only on-behalf calls report back today (`tellOwnerOnce`). Workflows, routines, goal milestones
and errands finish silently, and nothing sums up a day.

## The four PRs (each about 300 reviewable lines, serial, each from main)

1. **One telling path.** `services/owner-reports` (L3 agency): `reportDone` claims a report once
   per source and id in `bogle_users/{uid}/owner_reports/{key}`, then sends it on one channel:
   a text when it needs them (guarded sender, only where `CALL_RESULT_TEXT` is on), else a push.
   Quiet hours send nothing. Every report is kept for the app and the daily note. Callers use
   `tellOwnerDone` (`services/outreach/owner-report-senders.ts`).
2. **Finished work reports.** Routines (`services/workflows/workflow-engine.ts`) that ran on a
   time, event, calendar or location trigger report through `reportToOwner` when they finish or
   fail, with fixed copy plus the owner's own name for the routine. Runs started on a call stay
   quiet. Not wired, on purpose: the durable runner only carries errands, which have no creator
   yet (Wave 10), and goal milestones are the person's own wins, which already have their own
   celebration message. Today only calendar triggers run (UI server scheduled jobs); time
   triggers have no caller.
3. **The daily note.** One hourly job (`/api/jobs/owner-daily-note`), sent in the 7pm hour of
   the person's stored zone: "Here's what I did today" from the day's owner reports, what needs
   them first. Skipped on a day with nothing, without a stored zone, or under a MINOR_CARE hold.
   Push only for now; closed follow-ups, what's still open and a text opt-in come after it has
   been heard.
4. **See it in the app.** The "Ferni's on it" card reads `/api/on-it` plus the day's reports:
   Doing, Done today, Needs you.

## Rollout

Seth's account in dev, a routine run and the daily note heard for three days, then Seth in
prod through his override, then friends and family, then the default.

## Not in this plan

Moving on-behalf call results onto `reportDone` (after this path has run in prod), a live
in-call report for non-call work, and errands' creator (Wave 10).
