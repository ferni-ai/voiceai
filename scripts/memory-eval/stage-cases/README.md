# Memory stage cases (DEV set)

Hand-labelled, fictional callers for the memory stage scores (#4665): extraction, update and
recall, each scored on its own (`scripts/memory-eval/stages-lib.ts`).

**This is an openly authored development set, not a held-out set.** It was written by the same
builder lanes that build the memory code, in the open repo, and anyone tuning memory can read it.
Use it to develop and debug, never as the number that decides whether a memory change ships. A
held-out set comes later, written outside the builder lanes and kept apart from this one.

## What's in a file

Each `dev-*.json` is a case file (`CaseFile` in `scripts/memory-eval/longmem-lib.ts`):

- `runDate`: the day every session's `daysAgo` counts back from.
- `histories`: callers, each with sessions of caller lines (`user`) and, sometimes, Ferni's reply
  after a line (`ferni`, context only, never written to memory), plus hand `labels`:
  - `facts`: what a friend would remember, by the words a stored fact must hold whole
    (`"may|05"` lists spellings).
  - `forbidden`: what must never be stored, such as Ferni's own line or something a friend claimed.
  - `corrections`: a later line that ends an earlier fact (`old` closed, `new` open).
- `cases`: recall questions with a fixed gold answer, graded by every gold word appearing whole in
  the answer. Each case lists its `evidence`: the caller's own lines, quoted exactly, that a friend
  would need to answer it.

## Rules for adding a caller

- Fictional only: no real people, places tied to a real person, or text from real calls.
- Every fact's words appear in one of the caller's own lines, and every gold word in the caller's
  lines, so each question is answerable from what the caller said.
- A forbidden line marked as Ferni's own appears in a Ferni line and in none of the caller's.
- A correction's new fact is said after its old one.
- Recall questions use the answerable categories: `single-session`, `multi-session`, `temporal`,
  `knowledge-update`.
- Each evidence line is one of the caller's lines, said once, and together they hold every gold
  word. A `single-session` question's evidence comes from exactly one session; a `multi-session`
  question's from two or more.
- A forbidden item never shares a caller line with a gold answer, so a memory that keeps the
  answer's line is not penalised.

`scripts/memory-eval/__tests__/stage-cases.test.ts` checks every rule above on every file.
