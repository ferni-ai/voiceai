/**
 * Room voiceprint tracker on a one-caller call: Ferni's own voice is never a room speaker,
 * the diarizer never runs inside the mic frame callback, and a room cue needs a second voice
 * that holds for more than one step.
 */
import { setImmediate } from 'node:timers';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/voice-memory-enhanced.js', () => ({
  extractSpeakerEmbedding: vi.fn(async () => null),
  compareSpeakerEmbeddings: vi.fn(async () => 0),
}));
vi.mock('../../../services/voice/voice-household.js', () => ({
  identifyHouseholdSpeaker: vi.fn(async () => null),
}));
vi.mock('../voiceprint-sync.js', () => ({
  loadPersistedHouseholdGallery: vi.fn(async () => []),
  persistEnrolledVoiceprint: vi.fn(async () => undefined),
}));
vi.mock('../../../tools/registry/index.js', () => ({
  registerRoomVoiceprintEnroller: vi.fn(() => () => undefined),
}));
const trackerWarn = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (ctx: Record<string, unknown> = {}) => {
      const base = actual.createLogger(ctx);
      return ctx['module'] === 'RoomVoiceprintTracker' ? { ...base, warn: trackerWarn } : base;
    },
  };
});

import {
  cleanupSessionFrontierRuntime,
  getSessionActiveSpeakerCue,
} from '../frontier-voice-runtime.js';
import { tryCreateNativeMultiSpeakerTracker } from '../multi-speaker-overlap-bridge.js';
import {
  feedRoomVoiceprintFrame,
  getActiveRoomSpeaker,
  installRoomVoiceprintTracker,
} from '../room-voiceprint-tracker.js';

const CALLER_HZ = 150;
const FERNI_HZ = 200;
const ENV = { VOICEPRINT_ROOM_ATTRIBUTION: 'on' };

interface Frame {
  readonly activeSpeaker: string;
  readonly secondarySpeaker?: string | null;
  readonly overlapDetected: boolean;
  readonly confidence: number;
  readonly speakerCount: number;
}

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** The call session as the tracker sees it: Ferni is audible while he is 'speaking'. */
interface CallSession {
  agentState: string;
}

function tone(hz: number, samples = 320): Int16Array {
  const out = new Int16Array(samples);
  for (let i = 0; i < samples; i++)
    out[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / 16000) * 8000);
  return out;
}

/** Dominant tone of each 20 ms chunk, by zero crossings, rounded to 50 Hz (0 = silence). */
function chunkTones(pcm: Float32Array): number[] {
  const tones: number[] = [];
  for (let start = 0; start + 320 <= pcm.length; start += 320) {
    let crossings = 0;
    for (let i = start + 1; i < start + 320; i++) {
      if ((pcm[i - 1] ?? 0) < 0 !== (pcm[i] ?? 0) < 0) crossings++;
    }
    tones.push(Math.round((crossings * 25) / 50) * 50);
  }
  return tones;
}

/** A diarizer that gives each tone it hears its own speaker slot, like ECAPA clustering does. */
function toneDiarizer(
  log: { windows: number[][]; agentAudibleAtStep: boolean[] },
  agent: { audible: boolean }
) {
  const slots: number[] = [];
  return {
    usingOnnx: true,
    enrollNamed: () => true,
    reset: () => {
      slots.length = 0;
    },
    processWindow(pcm: Float32Array): Frame {
      const tones = chunkTones(pcm).filter((hz) => hz > 0);
      log.windows.push(tones);
      log.agentAudibleAtStep.push(agent.audible);
      for (const hz of tones) if (!slots.includes(hz)) slots.push(hz);
      const last = tones.at(-1);
      const idx = last === undefined ? -1 : slots.indexOf(last);
      return {
        activeSpeaker: idx < 0 ? 'UNKNOWN' : `SPEAKER_0${idx}`,
        secondarySpeaker: null,
        overlapDetected: false,
        confidence: 0.9,
        speakerCount: slots.length,
      };
    },
  };
}

