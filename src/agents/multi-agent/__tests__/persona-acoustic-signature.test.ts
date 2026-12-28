import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import { createMicBargeInActuator } from '../duplex-mixer-output.js';
import {
  cleanupSessionFrontierRuntime,
  recordSessionAcousticReflexCue,
} from '../frontier-voice-runtime.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import {
  evaluateAcousticReflex,
  getPersonaAcousticSignature,
  PersonaAcousticFilter,
  personaAcousticSignatureOn,
} from '../persona-acoustic-signature.js';

function makeSine(freqHz: number, sampleRate: number, durationMs: number, amp = 8000): Int16Array {
  const n = Math.round((sampleRate * durationMs) / 1000);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.round(amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate));
  }
  return out;
}

function rms(samples: Int16Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

describe('persona acoustic signature & paralinguistic reflexes', () => {
  afterEach(() => {
    cleanupSessionFrontierRuntime('sess-sig-1');
  });

  it('is off by default and gives every canonical Ferni persona a unique acoustic rhythm', () => {
    expect(personaAcousticSignatureOn({})).toBe(false);
    expect(personaAcousticSignatureOn({ PERSONA_ACOUSTIC_SIGNATURE: 'on' })).toBe(true);

    const ferni = getPersonaAcousticSignature('ferni');
    const jordan = getPersonaAcousticSignature('jordan-taylor');
    const nayan = getPersonaAcousticSignature('nayan-patel');
    const peter = getPersonaAcousticSignature('peter-john');

    expect(jordan.turnGapBiasMs).toBeLessThan(ferni.turnGapBiasMs);
    expect(nayan.turnGapBiasMs).toBeGreaterThan(ferni.turnGapBiasMs);
    expect(jordan.presenceShelfDb).toBeGreaterThan(nayan.presenceShelfDb);
    expect(nayan.warmthShelfDb).toBeGreaterThan(jordan.warmthShelfDb);
    expect(peter.laughEmotion).toBe('curious');
    expect(jordan.laughEmotion).toBe('excited');
  });

  it('applies audible Tartter smile-EQ and warmth-EQ shelf shaping cleanly in-place', () => {
    const brightFilter = new PersonaAcousticFilter('jordan-taylor');
    const highTone = makeSine(4500, 24_000, 80);
    const baseHighRms = rms(highTone);
    brightFilter.triggerReflexBloom(1.9, 0, 2000);
    brightFilter.processInPlace(highTone, 24_000, 1);
    expect(rms(highTone)).toBeGreaterThan(baseHighRms * 1.15);

    const warmFilter = new PersonaAcousticFilter('nayan-patel');
    const lowTone = makeSine(150, 24_000, 80);
    const baseLowRms = rms(lowTone);
    warmFilter.triggerReflexBloom(0, 1.5, 2000);
    warmFilter.processInPlace(lowTone, 24_000, 1);
    expect(rms(lowTone)).toBeGreaterThan(baseLowRms * 1.15);
  });

  it('fires persona-specific laughter contagion, sigh empathy, and gasp reflexes into ChatContext', () => {
    expect(evaluateAcousticReflex('ferni', 'laughter', 0.4)).toBeNull();
    const laugh = evaluateAcousticReflex('ferni', 'laughter', 0.85);
    expect(laugh?.kind).toBe('laughter');
    expect(laugh?.presenceBoostDb).toBeGreaterThan(1.0);
    expect(laugh?.cueNote).toContain('dry wit');

    const sigh = evaluateAcousticReflex('nayan-patel', 'sigh', 0.8);
    expect(sigh?.kind).toBe('sigh');
    expect(sigh?.warmthBoostDb).toBeGreaterThan(1.0);
    expect(sigh?.speedDelta).toBeLessThan(0);

    recordSessionAcousticReflexCue('sess-sig-1', laugh?.cueNote ?? '');
    const enriched = withFrontierTurnNote(llm.ChatContext.empty(), 'sess-sig-1', {});
    expect(enriched.items).toHaveLength(1);
    const msg = enriched.items[0];
    if (msg?.type === 'message') {
      expect(msg.textContent ?? '').toContain('Acoustic reflex:');
      expect(msg.textContent ?? '').toContain('dry wit');
    }
    // One-shot consumption: never repeats on the next turn
    expect(withFrontierTurnNote(llm.ChatContext.empty(), 'sess-sig-1', {}).items).toHaveLength(0);
  });

  it('survives 520 ms uh-huh backchannels while bridging 180 ms consonant gaps to cut real interrupts at ~600 ms', () => {
    const plane = createHumanAudioPlane({
      env: { DUPLEX_AUDIO_MIXER: 'on' },
      sessionId: 'sess-sig-1',
    });
    if (!plane) throw new Error('expected plane');
    const interrupt = vi.fn();
    const session = {
      agentState: 'speaking',
      interrupt,
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
    };
    const actuator = createMicBargeInActuator(session, plane, 'sess-sig-1');

    // 520 ms "Uh-huh." backchannel -> ducks but NEVER interrupts
    for (let t = 0; t < 520; t += 20) {
      expect(
        actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.95,
          rmsDb: -18,
          hasVoiceActivity: true,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: t,
        })
      ).not.toBe('interrupted');
    }
    // 320 ms silence after backchannel -> resets cleanly
    for (let t = 520; t < 840; t += 20) {
      actuator.onMicFrame({
        frameDurationMs: 20,
        pGenuine: 1.0,
        rmsDb: -80,
        hasVoiceActivity: false,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: t,
      });
    }
    expect(interrupt).not.toHaveBeenCalled();

    // Real interrupt: 300 ms "Wait," + 180 ms comma gap + 300 ms "sorry, hold on" -> yields at 600 ms active!
    let yielded = false;
    for (let t = 1000; t < 1780; t += 20) {
      const inCommaGap = t >= 1300 && t < 1480;
      const st = actuator.onMicFrame({
        frameDurationMs: 20,
        pGenuine: 0.95,
        rmsDb: inCommaGap ? -70 : -17,
        hasVoiceActivity: !inCommaGap,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: t,
      });
      if (st === 'interrupted') yielded = true;
    }
    expect(yielded).toBe(true);
    expect(interrupt).toHaveBeenCalledTimes(1);
  });
});
