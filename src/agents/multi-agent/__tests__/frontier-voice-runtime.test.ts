import { execFileSync } from 'node:child_process';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { AudioFrame } from '@livekit/rtc-node';
import type { llm } from '@livekit/agents';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildSessionAudioDirectPart,
  cleanupSessionFrontierRuntime,
  consumeOpeningGentleNote,
  getSessionMediaPlaneClient,
  maybeStartSessionMediaPlane,
  recordOpeningVocalObservation,
  resolveSessionExpressiveDirective,
} from '../frontier-voice-runtime.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';

const MEDIA_PLANE_BIN = resolve(
  process.cwd(),
  'apps/rust-media-plane/target/debug/ferni-media-plane'
);

const ALL_FRONTIER_ENV: Record<string, string> = {
  RUST_SUBBAND_AEC: 'on',
  DUPLEX_AUDIO_MIXER: 'on',
  RUST_ACOUSTIC_EOT: 'on',
  VOCAL_ENTRAINMENT: 'on',
  AIRPODS_HEAD_MOTION: 'on',
  AUDIO_DIRECT_TURN: 'on',
  RUST_VAP_PROJECTION: 'on',
  EXPRESSIVE_TTS_PROSODY: 'on',
  LONGITUDINAL_ACOUSTIC_MEMORY: 'on',
  RUST_MEDIA_PLANE: 'on',
};

function makeFakeFrame(samples: Int16Array, sampleRate = 16_000): AudioFrame {
  return {
    data: samples,
    sampleRate,
    channels: 1,
    samplesPerChannel: samples.length,
  } as unknown as AudioFrame;
}

