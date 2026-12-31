# Bigger lives: the second 100 frontier moves (2026-12-29)

Seth, 2026-12-29: "Lets do it all and get our platform better than human!" about the
second 100-move list (a private doc, written from 2026 research worldwide). The list's
claim: warmth alone does not change lives. In 2026 randomized studies, only contact with
another person cut loneliness, and heavy companion use went with lower wellbeing for
people with few friends offline. So these moves aim at the person's life getting bigger
(more people, kept habits, measured wellbeing), not at more minutes with Ferni.

Issue #6476. This plan says who builds what. None of it repeats the first 100 moves or the seven
breakthrough moves (issue #6387). Every behaviour ships behind its own flag, off by default.

## Order of work

1. **Finish before starting.** The first list's move 1 (a nightly that measures), its
   outcome study and its healthy-reliance guard come before any new move. A new flag is
   turned on in dev only once the nightly can compare it.
2. **Cheap prompt and policy moves first**, then scheduling, then new stores.
3. **No new eval sweeps, judge runs or data generation** without the cost lane's yes: the
   project's cloud budget is capped.
4. **Open PRs are far over the 25 in AGENTS.md.** Each lane opens at most one PR at a time
   and helps land its own before the next.

## Lanes

| Moves | Lane (project thread) | What |
| --- | --- | --- |
| 1, 3, 7, 10, 63, 64, 65, 100 | Bigger lives (this plan's lane) | Connection nudges, small-network pacing, success that isn't minutes, engagement hygiene, a dependence monitor, care with deep disclosure, one north star (human contacts, kept commitments and wellbeing in place of minutes) |
| 2, 55 | Teammates truly distinct | Move 2 is already built as `FERNI_ASKS_HELP` (off); measure it before anything new |
| 5, 11 to 17, 28 to 30, 48 | Coaching substance (new lane) | Rehearsal, earned disclosure, substance over warmth, calibrated challenge, regulation strategies, holding ambiguity, good news (`good-news-bigger.ts` exists), deep questions when invited, behavioural activation, self-compassion, two exercises, coaching from health data shared with consent |
| 21 to 27, 41, 43, 80, 81 | Proactive calls and follow-through | Missed-day rescue, 30-minute nudge, honest norms, nudge-type learning, fresh starts, bundling, mindset vs behaviour, life brief, event-triggered help, care-call cadence, family view |
| 31 to 40 | Deeper understanding of each person | Compact person card, implicit-preference scoring, a trained person reader, learned memory research, reasons, pacing, receptivity, own-voice baseline, language-change research, the letter |
| 42, 44, 46, 47, 49, 50 | Errands end to end | Compare-and-recommend calls, approved bookings, life admin, read-only money, a data agent, injection-proof agency |
| 6, 45 | Texting, email and vision | Drafts the person sends; research delivered by text |
| 51, 52, 57 to 59 | Reply latency | Learned turn-taking, timing from consented calls, repair on low confidence, phone-line audio, gap distributions |
| 53, 54, 56, 60 | Voice and avatar presence | Newer TTS expression tags under the speech-markup rules, name pronunciation, others-present privacy, a quiet late-night voice |
| 18 to 20, 94 to 96 | First-list phase 1 (measurement) | A responsiveness tap, two public companion benchmarks, a delusion-spiral gate, a disclosure-gated simulator, multi-family judges |
| 66 to 68 | AI disclosure, minors and consent | Written crisis protocol review, emotion inference off for work and school, a market map |
| 71 to 77 | Memory privacy (new lane) | Design docs first: device-held keys, attested servers, an ephemeral call, per-reply provenance, vendor retention terms, transparency report, bounty |
| 70 | Digital twins | Grief guardrails before any twin of someone who died |

## Not code: needs Seth

- **61, 62, 78** (minors rules in New York and California from mid-2027) conflict with
  Seth's 2026-12-28 call to leave age checks for now. Not built unless he reopens it.
- **4** (pairing two users) and **9** (local events) are product calls with safety and
  data questions.
- **8, 79, 82 to 93, 97 to 99**: populations, partners, trials, payers and an advisory
  board. These need people, contracts and research ethics review, not PRs.
- **69** (a voluntary audit) costs money.

## How each move proves itself

Each lane's PR names the move number, its flag, the number it should move and how that
number is read. A move graduates on that number, never on the judge alone. Moves aimed at
the person's life (1, 3, 7, 10, 21, 22, 64) are read from records (contacts made,
sessions on planned days, returns after a miss), not from call minutes.
