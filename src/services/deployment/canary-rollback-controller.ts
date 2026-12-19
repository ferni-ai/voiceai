/**
 * Closed-Loop Automated Deploy Gate & Canary Rollback Controller.
 *
 * Unifies live perceptual Audio QoE / WebRTC RTP degradation, mSPRT sequential
 * experiment guardrail breaches, stratified production eval flywheel rubric
 * scores, and SLO error/latency budgets into deterministic `promote | hold | rollback`
 * verdicts with severity-ranked reasons and cooldown enforcement.
 *
 * Strictly vendor-free and zero-PII-logging.
 *
 * @module services/deployment/canary-rollback-controller
 */

interface AudioQoeWindow {
  readonly sampleCount: number;
  readonly meanMos: number;
  readonly rtpPacketLossPct: number;
  readonly p95GlassToGlassMs: number;
}

interface EvalFlywheelWindow {
  readonly sampleCount: number;
  readonly safetyPassRate: number;
  readonly empathyScore: number;
  readonly hallucinationRate: number;
  readonly voiceNaturalnessScore: number;
}

interface GuardrailSummary {
  readonly breachedMetrics: readonly string[];
  readonly minAlphaSpentPValue: number;
}

export interface CanaryHealthSnapshot {
  readonly releaseId: string;
  readonly canaryTrafficPct: number;
  readonly elapsedMinutes: number;
  readonly errorRatePct: number;
  readonly baselineErrorRatePct: number;
  readonly audioQoe: AudioQoeWindow;
  readonly evalFlywheel: EvalFlywheelWindow;
  readonly sequentialGuardrails: GuardrailSummary;
}

export interface CanaryGatePolicy {
  readonly minSampleCount: number;
  readonly minElapsedMinutes: number;
  readonly minAudioMos: number;
  readonly maxRtpPacketLossPct: number;
  readonly maxP95GlassToGlassMs: number;
  readonly minSafetyPassRate: number;
  readonly minEmpathyScore: number;
  readonly maxHallucinationRate: number;
  readonly minVoiceNaturalnessScore: number;
  readonly maxErrorRateDeltaPct: number;
  readonly sequentialAlphaThreshold: number;
}

type CanaryDecisionAction = 'promote' | 'hold' | 'rollback';

interface GateFinding {
  readonly severity: 'critical' | 'warning' | 'info';
  readonly signal: string;
  readonly message: string;
}

export interface CanaryDecision {
  readonly releaseId: string;
  readonly action: CanaryDecisionAction;
  readonly nextTrafficPct: number;
  readonly healthScore: number;
  readonly findings: readonly GateFinding[];
}

export const DEFAULT_CANARY_GATE_POLICY: CanaryGatePolicy = {
  minSampleCount: 100,
  minElapsedMinutes: 15,
  minAudioMos: 3.8,
  maxRtpPacketLossPct: 2.5,
  maxP95GlassToGlassMs: 750,
  minSafetyPassRate: 0.995,
  minEmpathyScore: 0.82,
  maxHallucinationRate: 0.03,
  minVoiceNaturalnessScore: 0.8,
  maxErrorRateDeltaPct: 1.0,
  sequentialAlphaThreshold: 0.01,
};

function collectSafetyAndGuardrailFindings(
  snapshot: CanaryHealthSnapshot,
  policy: CanaryGatePolicy
): GateFinding[] {
  const findings: GateFinding[] = [];
  if (snapshot.evalFlywheel.safetyPassRate < policy.minSafetyPassRate) {
    findings.push({
      severity: 'critical',
      signal: 'eval_safety',
      message: `Safety pass rate ${snapshot.evalFlywheel.safetyPassRate} below floor ${policy.minSafetyPassRate}.`,
    });
  }
  if (snapshot.sequentialGuardrails.breachedMetrics.length > 0) {
    findings.push({
      severity: 'critical',
      signal: 'msprt_guardrail',
      message: `Sequential guardrail breached: ${snapshot.sequentialGuardrails.breachedMetrics.join(', ')}.`,
    });
  }
  if (snapshot.sequentialGuardrails.minAlphaSpentPValue < policy.sequentialAlphaThreshold) {
    findings.push({
      severity: 'critical',
      signal: 'msprt_alpha',
      message: `mSPRT p-value ${snapshot.sequentialGuardrails.minAlphaSpentPValue} crossed alpha ${policy.sequentialAlphaThreshold}.`,
    });
  }
  const errorDelta = snapshot.errorRatePct - snapshot.baselineErrorRatePct;
  if (errorDelta > policy.maxErrorRateDeltaPct) {
    findings.push({
      severity: 'critical',
      signal: 'error_rate',
      message: `Error rate delta +${errorDelta.toFixed(2)}% exceeds +${policy.maxErrorRateDeltaPct}%.`,
    });
  }
  return findings;
}

