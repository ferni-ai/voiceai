# Memory privacy: encrypt it, and prove it (2026-12-29)

Frontier moves 71 to 77 of the second 100-move list (plan
`docs/plans/2026-12-29-bigger-lives.md`, issue #6476). Memory is what makes Ferni
Ferni, so where memory lives has to be the most trusted part of the product, and every
promise we make about it has to be something a test can check.

Rules for this lane:

- One open PR at a time. Every behaviour behind its own flag, off by default.
- Nothing here may make an existing memory unreadable. New formats are read side by
  side with the old one, and any migration of old records is its own reviewed step.
- New cloud spend, new keys and any production key or project setting need Seth's yes
  first. The cloud budget is capped, so each move below says what it costs to run.
- The repo is public. This plan describes the target design. The audit of today's
  gaps, vendor settings and production configuration is kept in a private doc.
- No promise goes on the website before a test or a live check proves it.

## Order of work

| Step | Move | What ships | Flag | Running cost |
| --- | --- | --- | --- | --- |
| 1 | 73 | A call that leaves no memory, with a test that proves it | `EPHEMERAL_CALL` | none |
| 2 | 73 | The app's "don't remember this call" switch | `VITE_EPHEMERAL_CALL` | none |
| 3 | 74 | Each memory line in a reply names the record it came from | `MEMORY_LINE_SOURCES` | none |
| 4 | 76 | Content-free counts for a transparency report | `PRIVACY_COUNTS` | a few cents |
| 5 | 77 | Safe-harbour disclosure policy, privacy and safety in scope, `security.txt` | none | none |
| 6 | 72 | Signed build provenance for the agent and UI images | none | none |
| 7 | 71 | Sealed memory text: per-person data keys, wrapped by one managed key | `MEMORY_SEALED` | about $1 a month, after Seth's yes |
| 8 | 75 | The privacy page says what each vendor keeps and for how long | none | none |
| later | 71, 72 | Device-held keys for a private vault; attested compute | not started | needs Seth's yes |

Step 1 goes first because it costs nothing to run, people can feel it, and it can be
proven end to end with the stores we already list for account deletion.

## Move 73: a call that leaves no memory

**Promise:** one tap starts a call that leaves nothing behind: no transcript, no facts,
no summaries, no follow-ups.

**How:**

1. The app sends `memory: "none"` in the participant metadata when the person asks for
   such a call. The agent reads it where it reads the rest of the call's metadata.
2. With `EPHEMERAL_CALL` on, the call runs under a throwaway subject id
   (`ephemeral:<random>`) for every memory read and write. The person's real account is
   used only to sign in and for content-free usage counts. This is safer than adding a
   check to each memory writer: a writer someone adds next month writes to the
   throwaway subject too, without knowing about this feature.
3. Ferni tells the person, in his own words at the start, that this call won't be
   kept, and that he won't know what they told him before.
4. Tools that would leave something outside the call (reminders, scheduled calls,
   texts or emails to other people, saved notes) answer honestly that they can't run in
   a call that isn't kept.
5. When the call ends, the throwaway subject is erased with the account-deletion path
   (`eraseUserRecord`), which walks every store in `user-stores.ts`. If a call crashes
   before cleanup, the agent's next start erases any `ephemeral:` subject older than a
   day, so no scheduled job is added.
6. Live crisis handling is unchanged: the safety kernel still runs on every turn.
   Whether anything content-free may be kept for a follow-up after a crisis in such a
   call is a decision for Seth before the flag is turned on anywhere.

**Proof (done when):**

- An emulator test seeds a person, runs a call's writers through an ephemeral session,
  ends it, and checks that no store in `user-stores.ts` holds anything for the
  throwaway id and that the person's own records are byte-for-byte unchanged. The test
  is seen to fail by adding a writer that uses the real id.
- On dev, with an eval account: count the account's documents in every store before and
  after an ephemeral call. The counts must match.

## Move 74: where each memory line came from

**Promise:** tap a line in the transcript where Ferni remembered something and see which
record it came from, and when you said it.

**How:** recall already knows which records it put into a turn, and
`src/memory/domain/provenance.ts` already records where a claim came from. With
`MEMORY_LINE_SOURCES` on, the turn saves the ids of the records it was given next to
the transcript line, and the speech-grounding check (`MEMORY_SPEECH_GROUNDED`, PR #6400)
marks which spoken sentences claim a memory. The memory view resolves an id to its
record. A line with no record behind it is shown as "Ferni didn't take this from
memory". Built with the memory lane thread, which owns recall and grounding.

**Done when:** every memory claim in a dev test call resolves to a record, and a claim
with no record is flagged.

## Move 76: a transparency report

**Promise:** every quarter, a public page with the counts: accounts deleted, exports
served, forget requests, crisis escalations, and requests from authorities.

**How:** with `PRIVACY_COUNTS` on, deletion, export and forget paths add one to a
per-day counter document that holds numbers only, never ids. Requests from authorities
are entered by hand. Counts start when the flag turns on; the first report says so
rather than guess earlier numbers.

**Done when:** the first report is published from the counters.

## Move 77: a safety and privacy bug bounty

**First step, free:** `SECURITY.md` gains a safe-harbour statement and names privacy and
safety bugs as in scope (one person's memory reaching another, a prompt that makes Ferni
reveal what he keeps, a way around crisis handling). `security.txt` is served on the
website and the app, and a thanks page credits people who report. Cash rewards are
Seth's call.

## Move 72: show the software that touches memory

**First step, free:** the build workflows sign build provenance for the agent and UI
images (GitHub artifact attestations), and each deploy records the image digest it
shipped, so anyone can check that the code in this public repo is what was built.

**Limit, said plainly:** that proves what was built, not what is running. Proving what
is running needs attested compute (below).

## Move 71: sealed memory

**Step 7:** memory text (facts, summaries, episodes, transcripts) is sealed with
AES-256-GCM under a per-person data key. The data key is stored wrapped by one managed
key. Pure format rules live in `src/memory/domain/`, the key store is a port, and the
managed-key client is the only adapter that talks to the key service.

- `MEMORY_SEALED=write` seals new writes; reads accept sealed and plain records, so no
  existing memory becomes unreadable. `on` is set only after the read path has run on
  dev. Sealing older records is a separate, reviewed migration.
- Deleting an account also destroys its wrapped data key, so any copy left behind (a
  backup, an export, a missed store) can no longer be read.
- Search vectors and the fields queries filter on stay as they are, because search needs
  them. The privacy page will say so.
- Cost: one key, and a data-key unwrap about once per call with a short cache. About $1
  a month at today's call volume. Creating the key is a production key change, so it
  waits for Seth's yes. The code ships first with a local key for tests.

**Later, needs Seth's yes:**

- **Device-held keys** for a private vault the person chooses (for example a journal):
  the key is unlocked by the person's device, so background jobs can't read it and
  Ferni reads it only on a call the app has unlocked. Not for everyday memory: phone
  calls, check-ins and nightly jobs need it with no app open.
- **Attested compute** that releases data keys only to measured code. A confidential VM
  is cheap per hour but must run all the time, and it protects little while the voice
  agent and the model still see each turn in the clear. Revisit when the agent itself
  can run attested.

## Move 75: what vendors keep

**Promise:** the privacy page says, for every company in the call path, what it keeps,
for how long, and whether it trains on it, checked against our account settings.

**How:** `src/_data/privacyData.json` gains a `keeps` entry per processor, and its test
fails when a processor has none. The wording is shown to Seth before it merges, because
it is a public promise.
