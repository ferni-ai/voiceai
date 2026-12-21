import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FRONTIER_REPLAY_TRACES,
  replayAcousticCallTrace,
  type AcousticReplayTrace,
} from '../call-replay-harness.js';
import { evaluateAcousticReplayCanary } from '../full-duplex-canary-gate.js';

describe('call-replay-harness', () => {
  it('passes all canonical full-duplex traces through the real production arbiters', () => {
    const results = DEFAULT_FRONTIER_REPLAY_TRACES.map((trace) => replayAcousticCallTrace(trace));
    for (const result of results) {
      expect(result.passed).toBe(true);
      expect(result.falseCutoffCount).toBe(0);
      expect(result.missedYieldCount).toBe(0);
    }

    const bargeIn = results.find((r) => r.scenario === 'assertive_floor_take_barge_in');
    expect(bargeIn?.yielded).toBe(true);
    expect(bargeIn?.yieldLatencyMs).not.toBeNull();
    expect(bargeIn?.yieldLatencyMs ?? 999).toBeLessThanOrEqual(240);

    const softBc = results.find((r) => r.scenario === 'soft_backchannel_survival');
    expect(softBc?.yielded).toBe(false);
    expect(softBc?.overlapClassifications).toContain('backchannel');

    const valleyBc = results.find((r) => r.scenario === 'breath_valley_backchannel_lock');
    expect(valleyBc?.backchannelFiredCount).toBe(1);
    expect(valleyBc?.backchannelSteppedOnCount).toBe(0);

    const sideTalk = results.find((r) => r.scenario === 'secondary_speaker_side_talk_hold');
    expect(sideTalk?.yielded).toBe(false);
    expect(sideTalk?.overlapClassifications).toContain('side_talk');
  });

  it('promotes matching candidate replay traces via evaluateAcousticReplayCanary', () => {
    const { evaluation, candidateResults } = evaluateAcousticReplayCanary(
      DEFAULT_FRONTIER_REPLAY_TRACES,
      DEFAULT_FRONTIER_REPLAY_TRACES,
      { minRuns: DEFAULT_FRONTIER_REPLAY_TRACES.length }
    );
    expect(candidateResults.every((r) => r.passed)).toBe(true);
    expect(evaluation.decision).toBe('promote');
    expect(evaluation.findings).toEqual([]);
  });

  it('rolls back when a candidate suffers a false mid-turn cutoff on a soft backchannel', () => {
    const regressedTrace: AcousticReplayTrace = {
      scenario: 'soft_backchannel_regressed_cutoff',
      expected: 'hold_backchannel',
      frames: Array.from({ length: 12 }, () => ({
        durationMs: 20,
        agentSpeaking: true,
        callerVoiced: true,
        rmsDb: -18,
        zcr: 0.2,
      })),
    };
    const { evaluation, candidateResults } = evaluateAcousticReplayCanary(
      DEFAULT_FRONTIER_REPLAY_TRACES,
      [regressedTrace]
    );
    expect(candidateResults[0]?.falseCutoffCount).toBe(1);
    expect(evaluation.decision).toBe('rollback');
    expect(evaluation.diagnosticTags).toContain('mid_turn_cutoff');
  });
});
