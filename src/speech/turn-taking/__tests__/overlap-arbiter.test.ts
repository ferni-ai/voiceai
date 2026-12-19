import { beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => ({
  info: [] as Array<{ module: string; fields: unknown; msg: unknown }>,
  warn: [] as Array<{ module: string; fields: unknown; msg: unknown }>,
}));

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (opts?: { module?: string } | string) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    return {
      debug: vi.fn(),
      info: vi.fn((fields: unknown, msg?: unknown) => {
        logCalls.info.push({ module: mod, fields, msg });
      }),
      warn: vi.fn((fields: unknown, msg?: unknown) => {
        logCalls.warn.push({ module: mod, fields, msg });
      }),
      error: vi.fn(),
    };
  },
}));

import { createBargeInFastPath } from '../../../agents/multi-agent/barge-in-fastpath.js';
import { interruptionOverrides } from '../../../agents/multi-agent/interruption-config.js';
import { classifyOverlap, fullDuplexOverlapArbiterOn } from '../overlap-arbiter.js';

describe('Full-Duplex 4-Class Overlap Arbiter (FULL_DUPLEX_OVERLAP_ARBITER)', () => {
  beforeEach(() => {
    logCalls.info.length = 0;
    logCalls.warn.length = 0;
  });

  it('is off by default and keeps interruptionOverrides byte-identical when off', () => {
    const offEnv = {};
    expect(fullDuplexOverlapArbiterOn(offEnv)).toBe(false);
    expect(interruptionOverrides(offEnv)).toEqual({ mode: 'adaptive', minWords: 0 });

    const onEnv = { FULL_DUPLEX_OVERLAP_ARBITER: 'on' };
    expect(fullDuplexOverlapArbiterOn(onEnv)).toBe(true);
    expect(interruptionOverrides(onEnv)).toEqual({
      mode: 'adaptive',
      minWords: 0,
      falseInterruptionTimeout: 1000,
      resumeFalseInterruption: true,
    });
  });

  it('classifies backchannels ("uh-huh", "mm-hmm", "yeah") and holds the floor', () => {
    for (const phrase of ['uh-huh', 'mm-hmm', 'yeah', 'right', 'got it', 'okay sure']) {
      const verdict = classifyOverlap({
        transcript: phrase,
        agentSpokenText: 'We can review your Thursday schedule right after lunch.',
        overlapDurationMs: 280,
        vadSpeechProb: 0.88,
        snrDb: 18,
        primarySpeakerScore: 0.9,
        sessionId: 'sess-bc',
      });
      expect(verdict.classification).toBe('backchannel');
      expect(verdict.action).toBe('hold_floor');
      expect(verdict.shouldInterrupt).toBe(false);
    }
  });

  it('classifies spouse side-talk and off-axis speakers and holds the floor', () => {
    const spouseAside = classifyOverlap({
      transcript: 'Honey, can you grab Biscuit from the yard?',
      agentSpokenText: 'Let us walk through the evening plan together.',
      overlapDurationMs: 900,
      primarySpeakerScore: 0.82,
      sessionId: 'sess-side-1',
    });
    expect(spouseAside.classification).toBe('side_talk');
    expect(spouseAside.shouldInterrupt).toBe(false);

    const secondaryVoice = classifyOverlap({
      transcript: 'Did you see where my keys went?',
      agentSpokenText: 'Let us walk through the evening plan together.',
      overlapDurationMs: 800,
      isSecondarySpeaker: true,
      primarySpeakerScore: 0.31,
      spatialAngleDeg: 68,
      sessionId: 'sess-side-2',
    });
    expect(secondaryVoice.classification).toBe('side_talk');
    expect(secondaryVoice.action).toBe('hold_floor');
    expect(secondaryVoice.shouldInterrupt).toBe(false);
  });

  it('classifies ambient noise, coughs, and speakerphone echo as background_noise', () => {
    const cough = classifyOverlap({
      transcript: '[cough]',
      agentSpokenText: 'Take a slow breath before starting.',
      overlapDurationMs: 220,
      sessionId: 'sess-noise-1',
    });
    expect(cough.classification).toBe('background_noise');
    expect(cough.shouldInterrupt).toBe(false);

    const echo = classifyOverlap({
      transcript: 'take a slow breath before starting',
      agentSpokenText: 'Take a slow breath before starting.',
      overlapDurationMs: 600,
      sessionId: 'sess-noise-2',
    });
    expect(echo.classification).toBe('background_noise');
    expect(echo.shouldInterrupt).toBe(false);

    const lowVad = classifyOverlap({
      transcript: 'hm',
      agentSpokenText: 'Take a slow breath before starting.',
      overlapDurationMs: 180,
      vadSpeechProb: 0.25,
      snrDb: 1,
      sessionId: 'sess-noise-3',
    });
    expect(lowVad.classification).toBe('background_noise');
    expect(lowVad.shouldInterrupt).toBe(false);
  });

  it('yields <150ms on genuine primary-caller barge-in', () => {
    const verdict = classifyOverlap({
      transcript: 'Wait, actually let us move that to Friday.',
      agentSpokenText: 'I have your Thursday afternoon open.',
      overlapDurationMs: 310,
      elapsedSinceOnsetMs: 95,
      vadSpeechProb: 0.94,
      snrDb: 20,
      primarySpeakerScore: 0.93,
      sessionId: 'sess-int',
    });
    expect(verdict.classification).toBe('genuine_interrupt');
    expect(verdict.action).toBe('yield_floor');
    expect(verdict.shouldInterrupt).toBe(true);
    expect(verdict.targetYieldMs).toBeLessThan(150);
  });

  it('achieves >= 95% floor-hold resume rate across non-interrupt benchmark cases', () => {
    const cases = [
      { transcript: 'uh-huh', overlapDurationMs: 240 },
      { transcript: 'mm-hmm', overlapDurationMs: 260 },
      { transcript: 'yeah', overlapDurationMs: 210 },
      { transcript: 'right', overlapDurationMs: 230 },
      { transcript: 'okay', overlapDurationMs: 200 },
      { transcript: 'got it', overlapDurationMs: 250 },
      { transcript: 'i see', overlapDurationMs: 220 },
      { transcript: 'aha', overlapDurationMs: 190 },
      { transcript: 'sure', overlapDurationMs: 200 },
      { transcript: 'totally', overlapDurationMs: 270 },
      { transcript: 'Honey, close the door please', overlapDurationMs: 650 },
      { transcript: 'One sec, I am on a call', overlapDurationMs: 700 },
      { transcript: 'Can you grab the mail', overlapDurationMs: 580, isSecondarySpeaker: true },
      { transcript: 'Dinner is ready', overlapDurationMs: 520, primarySpeakerScore: 0.3 },
      { transcript: 'Where is Biscuit', overlapDurationMs: 500, spatialAngleDeg: 70 },
      { transcript: '[cough]', overlapDurationMs: 180 },
      { transcript: '[noise]', overlapDurationMs: 140 },
      { transcript: '', overlapDurationMs: 150, vadSpeechProb: 0.3 },
      { transcript: 'let us check your morning routine', overlapDurationMs: 500 },
      { transcript: 'hmm', overlapDurationMs: 220, snrDb: 2 },
    ];

    let held = 0;
    for (const c of cases) {
      const verdict = classifyOverlap({
        agentSpokenText: 'Let us check your morning routine together.',
        ...c,
      });
      if (!verdict.shouldInterrupt && verdict.action === 'hold_floor') held += 1;
    }
    expect(held / cases.length).toBeGreaterThanOrEqual(0.95);
  });

  it('wires into createBargeInFastPath to hold on backchannel and yield on genuine barge-in', () => {
    const interrupt = vi.fn(() => true);
    const fastPath = createBargeInFastPath({
      interrupt,
      classifyOverlap,
      unlabel: (t) => t,
    });

    fastPath.onAgentState({ newState: 'speaking' });
    fastPath.onSpokenText('Let us plan your Tuesday afternoon.');
    fastPath.onTranscript({ transcript: 'uh-huh' });
    fastPath.onTranscript({ transcript: 'Honey, can you grab Biscuit?' });
    expect(interrupt).not.toHaveBeenCalled();

    fastPath.onTranscript({ transcript: 'Wait, actually switch to Wednesday.' });
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('logs structured arbiter metrics with >= 1 hit and zero PII leakage', () => {
    const piiTokens = ['Sam Rivera', '555-0142', 'sam@example.com', 'Mia', 'Biscuit'];
    classifyOverlap({
      transcript: 'Wait, Sam Rivera needs Mia at 555-0142 and sam@example.com for Biscuit',
      agentSpokenText: 'Checking Sam Rivera notes for Mia.',
      overlapDurationMs: 420,
      sessionId: 'sess-pii-arbiter',
    });

    const arbiterLogs = [...logCalls.info, ...logCalls.warn].filter(
      (entry) => entry.module === 'OverlapArbiter'
    );
    expect(arbiterLogs.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(arbiterLogs);
    for (const token of piiTokens) {
      expect(serialized).not.toContain(token);
    }
  });

  it('fuses live acoustic onset cues (vadSpeechProb, snrDb, onsetDurationMs, modelInterruptProb) to yield <120ms pre-STT', () => {
    const fastOnset = classifyOverlap({
      transcript: '',
      agentSpokenText: 'Let us walk through Thursday morning together.',
      overlapDurationMs: 100,
      onsetDurationMs: 95,
      vadSpeechProb: 0.93,
      snrDb: 18,
      modelInterruptProb: 0.84,
      elapsedSinceOnsetMs: 95,
      sessionId: 'sess-acoustic-fast',
    });
    expect(fastOnset.classification).toBe('genuine_interrupt');
    expect(fastOnset.action).toBe('yield_floor');
    expect(fastOnset.shouldInterrupt).toBe(true);
    expect(fastOnset.targetYieldMs).toBeLessThan(120);
    expect(fastOnset.reason).toBe('high_confidence_acoustic_onset');

    const lowProbBackchannel = classifyOverlap({
      transcript: '',
      agentSpokenText: 'Let us walk through Thursday morning together.',
      overlapDurationMs: 320,
      onsetDurationMs: 320,
      vadSpeechProb: 0.82,
      snrDb: 10,
      modelInterruptProb: 0.34,
      sessionId: 'sess-acoustic-bc',
    });
    expect(lowProbBackchannel.classification).toBe('backchannel');
    expect(lowProbBackchannel.action).toBe('hold_floor');
    expect(lowProbBackchannel.shouldInterrupt).toBe(false);
    expect(lowProbBackchannel.reason).toBe('low_model_interrupt_prob');

    const lowSnrImpulse = classifyOverlap({
      transcript: '',
      agentSpokenText: 'Let us walk through Thursday morning together.',
      overlapDurationMs: 120,
      onsetDurationMs: 120,
      vadSpeechProb: 0.42,
      snrDb: 1.5,
      modelInterruptProb: 0.88,
      sessionId: 'sess-acoustic-noise',
    });
    expect(lowSnrImpulse.classification).toBe('background_noise');
    expect(lowSnrImpulse.shouldInterrupt).toBe(false);
  });
});
