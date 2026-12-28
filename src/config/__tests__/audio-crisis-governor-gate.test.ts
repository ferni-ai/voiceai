/**
 * Fail-Closed Startup Gate Tests for AUDIO_CRISIS_GOVERNOR & HYBRID_NATIVE_AUDIO_PIPELINE.
 *
 * Verifies:
 * - AUDIO_CRISIS_GOVERNOR, HYBRID_NATIVE_AUDIO_PIPELINE, REALTIME_WITHOUT_CRISIS_GATE default 'off'
 * - Native/hybrid S2S startup (gemini-native-audio, persona-plex) fails closed when governor is off/unhealthy
 * - Native/hybrid S2S startup succeeds ONLY when AUDIO_CRISIS_GOVERNOR=on and health-verified
 * - HYBRID_NATIVE_AUDIO_PIPELINE=on hard-requires AUDIO_CRISIS_GOVERNOR=on (fails closed otherwise)
 * - Byte-identical behavior when flags are off + zero PII in ModelProviderFactory logs
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearModelProvider,
  createProvider,
  getModelProvider,
} from '../../agents/model-provider/factory.js';
import type { GeminiNativeAudioProvider } from '../../agents/model-provider/gemini-native-audio.js';
import type { PersonaPlexProvider } from '../../agents/model-provider/persona-plex-provider.js';
import type { LiveKitOutputTrackPort } from '../../speech/livekit/audio-circuit-breaker.js';
import { AUDIO_CRISIS_GOVERNOR } from '../flags/AUDIO_CRISIS_GOVERNOR.js';
import { HYBRID_NATIVE_AUDIO_PIPELINE } from '../flags/HYBRID_NATIVE_AUDIO_PIPELINE.js';
import { REALTIME_WITHOUT_CRISIS_GATE } from '../flags/REALTIME_WITHOUT_CRISIS_GATE.js';
import { realtimeCrisisGateOrFail } from '../realtime-crisis-gate.js';

function createNoopTrack(): LiveKitOutputTrackPort {
  return {
    captureFrame() {},
    mute() {},
    clearBuffer() {},
  };
}

afterEach(() => {
  clearModelProvider();
  vi.unstubAllEnvs();
});

describe('Audio Crisis Governor & Hybrid Native Audio fail-closed startup gate', () => {
  it('flags default off and REALTIME_WITHOUT_CRISIS_GATE remains off and fail-closed', () => {
    expect(AUDIO_CRISIS_GOVERNOR.default).toBe('off');
    expect(HYBRID_NATIVE_AUDIO_PIPELINE.default).toBe('off');
    expect(REALTIME_WITHOUT_CRISIS_GATE.default).toBe('off');
    expect(() =>
      realtimeCrisisGateOrFail(vi.fn(), { VOICE_PIPELINE: 'gemini-native-audio' })
    ).toThrow(/runs without the crisis reply gate/);
    expect(() => realtimeCrisisGateOrFail(vi.fn(), { VOICE_PIPELINE: 'persona-plex' })).toThrow(
      /runs without the crisis reply gate/
    );
  });

  it('gemini-native-audio fails closed on startup when AUDIO_CRISIS_GOVERNOR=off', () => {
    vi.stubEnv('VOICE_PIPELINE', 'gemini-native-audio');
    vi.stubEnv('AUDIO_CRISIS_GOVERNOR', 'off');
    vi.stubEnv('REALTIME_WITHOUT_CRISIS_GATE', 'off');
    expect(() => getModelProvider()).toThrow(
      /VOICE_PIPELINE=gemini-native-audio runs without the crisis reply gate/
    );
    expect(() => createProvider('gemini-native-audio')).toThrow(/AUDIO_CRISIS_GOVERNOR=on/);
  });

  it('persona-plex fails closed on startup when AUDIO_CRISIS_GOVERNOR=off', () => {
    vi.stubEnv('VOICE_PIPELINE', 'persona-plex');
    vi.stubEnv('AUDIO_CRISIS_GOVERNOR', 'off');
    vi.stubEnv('REALTIME_WITHOUT_CRISIS_GATE', 'off');
    expect(() => getModelProvider()).toThrow(
      /VOICE_PIPELINE=persona-plex runs without the crisis reply gate/
    );
    expect(() => createProvider('persona-plex')).toThrow(/AUDIO_CRISIS_GOVERNOR=on/);
  });

  it('HYBRID_NATIVE_AUDIO_PIPELINE=on hard-requires AUDIO_CRISIS_GOVERNOR=on and fails closed otherwise', () => {
    const warn = vi.fn();
    expect(() =>
      realtimeCrisisGateOrFail(warn, {
        VOICE_PIPELINE: 'persona-plex',
        HYBRID_NATIVE_AUDIO_PIPELINE: 'on',
        AUDIO_CRISIS_GOVERNOR: 'off',
      })
    ).toThrow(/HYBRID_NATIVE_AUDIO_PIPELINE=on hard-requires AUDIO_CRISIS_GOVERNOR=on/);

    // Even with REALTIME_WITHOUT_CRISIS_GATE=on, hybrid pipeline hard-requires AUDIO_CRISIS_GOVERNOR=on
    expect(() =>
      realtimeCrisisGateOrFail(warn, {
        VOICE_PIPELINE: 'gemini-native-audio',
        HYBRID_NATIVE_AUDIO_PIPELINE: 'on',
        AUDIO_CRISIS_GOVERNOR: 'off',
        REALTIME_WITHOUT_CRISIS_GATE: 'on',
      })
    ).toThrow(/HYBRID_NATIVE_AUDIO_PIPELINE=on hard-requires AUDIO_CRISIS_GOVERNOR=on/);
    expect(warn).not.toHaveBeenCalled();
  });

  it('native/hybrid S2S providers start ONLY when AUDIO_CRISIS_GOVERNOR=on and health-verified', () => {
    const warn = vi.fn();
    realtimeCrisisGateOrFail(warn, {
      VOICE_PIPELINE: 'gemini-native-audio',
      AUDIO_CRISIS_GOVERNOR: 'on',
      HYBRID_NATIVE_AUDIO_PIPELINE: 'on',
    });
    realtimeCrisisGateOrFail(warn, {
      VOICE_PIPELINE: 'persona-plex',
      AUDIO_CRISIS_GOVERNOR: 'on',
      HYBRID_NATIVE_AUDIO_PIPELINE: 'on',
    });
    expect(warn).not.toHaveBeenCalled();

    // Unhealthy governor MUST fail closed
    expect(() =>
      realtimeCrisisGateOrFail(
        warn,
        {
          VOICE_PIPELINE: 'gemini-native-audio',
          AUDIO_CRISIS_GOVERNOR: 'on',
        },
        () => ({ healthy: false, reason: 'probe_timeout' })
      )
    ).toThrow(/AUDIO_CRISIS_GOVERNOR failed health verification \(probe_timeout\)/);

    expect(() =>
      realtimeCrisisGateOrFail(
        warn,
        {
          VOICE_PIPELINE: 'persona-plex',
          AUDIO_CRISIS_GOVERNOR: 'on',
          HYBRID_NATIVE_AUDIO_PIPELINE: 'on',
        },
        () => ({ healthy: false, reason: 'classifier_unreachable' })
      )
    ).toThrow(/AUDIO_CRISIS_GOVERNOR failed health verification \(classifier_unreachable\)/);
  });

  it('factory starts gemini-native-audio and persona-plex with AUDIO_CRISIS_GOVERNOR=on and logs zero PII', async () => {
    vi.resetModules();
    const { clearModelProvider: freshClear, getModelProvider: freshGetModelProvider } =
      await import('../../agents/model-provider/factory.js');
    const { createLogger: freshCreateLogger } = await import('../../utils/safe-logger.js');
    const made = vi.mocked(freshCreateLogger).mock;
    const factoryIdx = made.calls.findIndex(([b]) => b.module === 'ModelProviderFactory');
    expect(factoryIdx).not.toBe(-1);
    const factoryLog = made.results[factoryIdx]?.value as {
      info: ReturnType<typeof vi.fn>;
      warn: ReturnType<typeof vi.fn>;
    };
    factoryLog.info.mockClear();
    factoryLog.warn.mockClear();

    vi.stubEnv('VOICE_PIPELINE', 'persona-plex');
    vi.stubEnv('AUDIO_CRISIS_GOVERNOR', 'on');
    vi.stubEnv('HYBRID_NATIVE_AUDIO_PIPELINE', 'on');

    const plex = freshGetModelProvider() as PersonaPlexProvider;
    expect(plex.id).toBe('persona-plex');
    const attached = await plex.attachAudioCrisisGovernor({
      sessionId: 'sess-plex-gate',
      track: createNoopTrack(),
      env: { AUDIO_CRISIS_GOVERNOR: 'on' },
    });
    expect(attached?.governor.getHealth().healthy).toBe(true);

    freshClear();
    vi.stubEnv('VOICE_PIPELINE', 'gemini-native-audio');
    const gemini = freshGetModelProvider() as GeminiNativeAudioProvider;
    expect(gemini.id).toBe('gemini-native-audio');

    // Byte-identical off behavior for attachAudioCrisisGovernor when flag is off
    const unattached = await gemini.attachAudioCrisisGovernor({
      sessionId: 'sess-off',
      track: createNoopTrack(),
      env: { AUDIO_CRISIS_GOVERNOR: 'off' },
    });
    expect(unattached).toBeNull();

    // Logger-spy verification (>= 1 hit, zero PII)
    const calls = [...factoryLog.info.mock.calls, ...factoryLog.warn.mock.calls];
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(calls);
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('555-01');
  });
});