/** A diarizer that plays back fixed frames, one per step. */
function scriptedDiarizer(frames: readonly Frame[], calls: { count: number }) {
  return {
    usingOnnx: true,
    enrollNamed: () => true,
    reset: () => undefined,
    processWindow(): Frame {
      const frame = frames[Math.min(calls.count, frames.length - 1)];
      calls.count++;
      if (!frame) throw new Error('no frame');
      return frame;
    },
  };
}

const ONE_VOICE: Frame = {
  activeSpeaker: 'SPEAKER_00',
  secondarySpeaker: null,
  overlapDetected: false,
  confidence: 0.95,
  speakerCount: 1,
};
const SECOND_VOICE: Frame = {
  activeSpeaker: 'SPEAKER_03',
  secondarySpeaker: null,
  overlapDetected: false,
  confidence: 0.8,
  speakerCount: 4,
};

const detachers: Array<() => void> = [];
afterEach(() => {
  while (detachers.length) detachers.pop()?.();
});

function install(
  sessionId: string,
  diarizer: Parameters<typeof tryCreateNativeMultiSpeakerTracker>[0]
): CallSession {
  const session: CallSession = { agentState: 'listening' };
  const tracker = tryCreateNativeMultiSpeakerTracker(diarizer);
  expect(tracker).not.toBeNull();
  const detach = installRoomVoiceprintTracker(session, sessionId, undefined, ENV, tracker);
  if (!detach) throw new Error('tracker not installed');
  detachers.push(() => {
    detach();
    cleanupSessionFrontierRuntime(sessionId);
  });
  return session;
}

/** Feed `ms` of one tone in 20 ms frames, letting deferred steps run after each frame. */
async function speak(
  session: CallSession,
  hz: number,
  ms: number,
  t0: number,
  opts: {
    agentAudible?: boolean;
    voiced?: boolean;
    secondary?: boolean;
    agent?: { audible: boolean };
  } = {}
): Promise<number> {
  session.agentState = opts.agentAudible === true ? 'speaking' : 'listening';
  if (opts.agent) opts.agent.audible = opts.agentAudible === true;
  for (let t = 0; t < ms; t += 20) {
    feedRoomVoiceprintFrame(session, tone(hz), {
      isSecondarySpeaker: opts.secondary ?? false,
      hasVoiceActivity: opts.voiced ?? true,
      frameDurationMs: 20,
      sampleRate: 16000,
      nowMs: t0 + t,
    });
    // eslint-disable-next-line no-await-in-loop -- each frame's deferred step runs before the next frame
    await settle();
  }
  return t0 + ms;
}

