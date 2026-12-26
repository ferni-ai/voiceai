/**
 * Room voiceprint tracker on a one-caller call: Ferni's own voice is never a room speaker,
 * the diarizer never runs inside the mic frame callback, and a room cue needs a second voice
 * that holds for more than one step.
 */
import { setImmediate } from 'node:timers';
import { afterEach, describe, expect, it, vi } from 'vitest';

interface FakeEmbedding {
  readonly vector: Float32Array;
  readonly method: 'dsp';
  readonly confidence: number;
  readonly timestamp: Date;
}
const embeddings = vi.hoisted(() => ({
  extract: vi.fn(async (_audio: Float32Array): Promise<FakeEmbedding | null> => null),
  compare: vi.fn(async (_a: FakeEmbedding, _b: FakeEmbedding): Promise<number> => 0),
}));
vi.mock('../../../services/voice-memory-enhanced.js', () => ({
  extractSpeakerEmbedding: embeddings.extract,
  compareSpeakerEmbeddings: embeddings.compare,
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
  isVoiceprintNonOwnerActive,
} from '../room-voiceprint-tracker.js';
import { loadPersistedHouseholdGallery } from '../voiceprint-sync.js';

const CALLER_HZ = 150;
const FERNI_HZ = 200;
const GUEST_HZ = 250;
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

function tone(hz: number, samples = 320, sampleRate = 16000): Int16Array {
  const out = new Int16Array(samples);
  for (let i = 0; i < samples; i++)
    out[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / sampleRate) * 8000);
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

/**
 * A call for an owner whose saved voiceprint is CALLER_HZ. The fake embedding is the most
 * common tone in the audio it is given, so a match shows whose audio identification read.
 */
async function installWithOwnerPrint(
  sessionId: string,
  diarizerFrames: readonly Frame[] = [ONE_VOICE]
): Promise<CallSession> {
  const toneEmbedding = (hz: number): FakeEmbedding => ({
    vector: Float32Array.of(hz),
    method: 'dsp',
    confidence: 0.9,
    timestamp: new Date(0),
  });
  vi.mocked(loadPersistedHouseholdGallery).mockImplementation(async () => [
    { name: 'Owner', embedding: toneEmbedding(CALLER_HZ), isOwner: true },
  ]);
  embeddings.extract.mockImplementation(async (audio) => {
    const counts = new Map<number, number>();
    for (const hz of chunkTones(audio)) counts.set(hz, (counts.get(hz) ?? 0) + 1);
    const [top] = [...counts].sort((a, b) => b[1] - a[1]);
    return top ? toneEmbedding(top[0]) : null;
  });
  embeddings.compare.mockImplementation(async (a, b) => (a.vector[0] === b.vector[0] ? 0.9 : 0.1));
  detachers.push(() => {
    vi.mocked(loadPersistedHouseholdGallery).mockImplementation(async () => []);
    embeddings.extract.mockReset();
    embeddings.extract.mockImplementation(async () => null);
    embeddings.compare.mockImplementation(async () => 0);
  });
  const session: CallSession = { agentState: 'listening' };
  const tracker = tryCreateNativeMultiSpeakerTracker(
    scriptedDiarizer(diarizerFrames, { count: 0 })
  );
  const detach = installRoomVoiceprintTracker(session, sessionId, 'owner-uid', ENV, tracker);
  if (!detach) throw new Error('tracker not installed');
  detachers.push(() => {
    detach();
    cleanupSessionFrontierRuntime(sessionId);
  });
  await settle();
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
    /** The plane took the frame for Ferni's echo, not double-talk. */
    echo?: boolean;
    agent?: { audible: boolean };
    sampleRate?: number;
    /** The event loop is stalled: no deferred step runs between these frames. */
    stalled?: boolean;
  } = {}
): Promise<number> {
  session.agentState = opts.agentAudible === true ? 'speaking' : 'listening';
  if (opts.agent) opts.agent.audible = opts.agentAudible === true;
  const sampleRate = opts.sampleRate ?? 16000;
  for (let t = 0; t < ms; t += 20) {
    feedRoomVoiceprintFrame(session, tone(hz, (sampleRate / 1000) * 20, sampleRate), {
      isSecondarySpeaker: opts.secondary ?? false,
      echoSuppressed: opts.echo === true,
      hasVoiceActivity: opts.voiced ?? true,
      frameDurationMs: 20,
      sampleRate,
      nowMs: t0 + t,
    });
    if (opts.stalled === true) continue;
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
    // Ferni greets; the mic hears his echo, the verifier calls it a second speaker, and the
    // plane takes it for echo.
    const echo = { agentAudible: true, secondary: true, echo: true, agent };
    let t = await speak(session, FERNI_HZ, 2000, 0, echo);
    t = await speak(session, CALLER_HZ, 3000, t, { agent });
    t = await speak(session, FERNI_HZ, 2000, t, echo);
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
          if (calls.count === 1) {
            const failure = new Error('native diarizer failed');
            failure.name = 'DiarizerError';
            throw failure;
          }
          return SECOND_VOICE;
        },
      });
      const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
      await speak(session, CALLER_HZ, 1400, t);
      expect(escaped).toEqual([]);
      expect(trackerWarn).toHaveBeenCalledWith(
        { sessionId, errorName: 'DiarizerError' },
        'MULTI_SPEAKER_STEP_FAILED'
      );
      // The log names the error type only, never its message.
      expect(JSON.stringify(trackerWarn.mock.calls)).not.toContain('native diarizer failed');
      // The in-flight guard was released: both windows after the throw ran, and their
      // second voice (held for two steps) set the room cue.
      expect(calls.count).toBe(3);
      expect(getSessionActiveSpeakerCue(sessionId)).toContain('4 voices in room');
    } finally {
      process.off('uncaughtException', record);
      process.off('unhandledRejection', record);
    }
  });

  it('a step queued just before the call ends never runs: no cue write and no frontier state for the ended call', async () => {
    const calls = { count: 0 };
    const sessionId = 'sess-vp-ended-before-step';
    const session: CallSession = { agentState: 'listening' };
    const tracker = tryCreateNativeMultiSpeakerTracker(scriptedDiarizer([SECOND_VOICE], calls));
    const detach = installRoomVoiceprintTracker(session, sessionId, undefined, ENV, tracker);
    if (!detach) throw new Error('tracker not installed');
    detachers.push(() => {
      detach();
      cleanupSessionFrontierRuntime(sessionId);
    });
    const voicedFrame = (nowMs: number): void => {
      feedRoomVoiceprintFrame(session, tone(CALLER_HZ), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs,
      });
    };
    const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    // The first step hears a second voice; one more agreeing step would set the room cue.
    voicedFrame(t);
    await settle();
    expect(calls.count).toBe(1);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
    // The second step is queued, then the call ends (detach + frontier cleanup) before it runs.
    voicedFrame(t + 600);
    detach();
    cleanupSessionFrontierRuntime(sessionId);
    await settle();
    // Had it run, it would have reached the diarizer and written the room cue, recreating the
    // ended call's frontier state.
    expect(calls.count).toBe(1);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
  });

  it('a guest who talks over Ferni is attributed only once his audio stops plus the 300 ms tail', async () => {
    const calls = { count: 0 };
    const sessionId = 'sess-vp-guest-barge-in';
    const session = install(sessionId, scriptedDiarizer([SECOND_VOICE], calls));
    // The ring already holds 1 s of the caller, so only Ferni's audio and the tail hold steps back.
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    // A guest barges in while Ferni is still talking (his last audible frame is t + 980).
    t = await speak(session, GUEST_HZ, 1000, t, { agentAudible: true });
    expect(calls.count).toBe(0);
    // Ferni stops; the guest keeps talking. The 280 ms after his last frame are inside the tail.
    t = await speak(session, GUEST_HZ, 280, t);
    expect(calls.count).toBe(0);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
    // The frame 300 ms after his last audible frame starts the first step.
    t = await speak(session, GUEST_HZ, 20, t);
    expect(calls.count).toBe(1);
    expect(getSessionActiveSpeakerCue(sessionId)).toBeNull();
    // The next step, 600 ms later, agrees, and the guest is attributed as a room voice.
    await speak(session, GUEST_HZ, 600, t);
    expect(calls.count).toBe(2);
    expect(getSessionActiveSpeakerCue(sessionId)).toContain('4 voices in room');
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

describe('room voiceprint attribution around Ferni turns', () => {
  /** Ferni speaking: his echo reads as a second voice, and the plane takes it for echo. */
  const FERNI_ECHO = { agentAudible: true, secondary: true, echo: true } as const;

  it("a new voice after Ferni's turn is matched on its own audio, never the owner's audio from before it", async () => {
    const sessionId = 'sess-vp-guest-after-ferni';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, CALLER_HZ, 3000, 0);
    t = await speak(session, FERNI_HZ, 2000, t, FERNI_ECHO);
    // Under 1 s of the guest: too little of this voice to match, so not the owner.
    t = await speak(session, GUEST_HZ, 900, t + 400, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    // At 1 s the match reads only the guest's own second of audio, which is not the owner's print.
    await speak(session, GUEST_HZ, 300, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('a voice matched as the owner before Ferni speaks does not carry over to the next voice', async () => {
    const sessionId = 'sess-vp-match-no-carry';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    // The verifier calls the owner a second voice; 1 s of it matches the owner's print.
    t = await speak(session, CALLER_HZ, 1200, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
    t = await speak(session, FERNI_HZ, 2000, t, FERNI_ECHO);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
    await speak(session, GUEST_HZ, 600, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('a guest, then Ferni, then a short phrase from the owner: still not the owner until 700 ms of the main voice', async () => {
    const sessionId = 'sess-vp-owner-short-after-ferni';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, GUEST_HZ, 1500, 0, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    t = await speak(session, FERNI_HZ, 2000, t, FERNI_ECHO);
    // 400 ms of the owner, the first 280 inside Ferni's tail: 120 ms counted.
    t = await speak(session, CALLER_HZ, 400, t);
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    // 680 ms counted: still not the owner; the next frame reaches 700 ms.
    t = await speak(session, CALLER_HZ, 560, t);
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    await speak(session, CALLER_HZ, 20, t);
    expect(getActiveRoomSpeaker(sessionId)?.isOwner).toBe(true);
  });

  it('a guest talking over Ferni, and never after him, is a non-owner', async () => {
    const sessionId = 'sess-vp-guest-over-ferni';
    const session = install(sessionId, scriptedDiarizer([ONE_VOICE], { count: 0 }));
    // Double-talk: the plane does not take the guest for Ferni's echo.
    await speak(session, GUEST_HZ, 1500, 0, { agentAudible: true, secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it("a guest who starts in Ferni's echo tail counts toward a non-owner from the tail on", async () => {
    const sessionId = 'sess-vp-guest-in-tail';
    const session = install(sessionId, scriptedDiarizer([ONE_VOICE], { count: 0 }));
    let t = await speak(session, CALLER_HZ, 1000, 0);
    t = await speak(session, FERNI_HZ, 1000, t, FERNI_ECHO);
    // 280 ms inside the tail: kept out of the ring, but the second voice is counted.
    t = await speak(session, GUEST_HZ, 280, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)).toBeNull();
    // 240 ms more brings the second voice to 520 ms: a non-owner.
    await speak(session, GUEST_HZ, 240, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it("Ferni's own echo, with no guest, never marks a non-owner, before or after the owner speaks", async () => {
    const sessionId = 'sess-vp-ferni-echo-only';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, FERNI_HZ, 2000, 0, FERNI_ECHO);
    t = await speak(session, FERNI_HZ, 280, t, { secondary: true, echo: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(false);
    expect(getActiveRoomSpeaker(sessionId)).toBeNull();
    await speak(session, CALLER_HZ, 1000, t);
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(false);
    expect(getActiveRoomSpeaker(sessionId)).toBeNull();
  });

  it("main-voice frames during Ferni's audio and his tail never flip a guest back to the owner", async () => {
    const sessionId = 'sess-vp-echo-no-owner-flip';
    const session = install(sessionId, scriptedDiarizer([ONE_VOICE], { count: 0 }));
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, GUEST_HZ, 600, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    // His echo, read as the main voice, for 1 s of playout and 280 ms of tail.
    t = await speak(session, FERNI_HZ, 1000, t, { agentAudible: true });
    await speak(session, FERNI_HZ, 280, t);
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
  });
});

describe('room voiceprint attribution across voice segments', () => {
  /** Ferni speaking: his echo reads as a second voice, and the plane takes it for echo. */
  const FERNI_ECHO = { agentAudible: true, secondary: true, echo: true } as const;

  it('a guest straight after the owner, with no Ferni turn between, is a non-owner', async () => {
    const sessionId = 'sess-vp-owner-then-guest';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, CALLER_HZ, 3000, 0);
    t = await speak(session, GUEST_HZ, 700, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    // Past 1 s the match reads only the guest's own audio.
    await speak(session, GUEST_HZ, 800, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('48 kHz input: the owner is matched as the owner', async () => {
    const sessionId = 'sess-vp-48k-owner';
    const session = await installWithOwnerPrint(sessionId);
    const t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    await speak(session, CALLER_HZ, 1200, t, { secondary: true, sampleRate: 48000 });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
  });

  it('48 kHz input: a guest straight after the owner is a non-owner', async () => {
    const sessionId = 'sess-vp-48k-owner-then-guest';
    const session = await installWithOwnerPrint(sessionId);
    const rate = { sampleRate: 48000 };
    let t = await speak(session, CALLER_HZ, 3000, 0, rate);
    t = await speak(session, GUEST_HZ, 700, t, { ...rate, secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    await speak(session, GUEST_HZ, 800, t, { ...rate, secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('a pause ends the voice: a guest after the matched owner and a 400 ms gap is a non-owner', async () => {
    const sessionId = 'sess-vp-gap-then-guest';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, CALLER_HZ, 1500, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
    t = await speak(session, CALLER_HZ, 400, t, { voiced: false });
    await speak(session, GUEST_HZ, 700, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('a new voice with over 1 s of its own audio, inside the match cooldown, is a non-owner', async () => {
    const sessionId = 'sess-vp-new-voice-in-cooldown';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, CALLER_HZ, 1500, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
    t = await speak(session, CALLER_HZ, 400, t, { voiced: false });
    // 1.2 s of the guest ends under 2.5 s after the owner's match: no new match can run yet.
    await speak(session, GUEST_HZ, 1200, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('a short pause inside one voice keeps its match', async () => {
    const sessionId = 'sess-vp-short-pause';
    const session = await installWithOwnerPrint(sessionId);
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, CALLER_HZ, 1200, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
    t = await speak(session, CALLER_HZ, 100, t, { voiced: false });
    await speak(session, CALLER_HZ, 600, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
  });

  it('a pause resets the main-voice count: two short phrases do not make a guest the owner', async () => {
    const sessionId = 'sess-vp-main-voice-pause';
    const session = install(sessionId, scriptedDiarizer([ONE_VOICE], { count: 0 }));
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, GUEST_HZ, 600, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    t = await speak(session, CALLER_HZ, 400, t);
    t = await speak(session, CALLER_HZ, 400, t, { voiced: false });
    await speak(session, CALLER_HZ, 400, t);
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
  });

  it('clearing the room cue does not carry an earlier owner match into a new voice', async () => {
    const sessionId = 'sess-vp-room-clear-no-carry';
    // Two steps hear a second voice (room cue on); the next step, in the guest's first
    // frame after the pause, hears one voice and clears it.
    const session = await installWithOwnerPrint(sessionId, [SECOND_VOICE, SECOND_VOICE, ONE_VOICE]);
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, CALLER_HZ, 1200, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
    t = await speak(session, CALLER_HZ, 400, t, { voiced: false });
    await speak(session, GUEST_HZ, 700, t, { secondary: true });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('an owner match still in flight across a pause is dropped', async () => {
    const sessionId = 'sess-vp-stale-match-pause';
    const session = await installWithOwnerPrint(sessionId);
    const extract = embeddings.extract.getMockImplementation();
    if (!extract) throw new Error('no embedding fake');
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    embeddings.extract.mockImplementationOnce(async (audio) => {
      await released;
      return extract(audio);
    });
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    t = await speak(session, CALLER_HZ, 1000, t, { secondary: true });
    t = await speak(session, CALLER_HZ, 400, t, { voiced: false });
    // Under 700 ms of the main voice after the pause: not yet the owner by voice length.
    await speak(session, GUEST_HZ, 300, t);
    release();
    await settle();
    await settle();
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });

  it('an owner match still in flight when a new voice starts is dropped', async () => {
    const sessionId = 'sess-vp-stale-match';
    const session = await installWithOwnerPrint(sessionId);
    const extract = embeddings.extract.getMockImplementation();
    if (!extract) throw new Error('no embedding fake');
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    embeddings.extract.mockImplementationOnce(async (audio) => {
      await released;
      return extract(audio);
    });
    let t = await speak(session, CALLER_HZ, 1000, 0, { voiced: false });
    // 1 s of the owner starts a match, held in flight.
    t = await speak(session, CALLER_HZ, 1000, t, { secondary: true });
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    t = await speak(session, FERNI_HZ, 200, t, FERNI_ECHO);
    t = await speak(session, CALLER_HZ, 300, t, { voiced: false });
    await speak(session, GUEST_HZ, 700, t, { secondary: true });
    // The owner match resolves now, while the guest is talking: it describes the earlier voice.
    release();
    await settle();
    await settle();
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
  });
});

describe.each([16000, 48000])(
  'room voiceprint attribution of short phrases, %i Hz input',
  (sampleRate) => {
    const rate = { sampleRate };
    /** A phrase under 500 ms (fed as 18 frames of 20 ms), and a pause over the 300 ms that ends a voice. */
    const PHRASE_MS = 350;
    const PAUSE_MS = 400;

    /** The owner's 1.5 s, read as a second voice, matches the owner's print. */
    async function matchOwner(session: CallSession): Promise<number> {
      const t = await speak(session, CALLER_HZ, 1000, 0, { ...rate, voiced: false });
      return speak(session, CALLER_HZ, 1500, t, { ...rate, secondary: true });
    }

    it('a guest in short phrases with pauses between them adds up to a non-owner', async () => {
      const sessionId = `sess-vp-guest-phrases-${sampleRate}`;
      const session = await installWithOwnerPrint(sessionId);
      let t = await speak(session, CALLER_HZ, 1000, 0, rate);
      t = await speak(session, GUEST_HZ, PHRASE_MS, t, { ...rate, secondary: true });
      expect(getActiveRoomSpeaker(sessionId)).toBeNull();
      t = await speak(session, GUEST_HZ, PAUSE_MS, t, { ...rate, voiced: false });
      t = await speak(session, GUEST_HZ, PHRASE_MS, t, { ...rate, secondary: true });
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
      t = await speak(session, GUEST_HZ, PAUSE_MS, t, { ...rate, voiced: false });
      await speak(session, GUEST_HZ, PHRASE_MS, t, { ...rate, secondary: true });
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    });

    it('one short guest phrase after the matched owner and a pause is not the owner', async () => {
      const sessionId = `sess-vp-owner-pause-phrase-${sampleRate}`;
      const session = await installWithOwnerPrint(sessionId);
      let t = await matchOwner(session);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
      t = await speak(session, CALLER_HZ, PAUSE_MS, t, { ...rate, voiced: false });
      await speak(session, GUEST_HZ, PHRASE_MS, t, { ...rate, secondary: true });
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    });

    it('one short guest phrase after the owner, a beat of the main voice and a pause is not the owner', async () => {
      const sessionId = `sess-vp-owner-beat-pause-phrase-${sampleRate}`;
      const session = await installWithOwnerPrint(sessionId);
      let t = await matchOwner(session);
      // The main voice clears the second-voice count: the guest's phrase alone stays under 500 ms.
      t = await speak(session, CALLER_HZ, 200, t, rate);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
      t = await speak(session, CALLER_HZ, PAUSE_MS, t, { ...rate, voiced: false });
      await speak(session, GUEST_HZ, PHRASE_MS, t, { ...rate, secondary: true });
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    });

    it('a room-cue step that runs late, after a pause, does not carry the owner match to a short guest phrase', async () => {
      const sessionId = `sess-vp-late-step-guest-phrase-${sampleRate}`;
      const twoVoices = [SECOND_VOICE, SECOND_VOICE, SECOND_VOICE, SECOND_VOICE];
      const session = await installWithOwnerPrint(sessionId, [...twoVoices, ONE_VOICE]);
      let t = await speak(session, CALLER_HZ, 1000, 0, { ...rate, voiced: false });
      t = await speak(session, CALLER_HZ, 2000, t, { ...rate, secondary: true });
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
      // The loop stalls through the owner's last 600 ms and the pause, so the step queued in
      // that time runs only after the pause, and it hears one voice.
      t = await speak(session, CALLER_HZ, 600, t, { ...rate, secondary: true, stalled: true });
      t = await speak(session, CALLER_HZ, PAUSE_MS, t, { ...rate, voiced: false, stalled: true });
      t = await speak(session, CALLER_HZ, 20, t, { ...rate, voiced: false });
      await speak(session, GUEST_HZ, 200, t, { ...rate, secondary: true });
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('unrecognized_guest');
    });

    it('the owner as the main voice, in short phrases with pauses, stays the owner', async () => {
      const sessionId = `sess-vp-owner-phrases-${sampleRate}`;
      const session = await installWithOwnerPrint(sessionId);
      let t = await matchOwner(session);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
      for (let i = 0; i < 3; i++) {
        // eslint-disable-next-line no-await-in-loop -- phrases and pauses are fed in order
        t = await speak(session, CALLER_HZ, PAUSE_MS, t, { ...rate, voiced: false });
        // eslint-disable-next-line no-await-in-loop -- phrases and pauses are fed in order
        t = await speak(session, CALLER_HZ, PHRASE_MS, t, rate);
      }
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(false);
      expect(getActiveRoomSpeaker(sessionId)?.source).toBe('owner_verified');
    });
  }
);
