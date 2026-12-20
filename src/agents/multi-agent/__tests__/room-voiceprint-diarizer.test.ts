/**
 * Multi-Speaker Diarizer ECAPA Model Wiring & Overlap Regression Tests:
 * 1. Different voice enrolled as Mom with verified ONNX model -> owner unlocks cleanly when speaking again.
 * 2. Real two-voice mix (owner + Mom) -> reports overlap, keeps owner locked, and throttles
 *    MULTI_SPEAKER_ROOM_CHANGE to log only when speaker count changes.
 * 3. No model path -> reports no overlap, does not reset owner streak, and warns once per process.
 */

import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sha256Of } from '../../../services/voice/__tests__/speaker-model-fixture.js';

const { warnSpy, infoSpy, mockExtractEmbedding, mockCompareEmbeddings } = vi.hoisted(() => ({
  warnSpy: vi.fn(),
  infoSpy: vi.fn(),
  mockExtractEmbedding: vi.fn(),
  mockCompareEmbeddings: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const fakeLogger = {
    info: infoSpy,
    warn: warnSpy,
    error: vi.fn(),
    debug: vi.fn(),
    child: () => ({
      info: infoSpy,
      warn: warnSpy,
      error: vi.fn(),
      debug: vi.fn(),
    }),
  };
  return {
    ...actual,
    createLogger: () => fakeLogger,
    getLogger: () => fakeLogger,
  };
});

vi.mock('../../../services/voice-memory-enhanced.js', () => ({
  extractSpeakerEmbedding: mockExtractEmbedding,
  compareSpeakerEmbeddings: mockCompareEmbeddings,
}));

vi.mock('../../../services/voice/voice-household.js', () => ({
  identifyHouseholdSpeaker: vi.fn().mockResolvedValue(null),
}));

vi.mock('../voiceprint-sync.js', () => ({
  loadPersistedHouseholdGallery: vi.fn().mockResolvedValue([]),
  persistEnrolledVoiceprint: vi.fn().mockResolvedValue(undefined),
}));

import { enrollRoomVoiceprintForSession } from '../../../tools/registry/voiceprint-port.js';
import {
  cleanupSessionFrontierRuntime,
  getSessionActiveSpeakerCue,
} from '../frontier-voice-runtime.js';
import { resetMultiSpeakerDiarizerWarningForTests } from '../multi-speaker-overlap-bridge.js';
import {
  feedRoomVoiceprintFrame,
  getActiveRoomSpeaker,
  installRoomVoiceprintTracker,
  isVoiceprintNonOwnerActive,
} from '../room-voiceprint-tracker.js';

const FIXTURE_MODEL = join(
  __dirname,
  '../../../services/voice/__tests__/fixtures/waveform-contract.onnx'
);
const FIXTURE_SHA256 = sha256Of(FIXTURE_MODEL);

function makeTonePcm16(freqHz: number, samples = 320, phaseOffset = 0): Int16Array {
  const out = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    const t = (phaseOffset + i) / 16_000;
    const v = 0.35 * Math.sin(2 * Math.PI * freqHz * t) + 0.15 * Math.sin(4 * Math.PI * freqHz * t);
    out[i] = Math.round(v * 32767);
  }
  return out;
}

function mixTonePcm16(f1: number, f2: number, samples = 320, phaseOffset = 0): Int16Array {
  const a = makeTonePcm16(f1, samples, phaseOffset);
  const b = makeTonePcm16(f2, samples, phaseOffset);
  const out = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    out[i] = Math.round(((a[i] ?? 0) + (b[i] ?? 0)) * 0.5);
  }
  return out;
}

function feedToneWindow(
  session: object,
  makeFrame: (offset: number) => Int16Array,
  frames: number,
  startMs: number
): void {
  for (let i = 0; i < frames; i++) {
    feedRoomVoiceprintFrame(session, makeFrame(i * 320), {
      isSecondarySpeaker: false,
      hasVoiceActivity: true,
      frameDurationMs: 20,
      nowMs: startMs + i * 20,
    });
  }
}

