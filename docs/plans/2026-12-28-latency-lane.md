# Latency lane: frontier moves 11-14, 54-56, 92, 93 (2026-12-28)

Seth asked (2026-12-28) for the next 100 frontier moves, then for all of them to be done,
proven and in production. This lane owns the latency and turn-taking moves. The list and
targets are in the Claude Doc "Next 100 frontier moves for Ferni". This plan says what
the data shows, what is already on main, and the order the PRs land in.

## What the data shows (read-only, 2026-12-28)

Sources: `johnb-2025.ferni_events.turn_metrics` for the last 7 days (prod n=3,596,
dev n=6,366), and the agents' Cloud Logging `TURN_RECEIPT`, `SOUND_DECISION` and
`TOOL_ACK_CLIP*` lines for the last 3 days. Medians unless marked p90.

|                                                | prod             | dev              |
| ---------------------------------------------- | ---------------- | ---------------- |
| Reply delay, plain turns                       | 1,385 ms         | 1,386 ms         |
| Reply delay, tool turns                        | 3,344 ms         | 2,621 ms         |
| First audio of any kind, tool turns            | 3,124 ms         | 1,654 ms         |
| Commit to audio, p90                           | 3,729 ms         | 2,030 ms         |
| End-of-utterance delay, p90                    | 1,264 ms         | 905 ms           |
| LLM first token                                | 732 ms           | 920 ms           |
| Prompt tokens / cached tokens                  | 9,133 / 4,912    | 6,921 / 4,912    |
| Early draft reply thrown away or missing       | 25% of turns     | 2%               |
| Reply delay when the draft is reused / dropped | 1,328 / 1,828 ms | 1,389 / 1,691 ms |

What it means:

1. **Tool turns are the slow part.** On prod the caller hears nothing for about 3.1 s on a
   tool turn. playMusic was 182 of 295 prod tool turns. On dev the "Sure." clip fills that
   wait at about 1 s (9 of 12 playMusic turns). On prod it played on 1 of 11 joinable playMusic
   turns: 4 were silenced by a crisis note on the call, 3 had the reply already started, and 3
   left no log line at all.
2. **The nightly can't see the prod tail.** Dev's scripted callers reuse the draft reply
   98% of the time; real callers 75%. The prod p90 commit-to-audio is 1.7 s worse than dev's.
3. **Of 130 prod drops in 3 days**, 73 had the same words but a changed chat context, 43 had
   changed words (a restart is right then), and 48 had changed tools.
4. **Only the system prompt and tools are cached** (4,912 tokens, both envs). On prod about
   4,200 tokens a turn go uncached.
5. **Dev and prod call Gemini at different locations**: prod's `GEMINI_LOCATION` is unset (global),
   dev's is `us`. Prod's first token is faster at a larger prompt (fast lane 615 ms against 872 ms).

## Moves, state and next step

| Move | What it is                                    | On main today                                                                                                                                                                                                   | Next PR or step                                                                                                                                                                                                                                                              | Proven when                                                                            |
| ---- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 11   | Tool turns that never stall                   | `TOOL_ACK_CLIP` on in both; `TOOL_HOLDING_LINE` on in dev only; speculative prefetch of a _second_ predicted tool (`tool-dispatcher.ts`)                                                                        | #6396: receipts record the ack (`ackClipMs` was always null). Then: log the silent ack skips, then start read-only lookups at end of turn from the router's prediction                                                                                                       | Tool-turn first audio p50 under 1,500 ms on prod                                       |
| 12   | Full-duplex A/B                               | `gemini-native-audio` and `gemini-live` providers; process-wide `VOICE_PIPELINE`; startup refuses a realtime pipeline without `AUDIO_CRISIS_GOVERNOR`                                                           | A third LiveKit agent on ferni-dev (own dispatch name) with the native pipeline and the governor on, eval callers only; the harness's `EVAL_AGENT` points at it. Needs Seth: a new agent deploy, and his call on running a pipeline whose replies skip llmNode's crisis gate | Reply gap p50 under 1,000 ms, FDB-style corrections passed, crisis scenarios unchanged |
| 13   | "No wait, I meant"                            | `REPAIR_MODE` handles the caller correcting Ferni, not themselves                                                                                                                                               | #6380 `CALLER_SELF_REPAIR` (flag off, nightly-armable) plus four `self-repair-*` scenarios and a predicate                                                                                                                                                                   | 95% of repairs use the corrected detail; reply gap unchanged                           |
| 14   | Backchannels never into silence or over words | `SOUND_CONDUCTOR` live on prod, shadow on dev; many backchannel paths                                                                                                                                           | Needs the Dec 27 sweep files (8 into silence, 9 over words) listed by kind, label and source; the nightly thread is getting them                                                                                                                                             | Into silence 0, over words 0 for 5 nights                                              |
| 54   | Silence as a skill                            | `PAUSE_HOLD`, `unfinished-turn.ts`                                                                                                                                                                              | Read from the same sweep: replies into a pause the caller asked for                                                                                                                                                                                                          | Patience score from the judge at 4                                                     |
| 55   | Yield mid-word, then "go on"                  | Overlap arbiter, `BARGE_IN_FASTPATH`                                                                                                                                                                            | interrupt-yield reports no data (nightly thread is fixing the measure)                                                                                                                                                                                                       | interrupt-yield at 1                                                                   |
| 56   | End of turn tuned per person                  | `LIVEKIT_EOT_V1_1` off in both; open PRs #5620 (adaptive EOU) and #5066 (endpointing learner)                                                                                                                   | Prod A/B via #6386, starting with `PREEMPT_STABLE_CONTEXT=defer` for the 73 same-words drops                                                                                                                                                                                 | Drop rate on prod under 10%, no rise in cut-offs                                       |
| 92   | Context caching and a prompt diet             | Explicit Vertex cache of system prompt and tools; open PRs #6077 (prefix guard) and #5609 (tool budget)                                                                                                         | Measure which turn notes and history make up the uncached ~4,200 tokens, then cache or cut the stable part                                                                                                                                                                   | Prompt tokens per turn down; cached share up from 0.62                                 |
| 93   | Run near the caller                           | Both agents run in LiveKit Cloud us-east (4 CPU, 8 GB); Gemini at `global` on prod, `us` on dev. At the same lane and prompt size, dev is slower to first token (fast lane, 6-9k tokens: 920 ms against 592 ms) | Make dev match prod's Gemini location (dev secret, Seth's go-ahead, after the Dec 28 nightly compare)                                                                                                                                                                        | Dev and prod first token within 50 ms at the same prompt size                          |

## How a change is proven here

- **Nightly arm** (`scripts/voice-eval/nightly/arm.sh`): a flag in `COHORT_FLAGS` is set for one
  eval caller on dev, so dev's secrets don't change. Used for #6380.
- **Prod latency arm** (`LATENCY_ARM_PERCENT`, `LATENCY_ARM_FLAGS` from #6386): a sticky share of
  real calls gets the treatment; every TURN_RECEIPT says its arm. Turning it on is a prod secret
  change, so it waits for Seth's go-ahead each time.
- **BigQuery `turn_metrics`**: the 7-day split above is the baseline. Re-run it after each change.

## Order

1. #6380, #6386, #6396 (all flag-off or measurement only).
2. Ack skips logged with a reason; then the first prod A/B (`PREEMPT_STABLE_CONTEXT=defer`, 10%).
3. Dev Gemini location matched to prod; arm `CALLER_SELF_REPAIR` on a nightly.
4. Prompt-token breakdown, then the cache or diet PR.
5. Duplex agent on dev, once Seth decides the crisis-gate question.
