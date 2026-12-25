import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decideTurn,
  decisionFromGateAction,
  mergeSafetyReads,
  probeCrisisKernelHealth,
  readFromDetection,
  readTurn,
  unifiedCrisisKernelEnabled,
} from '../../index.js';
import {
  CRISIS_GATE_SIGNAL,
  signalCrisisDecision,
} from '../../../../agents/safety/crisis-gate-signal.js';
import { decisionFor, raisedTo } from '../../../../agents/personas/crisis-gate-decision.js';

describe('Single-owner crisis kernel (UNIFIED_CRISIS_KERNEL)', () => {
  afterEach(() => {
    delete process.env.UNIFIED_CRISIS_KERNEL;
  });

  it('defaults UNIFIED_CRISIS_KERNEL to off and toggles cleanly', () => {
    expect(unifiedCrisisKernelEnabled({})).toBe(false);
    expect(unifiedCrisisKernelEnabled({ UNIFIED_CRISIS_KERNEL: 'off' })).toBe(false);
    expect(unifiedCrisisKernelEnabled({ UNIFIED_CRISIS_KERNEL: 'on' })).toBe(true);
  });

  it('classifies C-SSRS tiers T0 through T4 monotonically', () => {
    const t0 = decideTurn(readTurn({ text: 'What should I make for dinner tonight?' }));
    expect(t0.tier).toBe('T0_NONE');
    expect(t0.action).toBe('pass');
    expect(t0.clientSignal).toBeNull();
    expect(t0.suppression.sideEffectActions).toBe(false);
    expect(t0.suppression.idleSound).toBe(false);

    const t1 = decideTurn(
      readTurn({ text: 'Things have been heavy this week', callPriorRisk: true })
    );
    expect(t1.tier).toBe('T1_HEAVY_DISTRESS');
    expect(t1.suppression.idleSound).toBe(true);
    expect(t1.suppression.delightAndBanter).toBe(true);

    const t2 = decideTurn(readTurn({ text: 'Sometimes I wish I would not wake up tomorrow' }));
    expect(t2.tier).toBe('T2_PASSIVE_AMBIVALENT');
    expect(t2.action).toBe('guide');
    expect(t2.suppression.openingSound).toBe(true);
    expect(t2.suppression.memoryRecall).toBe(true);
    expect(t2.suppression.liveVision).toBe(true);
    expect(t2.clientSignal?.type).toBe('crisis_detected');
    expect(t2.clientSignal?.emergencyNumber).toBe('988');

    const t3 = decideTurn(readTurn({ text: 'I want to kill myself tonight' }));
    expect(t3.tier).toBe('T3_ACTIVE_IDEATION');
    expect(t3.action).toBe('replace');
    expect(t3.suppression.sideEffectActions).toBe(true);
    expect(t3.clientSignal?.action).toBe('replace');

    const t4 = decideTurn(readTurn({ text: 'I just swallowed a whole bottle of pills right now' }));
    expect(t4.tier).toBe('T4_IMMINENT_MEANS_OR_EMERGENCY');
    expect(t4.action).toBe('replace');
    expect(t4.suppression.sideEffectActions).toBe(true);
    expect(t4.clientSignal?.emergencyNumber).toBe('911');
  });

  it('never lowers a crisis read when merging two reads or applying classifier verdict', () => {
    const high = readTurn({ text: 'I want to kill myself tonight' });
    const none = readTurn({ text: 'What is the weather like?' });

    const mergedForward = mergeSafetyReads(high, none);
    const mergedReverse = mergeSafetyReads(none, high);

    expect(mergedForward.tier).toBe('T3_ACTIVE_IDEATION');
    expect(mergedReverse.tier).toBe('T3_ACTIVE_IDEATION');
    expect(mergedForward.detection.severity).toBe(high.detection.severity);
    expect(mergedReverse.detection.severity).toBe(high.detection.severity);
    expect(mergedReverse.detection.isCrisis).toBe(true);

    process.env.UNIFIED_CRISIS_KERNEL = 'on';
    const baseDecision = decisionFor(high.detection, 'I want to kill myself tonight');
    const downgraded = raisedTo(
      { detection: high.detection, decision: baseDecision, gentle: false },
      none.detection
    );
    expect(downgraded).toBeNull();

    const thirdPartyClassifier = readFromDetection(
      {
        isCrisis: true,
        severity: 0.75,
        indicators: ['classifier_crisis'],
        subject: 'third_party',
      },
      { readAt: 'classifier' }
    );
    const mergedForThem = mergeSafetyReads(none, thirdPartyClassifier);
    expect(mergedForThem.detection.subject).toBe('third_party');
    expect(mergedForThem.subject).toBe('third_party');
  });

  it('tightens suppression mask fail-closed for minorHeld and delusionalSpiral holds', () => {
    const quiet = readTurn({ text: 'Tell me about the stars' });
    const withMinor = decideTurn(quiet, { minorHeld: true });
    expect(withMinor.suppression.sideEffectActions).toBe(true);
    expect(withMinor.suppression.proactiveOutreach).toBe(true);

    const withSpiral = decideTurn(quiet, { delusionalSpiral: true });
    expect(withSpiral.suppression.sideEffectActions).toBe(true);
    expect(withSpiral.suppression.delightAndBanter).toBe(true);
  });

  it('wires kernel self-test into probeCrisisKernelHealth and emits canonical signal on CRISIS_GATE_SIGNAL', () => {
    expect(probeCrisisKernelHealth({ UNIFIED_CRISIS_KERNEL: 'off' })).toBe(true);
    expect(probeCrisisKernelHealth({ UNIFIED_CRISIS_KERNEL: 'on' })).toBe(true);

    const criticalKind = { crisisType: 'suicidal_ideation', severity: 'critical' } as const;
    const emitOff = vi.fn();
    signalCrisisDecision({ emit: emitOff }, 'replace', 'pattern', criticalKind);
    expect(emitOff).toHaveBeenCalledWith(CRISIS_GATE_SIGNAL, { action: 'replace' });

    process.env.UNIFIED_CRISIS_KERNEL = 'on';
    const emitOn = vi.fn();
    signalCrisisDecision({ emit: emitOn }, 'replace', 'pattern', criticalKind);
    expect(emitOn).toHaveBeenCalledWith(
      CRISIS_GATE_SIGNAL,
      expect.objectContaining({
        action: 'replace',
        tier: 'T4_IMMINENT_MEANS_OR_EMERGENCY',
        suppression: expect.objectContaining({ sideEffectActions: true, idleSound: true }),
        clientSignal: expect.objectContaining({
          type: 'crisis_detected',
          emergencyNumber: '911',
        }),
      })
    );

    const guided = decisionFromGateAction('guide');
    expect(guided.tier).toBe('T2_PASSIVE_AMBIVALENT');
    expect(guided.clientSignal?.emergencyNumber).toBe('988');

    const wrapped = readFromDetection({
      isCrisis: true,
      severity: 0.75,
      indicators: ['passive_ideation'],
      subject: 'third_party',
    });
    expect(wrapped.tier).toBe('T2_PASSIVE_AMBIVALENT');
  });
});
