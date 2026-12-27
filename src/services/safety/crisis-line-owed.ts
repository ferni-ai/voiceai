/**
 * CRISIS_LINE_OWED_AFTER_CUT (off by default): a crisis line the caller talked over is said on
 * the next reply.
 *
 * When the caller cuts in, the voice SDK commits only the part of the reply that played, from
 * whichever source stopped it (the fast path, a soft pause, a held pause, or its own adaptive and
 * VAD yields). The caller is never talked over to finish a line; instead, with the flag on:
 * - the reply gate notes the line each crisis reply it returns must name (payingOwedLine);
 * - the reply recorder reads what was heard: a cut reply that left its line out owes it
 *   (noteHeardReply), and a heard reply that names the line clears it, never a timer;
 * - every reply the gate returns after that says what is still owed after it, in the words the
 *   guided-line floor uses (guideLineParts), and only what the reply did not say itself;
 * - call end forgets the call (forgetOwedLine).
 *
 * Only adds, and fails closed: a presence test that throws counts as the line missing. Logs carry
 * the event and the line's kind, never what was said.
 *
 * @module CrisisLineOwed
 */

import type { ReadableStream } from 'node:stream/web';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { guideLineParts, type GuideLine } from './crisis-guided-line-floor.js';
import { withMissingEnding } from './crisis-grounded-screen.js';

const log = createLogger({ module: 'CrisisLineOwed' });

const MAX_CALLS = 1000;
/** The line the reply now going out must name, per call; the first reply committed takes it. */
const expected = new Map<string, GuideLine>();
/** The line a cut reply left unheard, per call, until a heard reply names it. */
const owed = new Map<string, GuideLine>();

const on = (env: Env): boolean => flagOn('CRISIS_LINE_OWED_AFTER_CUT', env);

function keep(map: Map<string, GuideLine>, call: string, line: GuideLine): void {
  map.delete(call);
  map.set(call, line);
  const oldest = map.keys().next();
  if (map.size > MAX_CALLS && !oldest.done) map.delete(oldest.value);
}

/** Every part of the line is in what was said; a test that throws counts as missing. */
function named(line: GuideLine, said: string): boolean {
  return guideLineParts(line).every((part) => {
    try {
      return part.present(said);
    } catch {
      return false;
    }
  });
}

const fields = (event: string, line: GuideLine): GuideLine & { event: string; owed: number } => ({
  event,
  ...line,
  owed: owed.size,
});

type LineDecision = { action: string; line?: GuideLine } | null | undefined;

/** A gate decision's line: replace and guide carry one where a crisis read built it. */
function expectLine(call: string, decision: LineDecision): void {
  if (decision?.action !== 'pass' && decision?.line) keep(expected, call, decision.line);
  else expected.delete(call);
}

/**
 * The reply gate's turn (crisis-gate.ts): expects its decision's line now and its escalation's once
 * that settles (the hold releases nothing before then), and returns the step that says a line still
 * owed after a reply. Flag off or no call: the reply untouched.
 */
export function payingOwedLine(
  call: string | undefined,
  gate: { decision: LineDecision; escalation?: Promise<LineDecision> | null } | null,
  env: Env = process.env
): <T>(reply: ReadableStream<T> | null) => ReadableStream<T | string> | null {
  if (!call || !on(env)) return (reply) => reply;
  expectLine(call, gate?.decision);
  gate?.escalation
    ?.then((decision) => {
      if (decision) expectLine(call, decision);
    })
    .catch(() => undefined);
  return (reply) => {
    const line = owed.get(call);
    // No reply, nothing said: the line stays owed for the next one.
    if (!line || !reply) return reply;
    log.info(fields('paid', line), 'CRISIS_LINE_OWED');
    return withMissingEnding(reply, guideLineParts(line));
  };
}

/**
 * One reply as the caller heard it (agent-reply-recorder.ts), cut or whole. It takes the line its
 * turn expected: cut before naming it, the line is owed. Any heard reply naming an owed line
 * clears it.
 */
export function noteHeardReply(
  call: string,
  heard: string,
  interrupted: boolean | undefined,
  env: Env = process.env
): void {
  if (!on(env)) return;
  const want = expected.get(call);
  expected.delete(call);
  const debt = owed.get(call);
  if (debt && named(debt, heard)) {
    owed.delete(call);
    log.info(fields('cleared', debt), 'CRISIS_LINE_OWED');
  }
  if (!want || !interrupted || named(want, heard)) return;
  keep(owed, call, want);
  log.info(fields('set', want), 'CRISIS_LINE_OWED');
}

/** Call end: nothing expected or owed is kept for a call that is over. */
export function forgetOwedLine(call: string): void {
  expected.delete(call);
  owed.delete(call);
}
