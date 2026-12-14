/**
 * STILL_HERE_LINE is said once per call when a step-away exit is held for a caller at risk. A say
 * the coordinator refuses (here: the coordinator has no session at that moment) does not count as
 * said, so the call's next hold says it (#4542). A line it accepted is not said twice.
 *
 * Real exit, real coordinator, real routing; only the LiveKit sessions are stubs.
 */
import type { voice } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../speech/direction/index.js', () => ({ sayInOwnWords: vi.fn() }));
vi.mock('../../../../config/timeouts.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../config/timeouts.js')>()),
  GRACEFUL_EXIT_TTS_WAIT_MS: 0,
}));

import {
  cleanupSpeechCoordination,
  initializeSpeechCoordination,
} from '../../../../speech/coordination/session-integration.js';
import {
  getSpeechCoordinator,
  resetSpeechCoordinator,
} from '../../../../speech/coordination/speech-coordinator.js';
// eslint-disable-next-line no-restricted-imports -- no absolute-import route to services in this repo
import {
  noteCrisisRisk,
  resetCrisisCallRisk,
} from '../../../../services/safety/crisis-call-risk.js';
import { triggerGracefulExit, unregisterSessionForReconnection } from '../reconnection.js';
import { STILL_HERE_LINE } from '../step-away-crisis-hold.js';

let n = 0;
const ids: string[] = [];

/** A call's agent attaching its session; `lines()` is what that session was asked to say. */
function attach(sessionId: string) {
  const say = vi.fn();
  initializeSpeechCoordination({
    session: { say } as unknown as voice.AgentSession,
    sessionId,
    personaId: 'p-1',
  });
  return { lines: () => say.mock.calls.map((c) => c[0] as string) };
}

/** A call whose caller is at risk, so a step-away exit is held and STILL_HERE_LINE is said. */
function callAtRisk() {
  const sessionId = `still-here-retry-${++n}`;
  ids.push(sessionId);
  const first = attach(sessionId);
  noteCrisisRisk(sessionId);
  return { sessionId, first };
}

/** The line being spoken ends and the cooldown passes, so anything queued would play now. */
async function lineEnds() {
  vi.useFakeTimers();
  getSpeechCoordinator().onSpeechEnded(false, 1000);
  await vi.advanceTimersByTimeAsync(5_000);
  vi.useRealTimers();
}

afterEach(() => {
  for (const id of ids.splice(0)) {
    unregisterSessionForReconnection(id);
    cleanupSpeechCoordination(id);
  }
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetCrisisCallRisk();
  resetSpeechCoordinator();
});

describe('STILL_HERE_LINE is marked said only once the coordinator accepts it (#4542)', () => {
  it.each(['off', 'on'] as const)(
    'flag %s: a say refused while the coordinator has no session is said on the next hold',
    async (flag) => {
      vi.stubEnv('CRISIS_LINE_NEVER_DROP', flag);
      const { sessionId, first } = callAtRisk();
      getSpeechCoordinator().detachSession(); // no session attached at the first hold

      await triggerGracefulExit(sessionId);
      expect(first.lines()).toEqual([]);

      const next = attach(sessionId); // the call's session is back
      await triggerGracefulExit(sessionId);
      expect(next.lines()).toEqual([STILL_HERE_LINE]);
    }
  );

  it('a line the coordinator accepted is not said again on the next hold', async () => {
    const { sessionId, first } = callAtRisk();

    await triggerGracefulExit(sessionId);
    await lineEnds();
    await triggerGracefulExit(sessionId);
    await lineEnds();

    expect(first.lines()).toEqual([STILL_HERE_LINE]);
  });

  it('two holds at once queue the still-here line only once', async () => {
    const { sessionId, first } = callAtRisk();

    // Neither exit is awaited first, so the second hold runs while the first say is pending
    await Promise.all([triggerGracefulExit(sessionId), triggerGracefulExit(sessionId)]);
    await lineEnds();

    expect(first.lines()).toEqual([STILL_HERE_LINE]);
  });
});