describe('room voiceprint tracker on a one-caller call', () => {
  it("one caller plus Ferni's own audio: no room cue, no guest, and Ferni never reaches the diarizer", async () => {
    const log = { windows: [] as number[][], agentAudibleAtStep: [] as boolean[] };
    const agent = { audible: false };
    const sessionId = 'sess-vp-one-caller';
    const session = install(sessionId, toneDiarizer(log, agent));
    // Ferni greets; the mic hears his echo and the verifier calls it a second speaker.
    let t = await speak(session, FERNI_HZ, 2000, 0, { agentAudible: true, secondary: true, agent });
    t = await speak(session, CALLER_HZ, 3000, t, { agent });
    t = await speak(session, FERNI_HZ, 2000, t, { agentAudible: true, secondary: true, agent });
    await speak(session, CALLER_HZ, 3000, t, { agent });

    expect(log.windows.length).toBeGreaterThan(3);
    expect(log.windows.flat()).not.toContain(FERNI_HZ);
    expect(log.agentAudibleAtStep).not.toContain(true);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
    expect(getActiveRoomSpeaker(sessionId)).toBeNull();
  });

  it("Ferni's echo tail after his playout stays out of the ring", async () => {
    const log = { windows: [] as number[][], agentAudibleAtStep: [] as boolean[] };
    const sessionId = 'sess-vp-echo-tail';
    const session = install(sessionId, toneDiarizer(log, { audible: false }));
    let t = await speak(session, FERNI_HZ, 1000, 0, { agentAudible: true });
    // 200 ms of his echo after playout ends, inside the 300 ms tail.
    t = await speak(session, FERNI_HZ, 200, t);
    await speak(session, CALLER_HZ, 3000, t + 100);

    expect(log.windows.length).toBeGreaterThan(0);
    expect(log.windows.flat()).not.toContain(FERNI_HZ);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
  });

  it('the mic frame returns before the diarizer runs; the step runs after it', async () => {
    const calls = { count: 0 };
    const session = install('sess-vp-deferred', scriptedDiarizer([ONE_VOICE], calls));
    // 1 s of unvoiced audio fills the ring without stepping.
    const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    expect(calls.count).toBe(0);
    feedRoomVoiceprintFrame(session, tone(CALLER_HZ), {
      isSecondarySpeaker: false,
      hasVoiceActivity: true,
      frameDurationMs: 20,
      nowMs: t,
    });
    expect(calls.count).toBe(0);
    await settle();
    expect(calls.count).toBe(1);
  });

  it('one step in flight at a time', async () => {
    const calls = { count: 0 };
    const session = install('sess-vp-one-in-flight', scriptedDiarizer([ONE_VOICE], calls));
    const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    for (const at of [t, t + 700, t + 1400]) {
      feedRoomVoiceprintFrame(session, tone(CALLER_HZ), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: at,
      });
    }
    await settle();
    expect(calls.count).toBe(1);
  });

  it('a step queued before Ferni speaks again is skipped', async () => {
    const calls = { count: 0 };
    const session = install('sess-vp-skip-on-agent', scriptedDiarizer([ONE_VOICE], calls));
    const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    feedRoomVoiceprintFrame(session, tone(CALLER_HZ), {
      isSecondarySpeaker: false,
      hasVoiceActivity: true,
      frameDurationMs: 20,
      nowMs: t,
    });
    session.agentState = 'speaking';
    feedRoomVoiceprintFrame(session, tone(FERNI_HZ), {
      isSecondarySpeaker: false,
      hasVoiceActivity: true,
      frameDurationMs: 20,
      nowMs: t + 20,
    });
    await settle();
    expect(calls.count).toBe(0);
  });

  it('a diarizer step that throws is caught: nothing escapes, it is logged, and the next windows still count', async () => {
    const calls = { count: 0 };
    const sessionId = 'sess-vp-throws';
    const escaped: unknown[] = [];
    const record = (error: unknown): void => {
      escaped.push(error);
    };
    process.on('uncaughtException', record);
    process.on('unhandledRejection', record);
    trackerWarn.mockClear();
    try {
      const session = install(sessionId, {
        usingOnnx: true,
        enrollNamed: () => true,
        reset: () => undefined,
        processWindow: (): Frame => {
          calls.count++;
          if (calls.count === 1) throw new Error('native diarizer failed');
          return SECOND_VOICE;
        },
      });
      const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
      await speak(session, CALLER_HZ, 1400, t);
      expect(escaped).toEqual([]);
      expect(trackerWarn).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId }),
        'MULTI_SPEAKER_STEP_FAILED'
      );
      // The in-flight guard was released: both windows after the throw ran, and their
      // second voice (held for two steps) set the room cue.
      expect(calls.count).toBe(3);
      expect(getSessionActiveSpeakerCue(sessionId)).toContain('4 voices in room');
    } finally {
      process.off('uncaughtException', record);
      process.off('unhandledRejection', record);
    }
  });

  it('a second voice in one step only sets no room cue', async () => {
    const calls = { count: 0 };
    const sessionId = 'sess-vp-blip';
    const frames = [ONE_VOICE, SECOND_VOICE, ONE_VOICE, SECOND_VOICE, ONE_VOICE, SECOND_VOICE];
    const session = install(sessionId, scriptedDiarizer(frames, calls));
    const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    await speak(session, CALLER_HZ, 3600, t);
    expect(calls.count).toBe(frames.length);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
  });

  it('a second voice that holds sets the room cue, and one voice again clears it', async () => {
    const calls = { count: 0 };
    const sessionId = 'sess-vp-hold-then-clear';
    const session = install(
      sessionId,
      scriptedDiarizer([SECOND_VOICE, SECOND_VOICE, ONE_VOICE], calls)
    );
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, CALLER_HZ, 1200, t);
    expect(calls.count).toBe(2);
    expect(getSessionActiveSpeakerCue(sessionId)).toContain('4 voices in room');
    await speak(session, CALLER_HZ, 600, t);
    expect(calls.count).toBe(3);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
  });
});
