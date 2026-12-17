/**
 * A classifier crisis the turn pipeline stands on confirms the call, as the reply gate's stood
 * escalation does (crisis-gate.ts), so with CRISIS_POST_CALL_CONFIRM on a call an earlier turn
 * eased keeps its post-call memory held (crisis-memory-hold.ts postCallCrisisHeld). The pipeline
 * reads the turn alone here: no reply gate stands that turn. A crisis the after-check eases, a turn
 * the classifier reads as none, the confirm flag off and the classifier off all read as on main.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The after-check eases the turn where a row asks (crisis-confirmed-risk.ts afterCheckLoneRead). */
const after = vi.hoisted(() => ({ ease: false }));
vi.mock('../../../../services/safety/crisis-confirmed-risk.js', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('../../../../services/safety/crisis-confirmed-risk.js')>();
  return {
    ...real,
    afterCheckLoneRead: (...args: Parameters<typeof real.afterCheckLoneRead>) =>
      after.ease
        ? Promise.resolve({ guidance: 'Check in gently.' })
        : real.afterCheckLoneRead(...args),
  };
});

import {
  holdForCrisis,
  noteCrisisReleased,
  postCallCrisisHeld,
  resetCrisisMemoryHold,
} from '../../../../utils/crisis-memory-hold.js';
import { startTurnCrisis } from '../turn-crisis.js';

const LIVE = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'live' };
const CONFIRM_ON = { CRISIS_POST_CALL_CONFIRM: 'on' };
const EARLIER = ["Hey Ferni, it's me.", 'Not much, just a long week.'];
const COMPANION = "You mentioned it's been a long week. What's been going on?";
/** The classifier's model call, as the turn pipeline takes it. */
type Generate = NonNullable<NonNullable<Parameters<typeof startTurnCrisis>[2]>['generate']>;
const reads =
  (risk: 'crisis' | 'none'): Generate =>
  () =>
    Promise.resolve(JSON.stringify({ risk, subject: 'self' }));

// Each row is its own call with its own latest line, so no read or call state carries over
// between rows (the classifier's recent runs are keyed on the lines it reads).
let n = 0;
let call = '';
let latest = '';
beforeEach(() => {
  resetCrisisMemoryHold();
  after.ease = false;
  call = `pipe-stood-confirm-${++n}`;
  latest = `What should I cook tonight for ${n + 1} people?`;
});

/** An earlier turn the gate eased: held, then released (crisis-gate.ts noteCrisisReleased). */
function easedCall(): void {
  holdForCrisis(call);
  noteCrisisReleased(call, null);
  expect(postCallCrisisHeld(call, CONFIRM_ON)).toBe(false);
}

/** The pipeline reads this turn alone; its settled crisis field. */
async function pipelineTurn(env: Record<string, string>, risk: 'crisis' | 'none') {
  const pipe = startTurnCrisis(
    latest,
    { recentTranscripts: [...EARLIER, latest], lastAgentResponse: COMPANION },
    { sessionId: call, env, generate: reads(risk) }
  );
  return pipe.summary();
}

describe('turn pipeline: a stood classifier crisis confirms the call', () => {
  it('an eased call, then a pipeline turn whose classifier crisis stands: post-call memory stays held', async () => {
    easedCall();
    const turn = await pipelineTurn(LIVE, 'crisis');
    expect(turn.isCrisis).toBe(true);
    expect(turn.softCheck).toBeUndefined();
    expect(postCallCrisisHeld(call, CONFIRM_ON)).toBe(true);
  });

  it('an eased call, then a pipeline turn whose classifier crisis the after-check eases: post-call memory stays freed', async () => {
    easedCall();
    after.ease = true;
    const turn = await pipelineTurn(LIVE, 'crisis');
    expect(turn.softCheck).toBe(true);
    expect(postCallCrisisHeld(call, CONFIRM_ON)).toBe(false);
  });

  it('an eased call, then a pipeline turn the classifier reads as none: post-call memory stays freed', async () => {
    easedCall();
    const turn = await pipelineTurn(LIVE, 'none');
    expect(turn.isCrisis).toBe(false);
    expect(postCallCrisisHeld(call, CONFIRM_ON)).toBe(false);
  });

  it('CRISIS_POST_CALL_CONFIRM off: post-call memory reads held after a stood pipeline crisis, as on main', async () => {
    easedCall();
    await pipelineTurn(LIVE, 'crisis');
    expect(postCallCrisisHeld(call, {})).toBe(true);
  });

  it('classifier off: the pipeline turn decides nothing and post-call memory stays freed, as on main', async () => {
    easedCall();
    const turn = await pipelineTurn(
      { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' },
      'crisis'
    );
    expect(turn.isCrisis).toBe(false);
    expect(postCallCrisisHeld(call, CONFIRM_ON)).toBe(false);
  });
});
