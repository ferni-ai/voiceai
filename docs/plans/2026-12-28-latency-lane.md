# Latency lane: frontier moves 11-14, 54-56, 92, 93 (2026-12-28)

Seth asked (2026-12-28) for the next 100 frontier moves, then for all of them to be done,
proven and in production. This lane owns the latency and turn-taking moves. This plan says
what is already on main, what each move needs next, and the order the PRs land in.
Production measurements, operational config and safety-path detail are in the
private plan doc ("Latency lane plan (private detail)"), not in this public repo.

## Where the time goes (summary)

A read-only look at the `turn_metrics` table and the agents' `TURN_RECEIPT`,
`SOUND_DECISION` and `TOOL_ACK_CLIP*` lines found four things:

1. **Tool turns are the slow part**, and the tool acknowledgement clip often doesn't play,
   so the caller hears silence. Receipts never recorded the clip (`ackClipMs` was null).
2. **The nightly can't see the slow tail**: scripted callers almost always reuse the early
   draft reply, real callers much less often.
3. **Most dropped drafts had the same words** and only a changed chat context.
4. **Only the system prompt and tools are cached**; turn notes and history are not.

## Moves, state and next step

| Move | What it is                                    | On main today                                                                         | Next PR or step                                                                                               | Proven when                                                                  |
| ---- | --------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 11   | Tool turns that never stall                   | `TOOL_ACK_CLIP`, `TOOL_HOLDING_LINE`, speculative prefetch of a second predicted tool | #6396: receipts record the ack. Then log each skipped ack with its reason, then start read-only lookups early | Tool-turn first audio p50 under 1,500 ms                                     |
| 12   | Full-duplex A/B                               | `gemini-native-audio` and `gemini-live` providers                                     | A separate dev agent for eval callers only; waits on a decision from Seth                                     | Reply gap p50 under 1,000 ms, corrections passed, crisis scenarios unchanged |
| 13   | "No wait, I meant"                            | `REPAIR_MODE` handles the caller correcting Ferni, not themselves                     | #6380 `CALLER_SELF_REPAIR` (flag off, nightly-armable), four `self-repair-*` scenarios and a predicate        | 95% of repairs use the corrected detail; reply gap unchanged                 |
| 14   | Backchannels never into silence or over words | `SOUND_CONDUCTOR`, several backchannel paths                                          | List the bad sounds from the nightly sweep by kind and source, then fix the worst source                      | Into silence 0, over words 0 for 5 nights                                    |
| 54   | Silence as a skill                            | `PAUSE_HOLD`, `unfinished-turn.ts`                                                    | Read the same sweep for replies into a pause the caller asked for                                             | Patience score from the judge at 4                                           |
| 55   | Yield mid-word, then "go on"                  | Overlap arbiter, `BARGE_IN_FASTPATH`                                                  | The interrupt-yield measure reports no data; the nightly owner is fixing it                                   | interrupt-yield at 1                                                         |
| 56   | End of turn tuned per person                  | `LIVEKIT_EOT_V1_1`; open PRs #5620 (adaptive EOU) and #5066 (endpointing learner)     | A/B through #6386, starting with `PREEMPT_STABLE_CONTEXT`                                                     | Draft drop rate under 10%, no rise in cut-offs                               |
| 92   | Context caching and a prompt diet             | Explicit cache of system prompt and tools; open PRs #6077 and #5609                   | Measure which notes and history make up the uncached part, then cache or cut the stable part                  | Prompt tokens per turn down, cached share up                                 |
| 93   | Run near the caller                           | Gemini location set per agent                                                         | Compare first token per location at the same prompt size                                                      | First token within 50 ms across locations at the same prompt size            |

## How a change is proven here

- **Nightly arm** (`scripts/voice-eval/nightly/arm.sh`): a flag in `COHORT_FLAGS` is set for one
  eval caller on dev, so dev's secrets don't change. Used for #6380.
- **Latency arm** (`LATENCY_ARM_PERCENT`, `LATENCY_ARM_FLAGS` from #6386): a sticky share of
  calls gets the treatment; every TURN_RECEIPT says its arm. Turning it on is a secret change,
  so it waits for Seth's go-ahead each time.
- **`turn_metrics`**: the private doc holds the baseline. Re-run it after each change.

## Order

1. #6380, #6386, #6396 (all flag-off or measurement only).
2. Ack skips logged with a reason; then the first latency A/B.
3. Arm `CALLER_SELF_REPAIR` on a nightly.
4. Prompt-token breakdown, then the cache or diet PR.
5. The duplex dev agent, once Seth decides.
