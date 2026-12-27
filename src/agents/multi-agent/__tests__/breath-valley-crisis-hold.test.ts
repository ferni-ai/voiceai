/**
 * The breath-valley backchannel (RUST_BREATH_VALLEY_BACKCHANNEL) holds while the call has crisis
 * risk: through the real frame hub, no token reaches the bound clip player or the
 * micro-backchannel fallback, a token armed before the read never fires, and the cooldown since
 * the last token is kept. Without crisis risk the hub plays the arbiter's tokens as before.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const { queued } = vi.hoisted(() => ({ queued: vi.fn((..._args: unknown[]) => true) }));
vi.mock('../duplex-living-dsp.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../duplex-living-dsp.js')>()),
  queueSessionMicroBackchannel: queued,
}));

import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import type { PerceptionFrameReport } from '../../../speech/turn-taking/index.js';
import { sessionScope } from '../../personas/crisis-gate-words.js';
import {
  attachFrontierV5FrameHub,
  bindBreathValleyClipPlayer,
  feedFrontierV5Frame,
} from '../frontier-v5-frame-hub.js';

const RUST_ON = { RUST_BREATH_VALLEY_BACKCHANNEL: 'on' };

const VALLEY_REPORT = {
  voicedMs: 2000,
  energyTrendDbPerS: -4,
  hasTrailingInhale: true,
  isDoubleTalk: false,
  sceneEvent: null,
};

const frame = (silenceMs: number) =>
  ({ ...VALLEY_REPORT, silenceMs }) as unknown as PerceptionFrameReport;

let detach: (() => void) | undefined;

afterEach(() => {
  detach?.();
  detach = undefined;
  resetCrisisCallRisk();
  queued.mockClear();
});

/** A live hub with the clip player bound, as human-assistant-wiring.ts attaches it. */
function boundHub(sessionId: string, env: Record<string, string> = RUST_ON) {
  const session = {};
  const played: string[] = [];
  const cancelClip = vi.fn();
  detach = attachFrontierV5FrameHub({ session, sessionId, personaId: 'ferni', env });
  bindBreathValleyClipPlayer(
    session,
    (token) => {
      played.push(token);
      return true;
    },
    cancelClip
  );
  return { session, played, cancelClip };
}

/** A live hub with no clip player bound: fires go to queueSessionMicroBackchannel. */
function unboundHub(sessionId: string) {
  const session = {};
  detach = attachFrontierV5FrameHub({ session, sessionId, personaId: 'ferni', env: RUST_ON });
  return session;
}

/** Arm in a breath valley at `at`; the next frame commits. */
const arm = (session: object, at: number) =>
  feedFrontierV5Frame(session, frame(170), 0.3, false, at);
const commit = (session: object, at: number) =>
  feedFrontierV5Frame(session, frame(260), 0.3, false, at);

/** One breath valley: armed at 170 ms of silence, committed 110 ms later. */
function valley(session: object, at: number): void {
  arm(session, at);
  commit(session, at + 110);
}

function valleys(session: object, n: number, from = 20_000): void {
  for (let i = 0; i < n; i++) valley(session, from + i * 10_000);
}

describe('breath-valley backchannel holds on crisis risk', () => {
  it('no crisis risk: the bound player plays a token in every valley', () => {
    const { session, played } = boundHub('bv-calm');
    valleys(session, 3);
    expect(played).toHaveLength(3);
  });

  it('crisis risk on the call: no token played, no clip cancel, no micro-backchannel', () => {
    const { session, played, cancelClip } = boundHub('bv-crisis');
    noteCrisisRisk('bv-crisis');
    valleys(session, 3);
    expect(played).toEqual([]);
    expect(cancelClip).not.toHaveBeenCalled();
    expect(queued).not.toHaveBeenCalled();
  });

  it('a token armed before the crisis read never fires, even once the risk clears', () => {
    const { session, played } = boundHub('bv-armed');
    arm(session, 20_000);
    noteCrisisRisk('bv-armed');
    commit(session, 20_110);
    resetCrisisCallRisk();
    commit(session, 60_000);
    expect(played).toEqual([]);
  });

  it('the unbound fallback queues nothing under crisis risk, and queues without it', () => {
    const crisis = unboundHub('bv-fallback-crisis');
    noteCrisisRisk('bv-fallback-crisis');
    valleys(crisis, 3);
    expect(queued).not.toHaveBeenCalled();
    detach?.();

    const calm = unboundHub('bv-fallback-calm');
    valleys(calm, 1);
    expect(queued).toHaveBeenCalledTimes(1);
    expect(queued).toHaveBeenCalledWith('bv-fallback-calm', expect.any(String));
  });

  it("risk noted under the crisis gate's id for the call (services.sessionId) holds the hub", () => {
    const userData = { services: { sessionId: 'session-job-7' } };
    const { session, played } = boundHub('session-job-7');
    noteCrisisRisk(sessionScope(userData));
    valleys(session, 3);
    expect(played).toEqual([]);
  });

  it('the hold keeps the cooldown since the last token: no early token once risk clears', () => {
    const { session, played } = boundHub('bv-gap');
    valley(session, 20_000); // fires at 20 110
    expect(played).toHaveLength(1);
    noteCrisisRisk('bv-gap');
    valley(session, 21_000);
    resetCrisisCallRisk();
    valley(session, 22_000); // inside the 7.5 s cooldown since 20 110
    expect(played).toHaveLength(1);
    valley(session, 28_000); // past the cooldown
    expect(played).toHaveLength(2);
  });

  it('flag off: no arbiter, nothing plays or queues, crisis or not', () => {
    const { session, played } = boundHub('bv-off', { RUST_BREATH_VALLEY_BACKCHANNEL: 'off' });
    valleys(session, 3);
    noteCrisisRisk('bv-off');
    valleys(session, 3, 60_000);
    expect(played).toEqual([]);
    expect(queued).not.toHaveBeenCalled();
  });
});
