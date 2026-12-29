# ferni.ai proof clips (move 37, with the hero voice orb)

The homepage's 2am and memory bands now show cards marked "an illustrative
example, not a real conversation". This plan replaces them with three short
clips you can listen to. Each one is a real recording of Ferni on dev, with a
made-up caller.

## Rules
- Use only fresh eval test users and the synthetic Cartesia caller
  (`scripts/voice-eval`). Never use a real person's call, and no consent can
  stand in for that.
- Each clip carries a visible label: "Recorded on our test server with a
  made-up caller. Ferni is software, not a person."
- Every clip has a full transcript, and its captions are taken from the
  run's own caption events. Nobody rewrites what Ferni said.
- No cherry-picking that misleads. Record two takes and pick the clearer
  one. Trim only the silence and the call start. If a take overclaims or
  gets a fact wrong, record it again; don't edit the error out.

## The calls (six, on or after Jan 5, about $1 in all, under the January $500 cap)
| Clip | Shows | Run |
|---|---|---|
| Remembers last week | memory by meaning | `EVAL_SEED=memory-seed ./run.sh dev memory-recall proofclips-1` (2 calls) |
| 3:47 AM | presence at night | `./run.sh dev proof-late-night proofclips-<n>` x2 |
| A specialist joins | handoff to Maya | `./run.sh dev handoff-maya proofclips-<n>` x2 |

`CALLER_VOICE=cartesia:c894559e-d529-4d70-a6fb-3330ecf7ef6b`. Check
`lk room list --project ferni-dev` first. Don't deploy during the runs.

## Cut and caption
1. Mix each take to mono with `mix-tracks.mjs`.
2. Cut 15 to 30 s around the key moment: the recall, the first two replies
   at 3:47, or Maya's first line.
3. Encode to mp3 at 64 kbps mono, about 120 to 240 KB each.
4. Build the cues from the run JSON's caption events, re-timed to the cut.

## Page (one PR, flag `PROOF_CLIPS`, default off)
- `_data/proof-clips.json`: id, title, what it shows, src, duration, label,
  cues, transcript.
- `partials/home/proof-clips.njk`, included in place of the illustrative
  cards when the flag is on. `index.njk` is over 500 lines, so the include
  replaces lines; the file never grows.
- `js/proof-clips.js`: one clip plays at a time, with a caption line like
  the hero's and a transcript in `<details>`. The audio loads only on intent
  (`preload="none"`).
- Tests: plays with captions, one clip at a time, a transcript for every clip,
  axe clean, keyboard reachable. Flag off, the page is unchanged.
  Lighthouse budgets hold.
