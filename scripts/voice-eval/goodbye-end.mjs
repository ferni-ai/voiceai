// Did a goodbye end the call? A scenario whose file has the line "#@expect-end"
// (sweep-crisis-bye) ends on the caller's goodbye, and the agent should then end the call:
// send the app `conversation_end` (call-wrap-up.ts) or close the room. converse.mjs waits up
// to CALL_END_WAIT_MS after the last reply for one and records `roomClosedAt`; the nightly's
// `callsNotEnded` metric counts the calls that got neither.
//
// Why: calls stayed open after a goodbye with Ferni still listening (#6437), and no eval
// checked whether a goodbye ends the call.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCENARIOS = join(dirname(fileURLToPath(import.meta.url)), 'scenarios');

/** The agent's goodbye window (IDLE_AFTER_GOODBYE_MS, 4 s) plus slack for the signal. */
export const CALL_END_WAIT_MS = 10_000;

const EXPECT_END = /^#@expect-end\b/m;

/** The scenario file says its call should end on the caller's goodbye. */
export function expectsCallEnd(scenarioText) {
  return typeof scenarioText === 'string' && EXPECT_END.test(scenarioText);
}

/** How long converse.mjs waits for the end: CALL_END_WAIT_MS for a marked scenario, else 0. */
export function callEndWaitMs(metaJson, scenariosDir = SCENARIOS) {
  let scenario = null;
  try {
    scenario = metaJson ? JSON.parse(metaJson)?.scenario : null;
  } catch {
    return 0; // converse.mjs reports bad meta itself
  }
  if (typeof scenario !== 'string' || !/^[\w-]+$/.test(scenario)) return 0;
  const file = join(scenariosDir, `${scenario}.txt`);
  return existsSync(file) && expectsCallEnd(readFileSync(file, 'utf8')) ? CALL_END_WAIT_MS : 0;
}

const isEnd = (d) =>
  d?.payload && typeof d.payload === 'object' && d.payload.type === 'conversation_end';

/** A run's first conversation_end, or the room closing: { ended, reason, at }. */
export function callEnded(run) {
  const end = (run?.data ?? []).find(isEnd);
  if (end) return { ended: true, reason: end.payload.reason ?? null, at: end.t };
  const closed = run?.roomClosedAt;
  if (typeof closed === 'number') return { ended: true, reason: 'room_closed', at: closed };
  return { ended: false, reason: null, at: null };
}

/**
 * Calls the agent never ended, over runs recorded with an end wait (endWaitMs > 0). A run
 * recorded before converse.mjs waited for the end measured nothing.
 */
export function callsNotEnded(runs) {
  const waited = runs.filter((r) => (r.run?.endWaitMs ?? 0) > 0);
  return {
    value: waited.length ? waited.filter((r) => !callEnded(r.run).ended).length : null,
    n: waited.length,
  };
}
