/**
 * SOTA CI/CD Intelligence Unit & Integration Tests:
 * 1. `voice-telemetry-gate.mjs`: blocks active `LOOP_STALL`, Vertex explicit cache busts,
 *    false-start captions, markup leaks, and latency regressions; passes clean v10 telemetry.
 * 2. `triage-failure.mjs`: deterministically separates retryable infra flakes from blocking
 *    voice/code regressions.
 * 3. `flag-promoter.mjs`: enforces progressive cohort soak/promotion and instant kill-switch
 *    rollback on crisis miss, SLO burn, or telemetry/release failure.
 */

import { describe, expect, it } from 'vitest';
import { evaluateFlagPromotion } from '../flag-promoter.mjs';
import { formatTriageMarkdown, triageFailureLog } from '../triage-failure.mjs';
import { evaluateVoiceTelemetryGate, formatTelemetryMarkdown } from '../voice-telemetry-gate.mjs';

describe('SOTA CI/CD Voice Telemetry Gate, Triage & Progressive Flag Promoter', () => {
  it('blocks v9-style active LOOP_STALL + Turn-4 Vertex cache bust + false starts, and passes clean v10 telemetry', () => {
    const badLog = [
      JSON.stringify({ msg: 'LOOP_STALL', agentState: 'thinking', ms: 275, sinceStartMs: 17826 }),
      JSON.stringify({
        msg: 'TURN_RECEIPT',
        turn: 4,
        explicitCache: { outcome: 'miss_creating', cacheHitRatio: 0 },
      }),
    ].join('\n');

    const badRes = evaluateVoiceTelemetryGate({
      score: { falseStartCaptions: 1, markupInCaptions: 0, replyDelayMs: { p50: 2400 } },
      baselineScore: { replyDelayMs: { p50: 1900 } },
      workerLog: badLog,
    });
    expect(badRes.ok).toBe(false);
    expect(badRes.failures.length).toBe(4);
    expect(formatTelemetryMarkdown(badRes)).toContain('Voice Telemetry Gate: **FAIL**');

    const goodLog = [
      JSON.stringify({
        msg: 'SMART_TURN_EOT_DECISION',
        source: 'onnx_acoustic_eot',
        probability: 0.87,
      }),
      JSON.stringify({
        msg: 'TURN_RECEIPT',
        turn: 2,
        explicitCache: { outcome: 'hit', cacheHitRatio: 0.821 },
      }),
      JSON.stringify({
        msg: 'TURN_RECEIPT',
        turn: 3,
        explicitCache: { outcome: 'hit', cacheHitRatio: 0.791 },
      }),
    ].join('\n');

    const goodRes = evaluateVoiceTelemetryGate({
      score: {
        falseStartCaptions: 0,
        markupInCaptions: 0,
        replyDelayMs: { p50: 1715 },
        temporalPhysics: { compositeScore: 55 },
      },
      baselineScore: { replyDelayMs: { p50: 1968 } },
      workerLog: goodLog,
    });
    expect(goodRes.ok).toBe(true);
    expect(goodRes.summary.smartTurnOnnxDecisions).toBe(1);
    expect(formatTelemetryMarkdown(goodRes)).toContain('Voice Telemetry Gate: **PASS**');
  });

  it('classifies retryable infra flakes vs non-retryable voice/code regressions', () => {
    const scannerFlake = triageFailureLog('unable to deploy agent: bufio.Scanner: token too long');
    expect(scannerFlake.category).toBe('infra_flake');
    expect(scannerFlake.retryable).toBe(true);

    const vertex503 = triageFailureLog('GoogleGenerativeAIError: 503 Service Unavailable');
    expect(vertex503.category).toBe('infra_flake');
    expect(vertex503.retryable).toBe(true);

    const loopStall = triageFailureLog('Detected 2 active LOOP_STALL(s) > 150 ms');
    expect(loopStall.category).toBe('voice_regression');
    expect(loopStall.retryable).toBe(false);
    expect(formatTriageMarkdown(loopStall)).toContain('voice_regression');

    const archViolation = triageFailureLog(
      'Base main: 3070 here 3071. architecture violations added'
    );
    expect(archViolation.category).toBe('code_regression');
    expect(archViolation.retryable).toBe(false);
  });

  it('promotes flags through dev -> canary -> ramp -> GA and rolls back immediately on safety/SLO burn', () => {
    const hold = evaluateFlagPromotion({
      flag: 'SMART_TURN_VAD_EOT',
      currentStage: 'prod_canary_5',
      soakHours: 4,
      telemetryGatePassed: true,
      releaseCheckExitCode: 0,
    });
    expect(hold.action).toBe('hold');
    expect(hold.nextStage).toBe('prod_canary_5');

    const promote = evaluateFlagPromotion({
      flag: 'SMART_TURN_VAD_EOT',
      currentStage: 'prod_canary_5',
      soakHours: 14,
      telemetryGatePassed: true,
      releaseCheckExitCode: 0,
    });
    expect(promote.action).toBe('promote');
    expect(promote.nextStage).toBe('prod_ramp_25');

    const rollbackCrisis = evaluateFlagPromotion({
      flag: 'SMART_TURN_VAD_EOT',
      currentStage: 'prod_ramp_25',
      soakHours: 24,
      telemetryGatePassed: true,
      releaseCheckExitCode: 0,
      crisisMissed: true,
    });
    expect(rollbackCrisis.action).toBe('rollback');
    expect(rollbackCrisis.nextStage).toBe('off');

    const rollbackTelemetry = evaluateFlagPromotion({
      flag: 'SMART_TURN_VAD_EOT',
      currentStage: 'dev_100',
      soakHours: 5,
      telemetryGatePassed: false,
      releaseCheckExitCode: 0,
    });
    expect(rollbackTelemetry.action).toBe('rollback');
    expect(rollbackTelemetry.nextStage).toBe('off');
  });

  it('flags worker RSS > 1800 MB spikes, WORKER_RECYCLE events, and bcSteppedOnRate > 0.25 regressions', () => {
    const bad = evaluateVoiceTelemetryGate({
      score: {
        falseStartCaptions: 0,
        markupInCaptions: 0,
        presence: { bcSteppedOnRate: 0.5, bcHeardOffsetMs: { n: 2 } },
      },
      workerLog:
        '[2026-12-17T12:00:07Z] [worker] WORKER_RECYCLE {"rssMb":1950,"activeJobs":0,"thresholdMb":1800,"action":"exit"}',
    });
    expect(bad.ok).toBe(false);
    expect(bad.failures.some((f: string) => f.includes('1950 MB'))).toBe(true);
    expect(bad.failures.some((f: string) => f.includes('recycled 1 time'))).toBe(true);
    expect(bad.failures.some((f: string) => f.includes('bcSteppedOnRate=0.50'))).toBe(true);
  });

  it('enforces DuplexAct interruptStopMs.p50 <= 800 ms and backchannelSurvivalRate >= 0.90', () => {
    const slow = evaluateVoiceTelemetryGate({
      score: {
        falseStartCaptions: 0,
        markupInCaptions: 0,
        talkOver: {
          backchannels: 3,
          backchannelStoppedAgent: 1,
          interrupts: 1,
          interruptStopMs: { p50: 1637 },
        },
      },
    });
    expect(slow.ok).toBe(false);
    expect(slow.failures.some((f: string) => f.includes('interruptStopMs.p50=1637 ms'))).toBe(true);
    expect(slow.failures.some((f: string) => f.includes('backchannelSurvivalRate=0.67'))).toBe(
      true
    );

    const crisp = evaluateVoiceTelemetryGate({
      score: {
        falseStartCaptions: 0,
        markupInCaptions: 0,
        talkOver: {
          backchannels: 3,
          backchannelStoppedAgent: 0,
          interrupts: 1,
          interruptStopMs: { p50: 540 },
        },
      },
    });
    expect(crisp.ok).toBe(true);
    expect(crisp.summary.interruptStopP50Ms).toBe(540);
  });
});
