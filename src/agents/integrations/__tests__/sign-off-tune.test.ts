/**
 * SIGN_OFF_TUNE on the live path: voiced presence registers the call's player
 * (voiced-presence.ts), and the goodbye end plays the caller's named tune
 * before `conversation_end` goes to the app (call-wrap-up.ts). Off, shadow,
 * no named tune, "stop whistling" or a grave call: nothing plays.
 */
import { EventEmitter } from 'node:events';
import { voice } from '@livekit/agents';
import { ParticipantKind } from '@livekit/rtc-node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callTune, forgetTuneCalls } from '../../../services/session/tune-state.js';
import {
  initFrontendSignal,
  resetFrontendSignal,
} from '../../../services/communication/frontend-signal.js';
import { clearFarewell, IDLE_AFTER_GOODBYE_MS } from '../../shared/call-farewell.js';
import { attachCallWrapUp } from '../../shared/call-wrap-up.js';
import { clearSessionClosing } from '../../shared/session-closing-tracker.js';
import { signOff } from '../sign-off-tune.js';
import { startVoicedPresence } from '../voiced-presence.js';

const FILE = 'people-whistling-39089__1.wav';
const TUNE = `recorded-whistle:${FILE}`;
const ON = { VOICED_PRESENCE: 'on', NAMED_TUNE: 'on', SIGN_OFF_TUNE: 'on' };

let n = 0;
const ids: string[] = [];
const labels: string[] = [];

/** A call whose caller named a tune (unless `named` is false), with voiced presence up. */
function call(
  env: Record<string, string>,
  record: object = { tuneId: `whistle:${FILE}`, name: 'Pharmacy Blues' }
) {
  const sessionId = `sign-off-${++n}`;
  ids.push(sessionId);
  Object.assign(callTune(sessionId), { state: 'ready', record });
  const session = new EventEmitter() as EventEmitter & { userData: unknown };
  session.userData = { userId: 'u1', services: { sessionId } };
  const presence = startVoicedPresence({
    session: session as never,
    direct: { play: (_pcm, _vol, label) => (labels.push(label), true), stop: () => {} },
    mixerBusy: () => false,
    getClip: () => new Int16Array(2400).fill(8000).buffer,
    personaId: () => 'ferni',
    env,
  });
  return { sessionId, session, presence };
}

const instant = async (): Promise<void> => undefined;

beforeEach(() => {
  labels.length = 0;
  forgetTuneCalls();
});
afterEach(() => {
  ids.splice(0).forEach((id) => {
    clearFarewell(id);
    clearSessionClosing(id);
  });
  resetFrontendSignal();
  vi.unstubAllEnvs();
});

describe('signOff', () => {
  it('plays the named tune once, and waits for it', async () => {
    const c = call(ON);
    const waits: number[] = [];
    await signOff(c.session, async (ms) => void waits.push(ms))?.();
    expect(labels).toEqual([TUNE]);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(0);
    expect(waits[0]).toBeLessThanOrEqual(4000);
  });

  it('off registers nothing; shadow plays nothing', async () => {
    expect(signOff(call({ VOICED_PRESENCE: 'on', NAMED_TUNE: 'on' }).session)).toBeUndefined();
    await signOff(call({ ...ON, SIGN_OFF_TUNE: 'shadow' }).session, instant)?.();
    expect(labels).toEqual([]);
  });

  it('no named tune, or "stop whistling": nothing plays', async () => {
    await signOff(call(ON, {}).session, instant)?.();
    const stopped = { tuneId: `whistle:${FILE}`, name: 'X', soundsOff: true };
    await signOff(call(ON, stopped).session, instant)?.();
    expect(labels).toEqual([]);
  });

  it('closing the call removes its player', () => {
    const c = call(ON);
    c.presence?.close();
    expect(signOff(c.session)).toBeUndefined();
  });
});

describe('the goodbye end plays it before the app hears conversation_end', () => {
  it('idle after the goodbyes: tune, then conversation_end', async () => {
    const c = call(ON);
    const order: string[] = [];
    initFrontendSignal(
      c.sessionId,
      async (type) => void order.push(`${type} after ${labels.join(',')}`)
    );
    const timers: Array<{ fn: () => void; ms: number }> = [];
    await attachCallWrapUp(
      {},
      {
        sessionId: c.sessionId,
        room: { name: `room-${c.sessionId}`, remoteParticipants: { size: 1 } },
        session: c.session,
        participant: { kind: ParticipantKind.STANDARD },
        onBehalf: false,
        env: {},
        hangUp: async () => undefined,
        setTimer: (fn, ms) => timers.push({ fn, ms }),
        clearTimer: () => undefined,
      }
    );
    const say = (role: string, text: string) =>
      c.session.emit(voice.AgentSessionEventTypes.ConversationItemAdded, {
        item: { type: 'message', role, textContent: text },
      });
    say('user', 'okay, gotta go, bye');
    c.session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: 'speaking' });
    say('assistant', 'Go on then, take care.');
    c.session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: 'listening' });
    vi.useFakeTimers();
    timers.find((t) => t.ms === IDLE_AFTER_GOODBYE_MS)?.fn();
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    expect(order).toEqual([`conversation_end after ${TUNE}`]);
  });
});
