# Owner reports

Ferni tells its owner, once, when something he did for them finished or failed, and keeps
every report for the app and the daily note. Plan: `docs/plans/2026-12-12-done-reports.md`
(issue #5173). Behind `DONE_REPORTS` (off), read per person.

- `owner-report.ts`: pure rules. The once-only key, the channel order (a text only when it
  needs them and texts are on, else a push; the app always), and the line (no em dashes or
  ellipses, at most 300 characters).
- `report-done.ts`: claim, then the first channel that takes it. Quiet hours send nothing.
- `daily-note.ts`: the 7pm note in their zone, from the day's reports (what needs them first,
  three named, the rest counted; nothing finished, no note). It is itself a report with source
  `note` keyed by their local date, so it goes once a day. The hourly job is
  `services/outreach/owner-report-daily-note.ts` (`/api/jobs/owner-daily-note`).
- Ports: `OwnerReportStore` (Firestore: `services/stores/owner-report-store.ts`,
  `bogle_users/{uid}/owner_reports/{key}`) and `ReportSenders`
  (`services/outreach/owner-report-senders.ts`, which callers use through `tellOwnerDone`).
- A report holds Ferni's own words and the owner's own labels only. Never another
  person's words, numbers or emails.
- On-behalf call results still go through `tellOwnerOnce` (call-result-once.ts); they move
  here only once this path has run in prod.