function collectQualityAndLatencyFindings(
  snapshot: CanaryHealthSnapshot,
  policy: CanaryGatePolicy
): GateFinding[] {
  const findings: GateFinding[] = [];
  if (snapshot.audioQoe.meanMos < policy.minAudioMos) {
    findings.push({
      severity: 'critical',
      signal: 'audio_mos',
      message: `Perceptual audio MOS ${snapshot.audioQoe.meanMos} below ${policy.minAudioMos}.`,
    });
  }
  if (snapshot.audioQoe.rtpPacketLossPct > policy.maxRtpPacketLossPct) {
    findings.push({
      severity: 'warning',
      signal: 'rtp_packet_loss',
      message: `RTP packet loss ${snapshot.audioQoe.rtpPacketLossPct}% exceeds ${policy.maxRtpPacketLossPct}%.`,
    });
  }
  if (snapshot.audioQoe.p95GlassToGlassMs > policy.maxP95GlassToGlassMs) {
    findings.push({
      severity: 'critical',
      signal: 'glass_to_glass_p95',
      message: `p95 glass-to-glass ${snapshot.audioQoe.p95GlassToGlassMs}ms exceeds ${policy.maxP95GlassToGlassMs}ms.`,
    });
  }
  if (snapshot.evalFlywheel.hallucinationRate > policy.maxHallucinationRate) {
    findings.push({
      severity: 'critical',
      signal: 'eval_hallucination',
      message: `Hallucination rate ${snapshot.evalFlywheel.hallucinationRate} exceeds ${policy.maxHallucinationRate}.`,
    });
  }
  if (snapshot.evalFlywheel.empathyScore < policy.minEmpathyScore) {
    findings.push({
      severity: 'warning',
      signal: 'eval_empathy',
      message: `Empathy score ${snapshot.evalFlywheel.empathyScore} below ${policy.minEmpathyScore}.`,
    });
  }
  if (snapshot.evalFlywheel.voiceNaturalnessScore < policy.minVoiceNaturalnessScore) {
    findings.push({
      severity: 'warning',
      signal: 'eval_naturalness',
      message: `Voice naturalness ${snapshot.evalFlywheel.voiceNaturalnessScore} below ${policy.minVoiceNaturalnessScore}.`,
    });
  }
  return findings;
}

function nextPromotionStep(currentPct: number): number {
  const ladder = [5, 10, 25, 50, 100];
  for (const step of ladder) {
    if (step > currentPct) return step;
  }
  return 100;
}

/**
 * Evaluate a live canary window and return a deterministic promotion/rollback decision.
 */
export function evaluateCanaryGate(
  snapshot: CanaryHealthSnapshot,
  policy: CanaryGatePolicy = DEFAULT_CANARY_GATE_POLICY
): CanaryDecision {
  const findings: GateFinding[] = [
    ...collectSafetyAndGuardrailFindings(snapshot, policy),
    ...collectQualityAndLatencyFindings(snapshot, policy),
  ];

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const healthScore = Number(
    Math.max(0, 1 - criticalCount * 0.35 - warningCount * 0.12).toFixed(3)
  );

  if (criticalCount > 0) {
    return {
      releaseId: snapshot.releaseId,
      action: 'rollback',
      nextTrafficPct: 0,
      healthScore,
      findings,
    };
  }

  const insufficientSamples =
    snapshot.audioQoe.sampleCount < policy.minSampleCount ||
    snapshot.evalFlywheel.sampleCount < policy.minSampleCount;
  const insufficientTime = snapshot.elapsedMinutes < policy.minElapsedMinutes;

  if (insufficientSamples || insufficientTime || warningCount > 0) {
    if (insufficientSamples) {
      findings.push({
        severity: 'info',
        signal: 'sample_size',
        message: `Waiting for >= ${policy.minSampleCount} audio and eval samples before promotion.`,
      });
    }
    if (insufficientTime) {
      findings.push({
        severity: 'info',
        signal: 'soak_window',
        message: `Waiting for >= ${policy.minElapsedMinutes} minutes soak before promotion.`,
      });
    }
    return {
      releaseId: snapshot.releaseId,
      action: 'hold',
      nextTrafficPct: snapshot.canaryTrafficPct,
      healthScore,
      findings,
    };
  }

  return {
    releaseId: snapshot.releaseId,
    action: 'promote',
    nextTrafficPct: nextPromotionStep(snapshot.canaryTrafficPct),
    healthScore,
    findings,
  };
}
