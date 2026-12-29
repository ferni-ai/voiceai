# Think ahead: real lookups while the caller talks

Issue #6588. Flag `HEARTBEAT_SPECULATIVE_THINKER` (off). Owner: voice.

## Why

A reply that needs memory, a contact or the calendar waits for that tool after the caller
stops talking. Most asks are clear a second or more before the caller finishes, so the
lookup can start then. The heartbeat thinker in `src/agents/cognition/dual-process/` was
built for this, but on main it starts nothing (no executor), names tools that do not exist,
ends a turn at every STT final, and nothing reads its results.

## Rules for every step

- Read-only tools only, from `read-only-guard.ts`. No email or money tools.
- Lookups run through the call's own loaded tools with the call's own user data, so a
  no-memory call, an unlinked account or a tool not offered on this call behave exactly as
  they do for the reply.
- At most 4 lookups start in one turn, and at most 3 run at once.
- Nothing starts while a crisis check is pending or after one has decided, and a prepared
  result never delays or changes a crisis turn's reply.
- A result prepared before the caller finishes is checked against the finished turn, and
  dropped if the caller changed course. It is never spoken as fact on its own.
- Results are never logged, only counts and tool names.

## Steps (one PR each)

1. **Real lookups, logs only.** A rules planner (`speculative-plan.ts`) picks the tool and
   the arguments the reply model would pass: `getCalendarToday` / `getCalendarWeek`,
   `getContactInfo {name}`, `recallFromMemory {topic}`. The executor
   (`speculative-executor.ts`) runs the call's loaded tool. The turn ends when the caller's
   words are committed to the chat. Nothing reaches the reply.
2. **Reuse on an exact match.** When the reply model calls the same tool with the same
   arguments in the same turn, return the prepared result instead of running it again.
   Log hits, misses and the time saved.
3. **Shape the reply (waits for step 2's numbers).** Decide from the hit rate and time saved
   whether a prepared result may be offered to the reply earlier. Off until then.

## Proof

Step 1: unit tests, each seen to fail with its guard removed (turn cap, crisis skip, turn
boundary, the call's own tools). Step 2: on dev with the flag on, after Jan 1 and clear of
the Jan 3 sweep, the hit rate and time saved per hit on real calls. Prod only after dev,
with Seth's yes naming the flag.
