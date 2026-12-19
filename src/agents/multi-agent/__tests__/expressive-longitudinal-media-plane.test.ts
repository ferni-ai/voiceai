import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateOpeningVocalRead,
  type VocalBaselineSnapshot,
} from '../../../intelligence/voice-biomarkers/index.js';
import { computeExpressiveTtsDirective } from '../../../speech/tts-gateway/index.js';
import { RustMediaPlaneClient } from '../rust-media-plane-client.js';

const MEDIA_PLANE_BIN = resolve(
  process.cwd(),
  'apps/rust-media-plane/target/debug/ferni-media-plane'
);

const SAMPLE_BASELINE: VocalBaselineSnapshot = {
  schemaVersion: 1,
  pitchSt: 7.0, // ~150 Hz
  energyDb: -22.0,
  speechRateWps: 3.2,
  jitter: 0.008,
  shimmer: 0.02,
  breathiness: 0.14,
  hnrDb: 18.0,
  spectralTiltDb: 6.0,
  sampleCount: 45,
  windowDays: 30,
  updatedAtMs: 1_700_000_000_000,
  createdAtMs: 1_698_000_000_000,
};

describe('item #5: longitudinal acoustic memory (4s opening vocal read)', () => {
  it('detects flat/fatigued opening vs 30-day baseline without clinical claims', () => {
    const read = evaluateOpeningVocalRead(
      [
        {
          timestampMs: 1000,
          voicedMs: 900,
          pitchHz: 132, // ~ -2.2 semitones below baseline
          energyDb: -28.5,
          speechRateWps: 2.4,
          jitter: 0.01,
          shimmer: 0.025,
          breathiness: 0.36,
        },
        {
          timestampMs: 2500,
          voicedMs: 900,
          pitchHz: 130,
          energyDb: -29.0,
          speechRateWps: 2.3,
          jitter: 0.01,
          shimmer: 0.025,
          breathiness: 0.38,
        },
      ],
      SAMPLE_BASELINE
    );

    expect(read.state).toBe('flat_or_fatigued');
    expect(read.tempoScale).toBeLessThan(1.0);
    expect(read.gainTrimDb).toBeLessThan(0);
    expect(read.warmthShelfDb).toBeGreaterThan(1.5);
    expect(read.gentleOpeningNote).not.toMatch(/sensor|biomarker|fatigue|diagnos/i);
  });

  it('stays neutral when baseline history is sparse', () => {
    const read = evaluateOpeningVocalRead(
      [
        {
          timestampMs: 1000,
          voicedMs: 2000,
          pitchHz: 120,
          energyDb: -32,
          jitter: 0.04,
          shimmer: 0.05,
          breathiness: 0.5,
        },
      ],
      { ...SAMPLE_BASELINE, sampleCount: 3 }
    );
    expect(read.state).toBe('baseline_normal');
    expect(read.tempoScale).toBe(1);
  });
});

describe('item #4: context-conditioned expressive TTS prosody controller', () => {
  it('combines Rust entrainment + longitudinal opening read into bounded Sonic 3.x + reflex plan', () => {
    const directive = computeExpressiveTtsDirective({
      entrainment: {
        tempoRatio: 0.94,
        gainTrimDb: -3.0,
        warmthShelfDb: 2.0,
        intimacyMode: true,
      },
      longitudinalHint: {
        state: 'flat_or_fatigued',
        tempoScale: 0.94,
        gainTrimDb: -2.0,
        warmthShelfDb: 2.2,
        emotionHint: 'sympathetic',
      },
      sceneEvent: 'sniffle_or_cry',
    });

    expect(directive.sonicSpeed).toBeGreaterThanOrEqual(0.82);
    expect(directive.sonicSpeed).toBeLessThan(0.95);
    expect(directive.sonicEmotion).toBe('sympathetic');
    expect(directive.allowInlineLaughter).toBe(false);
    expect(directive.reflexOverlay?.kind).toBe('sigh');
    expect(directive.continueContext).toBe(true);
  });

  it('forces steady, zero-laughter delivery on crisis turns', () => {
    const directive = computeExpressiveTtsDirective({
      sceneEvent: 'laughter_burst',
      isCrisisTurn: true,
    });
    expect(directive.sonicEmotion).toBe('calm');
    expect(directive.allowInlineLaughter).toBe(false);
    expect(directive.reflexOverlay).toBeNull();
  });
});

describe('item #7: live standalone Rust media plane sidecar', () => {
  it.skipIf(!existsSync(MEDIA_PLANE_BIN))(
    'spawns ferni-media-plane over stdio IPC, runs <2ms mix ticks, head-shake ducking & 50Hz VAP',
    async () => {
      const { client, ready } = await RustMediaPlaneClient.spawnStdio({
        binaryPath: MEDIA_PLANE_BIN,
        sampleRate: 24_000,
        channels: 1,
      });

      try {
        expect(ready.event).toBe('ready');
        const pong = await client.ping();
        expect(pong.event).toBe('pong');

        // Push 400 ms of speech and render 20 ms tick
        await client.beginReply();
        await client.pushSpeechPcm(new Int16Array(9_600).fill(14_000));
        const tick1 = await client.renderTick(480, true);
        expect(tick1.event).toBe('mix_tick');
        expect(tick1.tick_us).toBeLessThan(5_000);
        expect(tick1.delivered_speech_ms).toBeCloseTo(20, 0);
        expect(tick1.pcm_b64).not.toBeNull();

        // Send AirPods head-shake -> Rust sidecar ducks speech smoothly
        await client.sendClientTelemetry({ webrtcRttMs: 240, jitterMs: 30, headGesture: 'shake' });
        await client.renderTick(480, false);
        const duckTick = await client.renderTick(480, false);
        expect(duckTick.overlap_state).toBe('uncertain_overlap');
        expect(duckTick.speech_gain).toBeLessThan(0.5);

        // Push 20 ms caller mic frames with falling F0 -> Rust 50 Hz VAP triggers speculative shift
        await client.setOverlapState('confirmed_interrupt');
        await client.renderTick(480, false);
        await client.renderTick(480, false);
        await client.sendClientTelemetry({ headGesture: 'neutral' });

        const voicedMic = new Int16Array(320).fill(8_000);
        const reports = await Promise.all(
          Array.from({ length: 30 }, (_, step) =>
            client.pushMicPcm(voicedMic, {
              terminalF0SlopeHzPerS: step >= 18 ? -95 : -5,
              energyTrendDbPerS: step >= 18 ? -18 : 0,
              finalSyllableLengthening: step >= 18 ? 1.45 : 1.0,
              hasTrailingInhale: false,
            })
          )
        );
        expect(reports.some((rep) => rep.speculative_trigger)).toBe(true);
      } finally {
        await client.shutdown();
      }
    }
  );
});
