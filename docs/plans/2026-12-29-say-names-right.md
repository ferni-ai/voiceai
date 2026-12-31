# Say the caller's people's names right (frontier move 54)

Issue: #6521. Lane: voice and avatar presence.
Flag: `SAY_NAMES_RIGHT`, off by default, one flag for the whole chain.

## Why

A friend who has heard you say "Siobhan" twice says it the way you do. Ferni
today says every name the way Sonic guesses it, for every caller, and forgets any
correction when the call ends:

- `speech/pronunciation-memory/team-names.ts` is one Cartesia dictionary for
  every caller. It holds only the team's names and tested places, on purpose:
  the 107 untested sounds-like entries that shipped in October made Ferni say
  callers' names "way off" (owner, 2026-10-22), because a dictionary entry
  applies to everyone with that name, however they say it. Its note says it
  plainly: "No users' names: those belong to the user."
- `speech/pronunciation-memory/` (service, session) learns a name inside one
  call and loses it at the end. Nothing in a live call feeds it (only session cleanup resets it).

So the gap is a pronunciation that belongs to one caller, taught by that
caller, kept across calls, and applied only on that caller's calls.

## What Cartesia gives us (checked 2026-12-29)

- Inline IPA in the transcript: `<<k|ɑ|ɹ|ˈ|t|i|ʒ|ə>>`, one `<<>>` per word,
  symbols split by `|`, from a fixed 41-symbol General American set (no `ʌ`, no
  length marks, one primary stress per word). Sonic 3, 3.5 and 3.6 support it
  (docs: capability-guides/phonemes). Any symbol outside the set makes the
  pronunciation invalid.
- Lowercase sounds-like respellings also work ("Fur-nee"). Capitalised
  syllables get spelled out as letters (team-names.ts, measured 2026-10-20).
- A pronunciation dictionary (`pronunciation_dict_id`) is one per request, so
  it can't carry per-caller entries without a dictionary per caller.

So per-caller names go inline, in the text sent to TTS for that caller only.

## Design

1. **What we keep.** Per caller: `{ name, soundsLike, ipa?, taughtAt }`. The
   name is the spelling as written; `soundsLike` is a lowercase respelling;
   `ipa` only when it passes the 41-symbol check. These are the caller's own
   words about their own people, so they are memory: a new subcollection under
   the caller's record, erased with the rest of their data (user-stores.ts),
   classified in `scripts/devdb/copy-user.ts` (copy: it holds no contact
   details), and kept out of an ephemeral call.
2. **How it's taught.** Only by the caller, never inferred. A correction ("it's
   SHEV-awn, not see-OH-ban", "you're saying her name wrong") leads Ferni to
   say it back the new way and ask once if that's right. The tool saves only
   after a yes. A guest on the call (room-guests.ts) can't teach the owner's
   list.
3. **How it's said.** At call start, load the caller's list (a small read, no
   model call). In the TTS gateway, before chunking, replace whole-word matches
   (and possessives, which Cartesia matches to the base word) with the IPA if
   valid, else the respelling. Captions and the saved transcript keep the
   written name: only the text Sonic reads changes.
4. **What never changes.** The team's dictionary stays as it is. The caller's
   own name keeps working through the same path once they teach it. No
   pronunciation is guessed or shared across callers.

## PRs (one at a time, each flag-off, about 400 lines or fewer)

1. Memory: domain rules (valid IPA against the 41-symbol set, respelling
   shape, whole-word key), port, Firestore adapter, erasure and copy-user
   classification. Emulator test.
2. Capture: the `remember_how_to_say` tool and the read-back-then-save turn
   note. Tests for the yes gate and the guest gate.
3. Say it: the gateway transform with a per-session list, captions unchanged.
   Tests for whole words, possessives, the IPA fallback to respelling, and a
   name inside another word staying untouched.
4. Proof before flag-on: an ASR round trip on both Ferni voices for a set of
   fictional names, taught against untaught (the team-names method: an entry
   stays only if it beats no entry by 2 or more of 6-8 takes). Runs on the Mac
   Studio. It costs Cartesia TTS plus one ASR pass per take and no Vertex
   judging, so it's cleared with the cost thread first.

## Not in scope

Guessing a name's pronunciation from its origin, sharing names across a
household, and other languages' phonesets.
