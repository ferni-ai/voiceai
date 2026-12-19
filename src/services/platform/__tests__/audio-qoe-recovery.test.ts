import { describe, expect, it } from 'vitest';
import { evaluateAudioQoeRecovery, type LiveAudioQoeSnapshot } from '../audio-qoe-recovery.js';

describe('evaluateAudioQoeRecovery', () => {
  it('keeps standard full-rate speech and tight VAD on healthy calls', () => {
    const snapshot: LiveAudioQoeSnapshot = {
      callId: 'call-healthy',
      utmosScore: 4.5,
      rtpJitterMs: 8,
      packetLossPct: 0.1,
      concealedAudioRatio: 0.005,
      roundTripTimeMs: 90,
      consecutiveDegradedTurns: 0,
    };

    const directive = evaluateAudioQoeRecovery(snapshot);
    expect(directive.tier).toBe('excellent');
    expect(directive.targetSpeechRate).toBe(1.0);
    expect(directive.vadHoldWindowMs).toBe(300);
    expect(directive.useCompactVoiceCodec).toBe(false);
    expect(directive.fallbackToStandardTts).toBe(false);
    expect(directive.reasonCodes).toEqual([]);
  });

  it('switches to compact codec and widened VAD hold window under moderate degradation', () => {
    const snapshot: LiveAudioQoeSnapshot = {
      callId: 'call-degraded',
      utmosScore: 3.55,
      rtpJitterMs: 40,
      packetLossPct: 2.5,
      concealedAudioRatio: 0.05,
      roundTripTimeMs: 220,
      consecutiveDegradedTurns: 1,
    };

    const directive = evaluateAudioQoeRecovery(snapshot);
    expect(directive.tier).toBe('degraded');
    expect(directive.useCompactVoiceCodec).toBe(true);
    expect(directive.fallbackToStandardTts).toBe(false);
    expect(directive.vadHoldWindowMs).toBe(460);
    expect(directive.shouldEmitCheckInPrompt).toBe(false);
    expect(directive.reasonCodes).toContain('HIGH_PACKET_LOSS');
  });

  it('triggers fallback TTS, slow concise turns, and caller check-in on persistent critical QoE', () => {
    const snapshot: LiveAudioQoeSnapshot = {
      callId: 'call-critical',
      utmosScore: 2.4,
      rtpJitterMs: 110,
      packetLossPct: 8.5,
      concealedAudioRatio: 0.25,
      roundTripTimeMs: 480,
      consecutiveDegradedTurns: 2,
    };

    const directive = evaluateAudioQoeRecovery(snapshot);
    expect(directive.tier).toBe('critical');
    expect(directive.targetSpeechRate).toBe(0.88);
    expect(directive.vadHoldWindowMs).toBe(600);
    expect(directive.maxUtteranceWords).toBe(18);
    expect(directive.fallbackToStandardTts).toBe(true);
    expect(directive.shouldEmitCheckInPrompt).toBe(true);
    expect(directive.reasonCodes).toContain('CRITICAL_LOW_MOS');
    expect(directive.reasonCodes).toContain('CRITICAL_PACKET_LOSS');
  });
});
