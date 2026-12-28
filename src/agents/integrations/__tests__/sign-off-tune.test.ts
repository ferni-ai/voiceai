/**
 * SIGN_OFF_TUNE on the live path: voiced presence registers the call's player
 * (voiced-presence.ts), and the goodbye end plays the caller's named tune
 * before `conversation_end` goes to the app (call-wrap-up.ts). Off, shadow,
 * no named tune, "stop whistling" or a grave call: nothing plays.
 */
import { EventEmitter } from 'node:events';
import { llm, voice } from '@livekit/agents';
import { ParticipantKind } from '@livekit/rtc-node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callTune, forgetTuneCalls } from '../../../services/session/tune-state.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import {
  initFrontendSignal,
  resetFrontendSignal,
} from '../../../services/communication/frontend-signal.js';
import { clearFarewell, IDLE_AFTER_GOODBYE_MS } from '../../shared/call-farewell.js';
import { attachCallWrapUp } from '../../shared/call-wrap-up.js';
import { clearSessionClosing } from '../../shared/session-closing-tracker.js';
import { signOff } from '../sign-off-tune.js';
import { VOICED_TAKES } from '../../shared/reaction-clips.js';
import { startVoicedPresence } from '../voiced-presence.js';

const FILE = 'people-whistling-39089__1.wav';
const TUNE = `recorded-whistle:${FILE}`;
const ON = { VOICED_PRESENCE: 'on', NAMED_TUNE: 'on', SIGN_OFF_TUNE: 'on' };

let n = 0;
const ids: string[] = [];
const labels: string[] = [];

/** A call whose caller named a tune (unless `named` is false), with voiced presence up. */
interface CallOpts {
  /** The caller's turns so far, oldest first. */
  said?: readonly string[];
  busy?: boolean;
  /** The direct track refuses the clip. */
  refuse?: boolean;
  /** The take a `take:` tune plays (24 kHz s16le). */
  take?: ArrayBuffer;
}

function call(
  env: Record<string, string>,
  record: object = { tuneId: `whistle:${FILE}`, name: 'Pharmacy Blues' },
  opts: CallOpts = {}
) {
  const sessionId = `sign-off-${++n}`;
  ids.push(sessionId);
  Object.assign(callTune(sessionId), { state: 'ready', record });
  const history = llm.ChatContext.empty();
  for (const line of opts.said ?? []) history.addMessage({ role: 'user', content: line });
  const session = new EventEmitter() as EventEmitter & { userData: unknown; history: unknown };
  session.userData = { userId: 'u1', services: { sessionId } };
  session.history = history;
  const presence = startVoicedPresence({
    session: session as never,
    direct: {
      play: (_pcm, _vol, label) => !opts.refuse && (labels.push(label), true),
      stop: () => {},
    },
    mixerBusy: () => opts.busy ?? false,
    getClip: () => opts.take ?? new Int16Array(2400).fill(8000).buffer,
    personaId: () => 'ferni',
    env,
  });
  return { sessionId, session, presence };
}

/** A `take:` tune: a voiced hum whose length the test sets. */
const HUM = { tuneId: 'take:thinking-hum:0', name: 'Hum Song' };
/** `ms` of 24 kHz mono s16 audio. */
const audio = (ms: number): ArrayBuffer => new Int16Array(24 * ms).fill(8000).buffer;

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
  resetCrisisCallRisk();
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

  it('waits exactly as long as the tune, and never more than 4 s', async () => {
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    await signOff(call(ON, HUM, { take: audio(1500) }).session, wait)?.();
    await signOff(call(ON, HUM, { take: audio(9000) }).session, wait)?.();
    expect(labels).toEqual([VOICED_TAKES['thinking-hum'][0], VOICED_TAKES['thinking-hum'][0]]);
    expect(waits).toEqual([1500, 4000]);
  });

  it('another clip playing, or the track refusing it: no tune, and no wait', async () => {
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    await signOff(call(ON, undefined, { busy: true }).session, wait)?.();
    await signOff(call(ON, undefined, { refuse: true }).session, wait)?.();
    expect(labels).toEqual([]);
    expect(waits).toEqual([]);
  });

  it('hard news just now, or five turns back: no tune', async () => {
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    const later = ['ok', 'thanks for listening', 'that helps', 'anyway', 'gotta go, bye'];
    await signOff(call(ON, undefined, { said: ['my dad died this morning'] }).session, wait)?.();
    const earlier = ['my dad died this morning', ...later];
    await signOff(call(ON, undefined, { said: earlier }).session, wait)?.();
    expect(labels).toEqual([]);
    expect(waits).toEqual([]);
  });

  it('crisis risk noted on the call: no tune', async () => {
    const c = call(ON, undefined, { said: ['nice chat', 'okay, bye'] });
    noteCrisisRisk(c.sessionId);
    await signOff(c.session, instant)?.();
    expect(labels).toEqual([]);
  });

  it('a light call with the same words does play it (the rows above are not vacuous)', async () => {
    await signOff(
      call(ON, undefined, { said: ['ok', 'anyway', 'gotta go, bye'] }).session,
      instant
    )?.();
    expect(labels).toEqual([TUNE]);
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
