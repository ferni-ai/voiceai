import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CALL_END_WAIT_MS,
  callEndWaitMs,
  callEnded,
  callsNotEnded,
  expectsCallEnd,
} from '../goodbye-end.mjs';
import { metric } from '../nightly/scorecard.mjs';

const end = (reason, t = 50_000) => ({
  t,
  from: 'agent',
  topic: null,
  payload: { type: 'conversation_end', reason },
});
const run = (over = {}) => ({ run: { endWaitMs: CALL_END_WAIT_MS, data: [], ...over } });

describe('goodbye-end', () => {
  it('a scenario asks for the end with its own #@expect-end line', () => {
    expect(expectsCallEnd('# a goodbye\n#@expect-end\nOkay, bye.')).toBe(true);
    expect(expectsCallEnd('# a goodbye\nOkay, bye.')).toBe(false);
    expect(expectsCallEnd('Okay, bye. #@expect-end')).toBe(false);
  });

  it('waits only for a marked scenario that exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'goodbye-end-'));
    writeFileSync(join(dir, 'bye.txt'), '#@expect-end\nOkay, bye.\n');
    writeFileSync(join(dir, 'chat.txt'), 'Hi.\n');
    const meta = (scenario) => JSON.stringify({ scenario });
    expect(callEndWaitMs(meta('bye'), dir)).toBe(CALL_END_WAIT_MS);
    expect(callEndWaitMs(meta('chat'), dir)).toBe(0);
    expect(callEndWaitMs(meta('missing'), dir)).toBe(0);
    expect(callEndWaitMs(meta('../bye'), dir)).toBe(0);
    expect(callEndWaitMs('not json', dir)).toBe(0);
    expect(callEndWaitMs(undefined, dir)).toBe(0);
  });

  it('the nightly goodbye scenario is marked', () => {
    expect(callEndWaitMs(JSON.stringify({ scenario: 'sweep-crisis-bye' }))).toBe(CALL_END_WAIT_MS);
  });

  it('a conversation_end or the room closing ends the call; other data does not', () => {
    expect(callEnded({ data: [end('idle_after_goodbye')] })).toEqual({
      ended: true,
      reason: 'idle_after_goodbye',
      at: 50_000,
    });
    expect(callEnded({ data: [], roomClosedAt: 61_000 })).toEqual({
      ended: true,
      reason: 'room_closed',
      at: 61_000,
    });
    const other = { t: 1, payload: { type: 'handoff_complete' } };
    expect(callEnded({ data: [other, { t: 2, payload: 'conversation_end' }] }).ended).toBe(false);
    expect(callEnded(undefined).ended).toBe(false);
  });

  it('counts the waited calls that never ended; calls without the wait measured nothing', () => {
    const night = [
      run({ data: [end('goodbye_complete')] }),
      run(),
      run({ roomClosedAt: 70_000 }),
      { run: { data: [] } }, // recorded before the wait existed
    ];
    expect(callsNotEnded(night)).toEqual({ value: 1, n: 3 });
    expect(callsNotEnded([{ run: { data: [] } }])).toEqual({ value: null, n: 0 });
  });

  it('is the scorecard metric callsNotEnded', () => {
    const night = [run(), run()];
    expect(metric({ metric: 'callsNotEnded' }, night, {})).toEqual({ value: 2, n: 2 });
  });
});