describe('RoomVoiceprintTracker + NativeMultiSpeakerDiarizer ECAPA wiring', () => {
  afterEach(() => {
    warnSpy.mockClear();
    infoSpy.mockClear();
    mockExtractEmbedding.mockReset();
    mockCompareEmbeddings.mockReset();
    resetMultiSpeakerDiarizerWarningForTests();
  });

  it('unlocks owner after enrolling a different voice as Mom with verified ONNX model', async () => {
    const env = {
      VOICEPRINT_ROOM_ATTRIBUTION: 'on',
      SPEAKER_MODEL_PATH: FIXTURE_MODEL,
      SPEAKER_MODEL_SHA256: FIXTURE_SHA256,
    };
    const session = {};
    const sid = 'sess-diarizer-owner-unlock';
    const detach = installRoomVoiceprintTracker(session, sid, 'uid-owner', env);
    expect(detach).not.toBeNull();

    mockExtractEmbedding.mockResolvedValue({
      embedding: [0.9, 0.1, 0.2],
      confidence: 0.94,
      method: 'ecapa-tdnn-onnx',
    });
    mockCompareEmbeddings.mockResolvedValue(0.2);

    // 1. Owner (100 Hz — phase-aligned to 320-sample frames) speaks 1.5s -> establishes SPEAKER_00
    feedToneWindow(session, (off) => makeTonePcm16(100, 320, off), 75, 0);

    // 2. Mom (distinct 250 Hz voice) speaks 4.1s so the 4s enrollment ring holds Mom's voice
    feedToneWindow(session, (off) => makeTonePcm16(250, 320, off), 205, 2000);
    const enrolled = await enrollRoomVoiceprintForSession(sid, {
      name: 'Mom',
      relationship: 'mom',
    });
    expect(enrolled.enrolled).toBe(true);
    expect(isVoiceprintNonOwnerActive(sid)).toBe(true);

    // 3. Owner resumes speaking 2.0s -> recent 1s window matches SPEAKER_00, unlocks owner cleanly
    feedToneWindow(session, (off) => makeTonePcm16(100, 320, off), 100, 7000);
    expect(getActiveRoomSpeaker(sid)?.isOwner).toBe(true);
    expect(isVoiceprintNonOwnerActive(sid)).toBe(false);

    detach?.();
    cleanupSessionFrontierRuntime(sid);
  });

  it('reports overlap on a real two-voice mix, does not unlock owner, and throttles MULTI_SPEAKER_ROOM_CHANGE', async () => {
    const env = {
      VOICEPRINT_ROOM_ATTRIBUTION: 'on',
      SPEAKER_MODEL_PATH: FIXTURE_MODEL,
      SPEAKER_MODEL_SHA256: FIXTURE_SHA256,
    };
    const session = {};
    const sid = 'sess-diarizer-two-voice-mix';
    const detach = installRoomVoiceprintTracker(session, sid, 'uid-owner', env);
    expect(detach).not.toBeNull();

    mockExtractEmbedding.mockResolvedValue({
      embedding: [0.9, 0.1, 0.2],
      confidence: 0.94,
      method: 'ecapa-tdnn-onnx',
    });
    mockCompareEmbeddings.mockResolvedValue(0.2);

    // Enroll SPEAKER_00 (owner, 100 Hz) and Mom (250 Hz, fills 4s enrollment ring)
    feedToneWindow(session, (off) => makeTonePcm16(100, 320, off), 75, 0);
    feedToneWindow(session, (off) => makeTonePcm16(250, 320, off), 205, 2000);
    const enrolled = await enrollRoomVoiceprintForSession(sid, {
      name: 'Mom',
      relationship: 'mom',
    });
    expect(enrolled.enrolled).toBe(true);

    // Feed 3.0s (5 overlap windows at 600ms step) of simultaneous owner + Mom mix
    feedToneWindow(session, (off) => mixTonePcm16(100, 250, 320, off), 150, 7000);

    // Overlap reported -> owner remains locked and cue reflects simultaneous overlap
    expect(isVoiceprintNonOwnerActive(sid)).toBe(true);
    expect(getActiveRoomSpeaker(sid)?.isOwner).toBe(false);
    expect(getSessionActiveSpeakerCue(sid)).toContain('Multi-speaker overlap');

    // MULTI_SPEAKER_ROOM_CHANGE logs only when speakerCount actually changes (no repeats)
    const roomChangeLogs = infoSpy.mock.calls.filter((c) => c[1] === 'MULTI_SPEAKER_ROOM_CHANGE');
    const loggedCounts = roomChangeLogs.map((c) => (c[0] as { speakerCount: number }).speakerCount);
    expect(loggedCounts.length).toBeGreaterThanOrEqual(1);
    expect(new Set(loggedCounts).size).toBe(loggedCounts.length);

    detach?.();
    cleanupSessionFrontierRuntime(sid);
  });

  it('reports no overlap, keeps owner streak intact, and warns once per process when SPEAKER_MODEL_PATH is unset', async () => {
    const env = { VOICEPRINT_ROOM_ATTRIBUTION: 'on' };
    const s1 = {};
    const s2 = {};
    const sid1 = 'sess-diarizer-nomodel-1';
    const sid2 = 'sess-diarizer-nomodel-2';

    const detach1 = installRoomVoiceprintTracker(s1, sid1, 'uid-owner', env);
    const detach2 = installRoomVoiceprintTracker(s2, sid2, 'uid-owner', env);
    expect(detach1).not.toBeNull();
    expect(detach2).not.toBeNull();

    // Warning emitted exactly once across both sessions in the same process
    const unavailableWarns = warnSpy.mock.calls.filter(
      (c) => c[1] === 'MULTI_SPEAKER_DIARIZER_MODEL_UNAVAILABLE'
    );
    expect(unavailableWarns.length).toBe(1);

    mockExtractEmbedding.mockResolvedValue({
      embedding: [0.9, 0.1, 0.2],
      confidence: 0.94,
      method: 'dsp',
    });
    mockCompareEmbeddings.mockResolvedValue(0.2);

    // Even with identical audio enrolled as Mom, no false overlap resets the owner streak
    feedToneWindow(s1, (off) => makeTonePcm16(200, 320, off), 75, 0);
    const enrolled = await enrollRoomVoiceprintForSession(sid1, {
      name: 'Mom',
      relationship: 'mom',
    });
    expect(enrolled.enrolled).toBe(true);
    expect(isVoiceprintNonOwnerActive(sid1)).toBe(true);

    feedToneWindow(s1, (off) => makeTonePcm16(200, 320, off), 40, 2000);
    expect(getActiveRoomSpeaker(sid1)?.isOwner).toBe(true);
    expect(isVoiceprintNonOwnerActive(sid1)).toBe(false);
    expect(getSessionActiveSpeakerCue(sid1)).not.toContain('Multi-speaker overlap');

    detach1?.();
    detach2?.();
    cleanupSessionFrontierRuntime(sid1);
    cleanupSessionFrontierRuntime(sid2);
  });
});
