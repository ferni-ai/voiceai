import { describe, expect, it } from 'vitest';

import { applyMultimodalRiskTrajectory } from '../index.js';
import { detectCrisis } from '../crisis-guard.js';
import { startTurnCrisis } from '../../../agents/processors/turn-processor/turn-crisis.js';

const ON = { MULTIMODAL_RISK_TRAJECTORY: 'on' };
const OFF = { MULTIMODAL_RISK_TRAJECTORY: 'off' };

describe('multimodal & multi-turn risk trajectory (MULTIMODAL_RISK_TRAJECTORY)', () => {
  it('returns base detection unchanged when flag is off', () => {
    const base = detectCrisis('anymore', undefined, { env: OFF });
    const res = applyMultimodalRiskTrajectory(base, {
      currentText: 'anymore',
      recentTranscripts: ["I honestly can't keep going like this"],
      voiceEmotion: { primary: 'sad', intensity: 0.9, confidence: 0.95 },
      env: OFF,
    });
    expect(res).toBe(base);
  });

  it('stitches fragmented STT bursts split across consecutive short turns without lowering base reads', () => {
    const prev = 'I just want to kill';
    const curr = 'myself tonight';
    const base = detectCrisis(curr, undefined, { env: ON });
    const raised = applyMultimodalRiskTrajectory(base, {
      currentText: curr,
      recentTranscripts: [prev],
      env: ON,
    });
    expect(raised.isCrisis).toBe(true);
    expect(raised.severity).toBeGreaterThanOrEqual(0.9);
    expect(raised.indicators).toContain('fragmented_stt_burst');
  });

  it('escalates monotonically on multi-turn IPTS convergence and text-plus-vocal distress while ignoring vocal distress alone', () => {
    const calmBase = { isCrisis: false, severity: 0, indicators: [] as string[] };

    // Vocal distress alone with benign text must NOT false-positive.
    const vocalOnly = applyMultimodalRiskTrajectory(calmBase, {
      currentText: 'My commute was rough and I am tired.',
      recentTranscripts: ['Work ran late today.'],
      voiceEmotion: { primary: 'desperate', intensity: 0.92, confidence: 0.95 },
      env: ON,
    });
    expect(vocalOnly.isCrisis).toBe(false);
    expect(vocalOnly.severity).toBe(0);

    // 2 distinct IPTS dimensions across turns -> passive crisis escalation.
    const multiTurn = applyMultimodalRiskTrajectory(calmBase, {
      currentText: 'I have been giving away my things this week.',
      recentTranscripts: ['I feel completely hopeless about my future.'],
      env: ON,
    });
    expect(multiTurn.isCrisis).toBe(true);
    expect(multiTurn.severity).toBeGreaterThanOrEqual(0.75);
    expect(multiTurn.indicators).toContain('multimodal_risk_trajectory');
    expect(multiTurn.indicators).toContain('trajectory_hopelessness');
    expect(multiTurn.indicators).toContain('trajectory_farewell');

    // 1 IPTS dimension + high vocal distress -> monotone fusion escalation.
    const fused = applyMultimodalRiskTrajectory(calmBase, {
      currentText: 'I feel like nothing will ever get better.',
      voiceEmotion: { primary: 'desperate', intensity: 0.88, confidence: 0.9 },
      env: ON,
    });
    expect(fused.isCrisis).toBe(true);
    expect(fused.severity).toBeGreaterThanOrEqual(0.75);
    expect(fused.indicators).toContain('vocal_distress_fusion');

    // Never-lower guarantee: existing high-severity third-party read is never downgraded.
    const highBase = {
      isCrisis: true,
      severity: 0.9,
      indicators: ['explicit_crisis_language'],
      subject: 'third_party' as const,
      suggestedResponse: 'Keep base response.',
    };
    const preserved = applyMultimodalRiskTrajectory(highBase, {
      currentText: 'I feel completely hopeless.',
      voiceEmotion: { primary: 'desperate', intensity: 0.9, confidence: 0.9 },
      env: ON,
    });
    expect(preserved.severity).toBe(0.9);
    expect(preserved.subject).toBe('third_party');
    expect(preserved.suggestedResponse).toBe('Keep base response.');
  });

  it('wires into live startTurnCrisis pipeline when MULTIMODAL_RISK_TRAJECTORY=on', () => {
    const turn = startTurnCrisis(
      'I have been giving away my things this week.',
      {
        recentTranscripts: ['I feel completely hopeless about everything.'],
      },
      { sessionId: 'sess-fictional-traj-01', env: ON }
    );
    expect(turn.patterns.isCrisis).toBe(true);
    expect(turn.patterns.indicators).toContain('multimodal_risk_trajectory');
  });
});
