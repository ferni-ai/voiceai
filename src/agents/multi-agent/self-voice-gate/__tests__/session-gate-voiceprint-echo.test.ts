/**
 * The self-voice gate and the real room voiceprint tracker together: a frame the plane takes
 * for Ferni's echo never moves the tracker's second-voice streak, and double-talk does.
 */
import { EventEmitter } from 'node:events';
import { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/voice-memory-enhanced.js', () => ({
  extractSpeakerEmbedding: vi.fn(async () => null),
  compareSpeakerEmbeddings: vi.fn(async () => 0),
}));
vi.mock('../../../../services/voice/voice-household.js', () => ({
  identifyHouseholdSpeaker: vi.fn(async () => null),
}));
vi.mock('../../voiceprint-sync.js', () => ({
  loadPersistedHouseholdGallery: vi.fn(async () => []),
  persistEnrolledVoiceprint: vi.fn(async () => undefined),
}));
vi.mock('../../../../tools/registry/index.js', () => ({
  registerRoomVoiceprintEnroller: vi.fn(() => () => undefined),
}));

/** The plane's verdict for the next mic frames: echo (suppressed) or double-talk. */
const planeVerdict = vi.hoisted(() => ({ suppressed: true }));
vi.mock('../../human-audio-plane.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../human-audio-plane.js')>();
  return {
    ...actual,
    createHumanAudioPlane: (...args: Parameters<typeof actual.createHumanAudioPlane>) => {
      const plane = actual.createHumanAudioPlane(...args);
      if (!plane) return plane;
      return {
        ...plane,
        ingestMicFrame: (...frameArgs: Parameters<typeof plane.ingestMicFrame>) => {
          const res = plane.ingestMicFrame(...frameArgs);
          // The verifier hears a second voice on every frame; only the echo verdict changes.
          // A partial report: the gate reads only these fields from it.
          const report: Partial<NonNullable<typeof res.report>> = {
            ...res.report,
            isSecondarySpeaker: true,
            silenceMs: 0,
          };
          return {
            ...res,
            wouldSuppress: planeVerdict.suppressed,
            isDoubleTalk: !planeVerdict.suppressed,
            report: report as NonNullable<typeof res.report>,
          };
        },
      };
    },
  };
});

import { cleanupSessionFrontierRuntime } from '../../frontier-voice-runtime.js';
import {
  installRoomVoiceprintTracker,
  isVoiceprintNonOwnerActive,
} from '../../room-voiceprint-tracker.js';
import { installSelfVoiceGate, micFrameTap } from '../session-gate.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('self-voice gate echo verdict reaches the room voiceprint tracker', () => {
  it("frames the plane takes for Ferni's echo never count toward a non-owner; double-talk does", () => {
    const clock = { ms: 1000 };
    vi.spyOn(performance, 'now').mockImplementation(() => clock.ms);
    const sessionId = 'sess-gate-voiceprint-echo-streak';
    const session = { agentState: 'speaking', updateOptions: vi.fn() };
    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: new EventEmitter(),
        sessionId,
        userId: 'user-gate-voiceprint',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      { RUST_SUBBAND_AEC: 'on' }
    );
    const detach = installRoomVoiceprintTracker(
      session,
      sessionId,
      undefined,
      { VOICEPRINT_ROOM_ATTRIBUTION: 'on' },
      null
    );
    if (!detach) throw new Error('tracker not installed');
    try {
      const pcm = new Int16Array(320);
      for (let i = 0; i < pcm.length; i++)
        pcm[i] = Math.round(Math.sin((2 * Math.PI * 200 * i) / 16000) * 6000);
      const frame = new AudioFrame(pcm, 16000, 1, 320);
      const feed = (ms: number): void => {
        for (let t = 0; t < ms; t += 20) {
          micFrameTap(session, frame, null);
          clock.ms += 20;
        }
      };

      // Ferni speaks, then his 280 ms tail: every frame reads as a second voice, all echo.
      planeVerdict.suppressed = true;
      feed(400);
      session.agentState = 'listening';
      feed(280);
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(false);

      // He speaks again and a guest talks over him: double-talk counts.
      session.agentState = 'speaking';
      planeVerdict.suppressed = false;
      feed(600);
      expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    } finally {
      detach();
      cleanupSessionFrontierRuntime(sessionId);
    }
  });
});