describe('frontier voice live-loop runtime wiring', () => {
  afterEach(() => {
    cleanupSessionFrontierRuntime('sess-frontier-1');
    cleanupSessionFrontierRuntime('sess-frontier-mp');
  });

  it('wires Turn-1 longitudinal baseline -> one-shot developer note -> expressive TTS directive -> Audio-Direct WAV', () => {
    const plane = createHumanAudioPlane({ env: ALL_FRONTIER_ENV, sessionId: 'sess-frontier-1' });
    expect(plane).not.toBeNull();
    if (!plane) throw new Error('expected plane');

    // Feed 1 second of 16 kHz audio into the unified plane
    const tone = new Int16Array(16_000);
    for (let i = 0; i < tone.length; i++) {
      tone[i] = Math.round(Math.sin((2 * Math.PI * 165 * i) / 16_000) * 6000);
    }
    plane.ingestMicFrame(makeFakeFrame(tone), 1000, 0);

    const baseline = {
      schemaVersion: 1 as const,
      pitchSt: 12.0,
      energyDb: -18.0,
      breathiness: 0.2,
      jitter: 0.008,
      shimmer: 0.03,
      hnrDb: 18,
      spectralTiltDb: -6,
      speechRateWps: 2.8,
      sampleCount: 40,
      windowDays: 30,
      createdAtMs: Date.now() - 86_400_000 * 14,
      updatedAtMs: Date.now() - 86_400_000,
    };

    const read = recordOpeningVocalObservation(
      'sess-frontier-1',
      {
        timestampMs: Date.now(),
        voicedMs: 2500,
        pitchHz: 155,
        energyDb: -24.5,
        breathiness: 0.42,
        jitter: 0.01,
        shimmer: 0.04,
        hnrDb: 14,
        speechRateWps: 2.1,
      },
      baseline,
      ALL_FRONTIER_ENV
    );
    expect(read?.state).toBe('flat_or_fatigued');

    // withFrontierTurnNote attaches the gentle non-clinical Turn-1 register note once
    const added: Array<{ role: string; content: string }> = [];
    const fakeCtx = {
      items: [],
      copy() {
        return {
          items: [],
          addMessage(msg: { role: string; content: string }) {
            added.push(msg);
          },
        };
      },
    } as unknown as llm.ChatContext;

    withFrontierTurnNote(fakeCtx, 'sess-frontier-1', ALL_FRONTIER_ENV);
    expect(added).toHaveLength(1);
    expect(added[0]?.role).toBe('developer');
    expect(added[0]?.content).toContain('unhurried');
    expect(added[0]?.content.toLowerCase()).not.toContain('sensor');
    // Second call is a no-op (consumed once)
    expect(consumeOpeningGentleNote('sess-frontier-1', ALL_FRONTIER_ENV)).toBeNull();

    // Expressive TTS directive fuses longitudinal fatigue + entrainment
    const directive = resolveSessionExpressiveDirective('sess-frontier-1', plane, {
      env: ALL_FRONTIER_ENV,
    });
    expect(directive?.sonicEmotion).toBe('sympathetic');
    expect(directive?.sonicSpeed).toBeLessThan(1.0);
    expect(directive?.warmthShelfDb).toBeGreaterThan(1.0);

    // Audio-Direct WAV selectively attaches on tone-ambiguous transcript
    const wavPart = buildSessionAudioDirectPart(plane, { transcript: 'fine.' });
    expect(wavPart?.inlineData.mimeType).toBe('audio/wav');
    expect(wavPart?.inlineData.data.length).toBeGreaterThan(60);
  });

  it('spawns and cleans up the live ferni-media-plane sidecar with LiveKit bridge handshake', async () => {
    if (!existsSync(MEDIA_PLANE_BIN)) return;
    const client = await maybeStartSessionMediaPlane('sess-frontier-mp', {
      RUST_MEDIA_PLANE: 'on',
      RUST_MEDIA_PLANE_BIN: MEDIA_PLANE_BIN,
    });
    expect(client).not.toBeNull();
    if (!client) throw new Error('expected client');
    expect(getSessionMediaPlaneClient('sess-frontier-mp')).toBe(client);

    const status = await client.connectLiveKit('wss://dev.livekit.cloud', 'test-room', 'ferni');
    expect(status.event).toBe('live_kit_status');
    if (status.event === 'live_kit_status') {
      expect(status.room).toBe('test-room');
      expect(status.transport).toBe('ipc_bridge');
    }

    cleanupSessionFrontierRuntime('sess-frontier-mp');
    expect(getSessionMediaPlaneClient('sess-frontier-mp')).toBeNull();
  });

  it('includes TurnBench temporalPhysics in scripts/voice-eval/score.mjs output', () => {
    const tmp = join(tmpdir(), `ferni-score-test-${Date.now()}.json`);
    const fixture = {
      meta: { uid: 'eval-test' },
      userSpeech: [[1000, 3000]],
      tracks: [{ name: 'agent', voice: [[3220, 4800]] }],
      events: [{ who: 'agent', t: 3220, text: 'Yeah totally, that makes sense.' }],
      results: [
        { userEndedAt: 3000, replyDelayMs: 220 },
        { mode: 'interrupt', agentTalking: true, stopped: true, stopLatencyMs: 110 },
        { mode: 'backchannel', agentTalking: true, stopped: false, stopLatencyMs: 0 },
      ],
    };
    writeFileSync(tmp, JSON.stringify(fixture), 'utf8');
    try {
      const out = execFileSync(
        process.execPath,
        [resolve(process.cwd(), 'scripts/voice-eval/score.mjs'), tmp],
        { encoding: 'utf8', env: { ...process.env, HUMAN_TARGETS: '/nonexistent-targets.json' } }
      );
      const parsed = JSON.parse(out) as {
        temporalPhysics?: {
          compositeScore?: number;
          turnTiming?: { medianGapMs?: number };
          duplexBargeIn?: { medianYieldMs?: number; backchannelSurvivalRate?: number };
        };
      };
      expect(parsed.temporalPhysics?.compositeScore).toBeGreaterThanOrEqual(90);
      expect(parsed.temporalPhysics?.turnTiming?.medianGapMs).toBe(220);
      expect(parsed.temporalPhysics?.duplexBargeIn?.medianYieldMs).toBe(110);
      expect(parsed.temporalPhysics?.duplexBargeIn?.backchannelSurvivalRate).toBe(1);
    } finally {
      unlinkSync(tmp);
    }
  });
});
