/**
 * Tiered Builders Result Collector
 *
 * Normalizes Tier 1 behavioral results and Tier 2/3 builder outputs into
 * `ContextInjection[]` and queues Better Than Human resonance checks.
 *
 * @module agents/processors/context-injection/tiered-builders-collector
 */

import { diag } from '../../../services/diagnostic-logger.js';
import { queueResonanceCheck } from '../../integrations/better-than-human-integration.js';
import type { ContextInjection, TrustContextSummary, TurnContext } from '../types.js';
import type { SemanticIntelligenceInjectionResult } from '../injection-builders/index.js';

type ResonanceCapability = Parameters<typeof queueResonanceCheck>[1];

export interface BehavioralResultLike {
  awarenessFacts: string;
  behavioralDirective: string;
  toolGuidance: string;
  highEmotionMode: boolean;
  metrics: { mode: string; behavioralBuildersRun: number; totalDurationMs: number };
}

export interface Tier2And3CollectedInput {
  userData: TurnContext['userData'];
  sessionId: string;
  behavioralResult: BehavioralResultLike;
  scientificResult: {
    injections: ContextInjection[];
    endpointingRecommendation?: Record<string, unknown>;
  };
  coachingInjections: ContextInjection[];
  trustSystemsResult: { injections: ContextInjection[]; summary: TrustContextSummary };
  boundaryInjections: ContextInjection[];
  liveSuperhumanResult: {
    injections: ContextInjection[];
    signals: {
      commitmentDetected: boolean;
      valuesConflict: boolean;
      capacityWarning: boolean;
      voiceDistressDetected: boolean;
      predictiveInsight: boolean;
    };
    processingTimeMs: number;
  };
  semanticIntelligenceResult: SemanticIntelligenceInjectionResult;
  personaSpecificInjections: ContextInjection[];
  healthInjections: ContextInjection[];
  userHealthInjection: ContextInjection | null;
  visualMemoryInjection: ContextInjection | null;
  ambientModeInjection: ContextInjection | null;
}

function appendBehavioralInjections(
  behavioralResult: BehavioralResultLike,
  injections: ContextInjection[]
): void {
  if (behavioralResult.awarenessFacts) {
    injections.push({
      category: 'awareness',
      content: behavioralResult.awarenessFacts,
      priority: 90,
    });
  }
  if (behavioralResult.behavioralDirective) {
    injections.push({
      category: 'behavioral',
      content: behavioralResult.behavioralDirective,
      priority: 85,
    });
  }
  if (behavioralResult.toolGuidance) {
    injections.push({ category: 'tools', content: behavioralResult.toolGuidance, priority: 75 });
  }
  if (behavioralResult.highEmotionMode) {
    diag.info('High emotion mode: Behavioral signals adjusted for focused support');
  }
  diag.debug('Behavioral context built', {
    mode: behavioralResult.metrics.mode,
    buildersRun: behavioralResult.metrics.behavioralBuildersRun,
    durationMs: behavioralResult.metrics.totalDurationMs.toFixed(1),
  });
}

function appendLiveSuperhumanAndQueueChecks(
  liveSuperhumanResult: Tier2And3CollectedInput['liveSuperhumanResult'],
  sessionId: string,
  turnCount: number,
  injections: ContextInjection[]
): void {
  if (liveSuperhumanResult.injections.length === 0) return;

  injections.push(...liveSuperhumanResult.injections);
  diag.info('Live superhuman injections added', {
    count: liveSuperhumanResult.injections.length,
    signals: liveSuperhumanResult.signals,
    processingTimeMs: liveSuperhumanResult.processingTimeMs,
  });

  const checks: Array<[boolean, ResonanceCapability, string]> = [
    [
      liveSuperhumanResult.signals.commitmentDetected,
      'commitment_keeper' as ResonanceCapability,
      'Commitment or intention detected',
    ],
    [
      liveSuperhumanResult.signals.valuesConflict,
      'values_alignment' as ResonanceCapability,
      'Values conflict or alignment surfaced',
    ],
    [
      liveSuperhumanResult.signals.capacityWarning,
      'capacity_guardian' as ResonanceCapability,
      'Capacity warning or energy check surfaced',
    ],
    [
      liveSuperhumanResult.signals.voiceDistressDetected,
      'voice_biomarkers' as ResonanceCapability,
      'Voice distress or emotional state detected',
    ],
    [
      liveSuperhumanResult.signals.predictiveInsight,
      'predictive_coaching' as ResonanceCapability,
      'Predictive insight or pattern surfaced',
    ],
  ];

  for (const [triggered, capability, reason] of checks) {
    if (triggered) {
      queueResonanceCheck(sessionId, capability, reason, turnCount);
    }
  }
}

/** Append normalized Tier 1 behavioral and Tier 2/3 outputs onto `injections`. */
export function collectTieredInjectionResults(
  input: Tier2And3CollectedInput,
  injections: ContextInjection[]
): TrustContextSummary {
  const {
    userData,
    sessionId,
    behavioralResult,
    scientificResult,
    coachingInjections,
    trustSystemsResult,
    boundaryInjections,
    liveSuperhumanResult,
    semanticIntelligenceResult,
    personaSpecificInjections,
    healthInjections,
    userHealthInjection,
    visualMemoryInjection,
    ambientModeInjection,
  } = input;

  appendBehavioralInjections(behavioralResult, injections);

  injections.push(...scientificResult.injections);
  if (scientificResult.endpointingRecommendation) {
    (userData as Record<string, unknown>).adaptiveEndpointing =
      scientificResult.endpointingRecommendation;
    diag.debug('Adaptive endpointing updated', scientificResult.endpointingRecommendation);
  }

  injections.push(
    ...coachingInjections,
    ...trustSystemsResult.injections,
    ...boundaryInjections,
    ...healthInjections,
    ...personaSpecificInjections
  );

  appendLiveSuperhumanAndQueueChecks(
    liveSuperhumanResult,
    sessionId,
    userData.turnCount ?? 0,
    injections
  );

  if (semanticIntelligenceResult?.injection) {
    injections.push(semanticIntelligenceResult.injection);
    diag.debug('Semantic intelligence injection added (tool hints, patterns)');
  }
  userData.semanticPrediction = semanticIntelligenceResult?.prediction ?? undefined;

  if (userHealthInjection) {
    injections.push(userHealthInjection);
    diag.debug('User health injection added (Apple HealthKit)');
  }
  if (visualMemoryInjection) {
    injections.push(visualMemoryInjection);
    diag.debug('Visual memory injection added');
  }
  if (ambientModeInjection) {
    injections.push(ambientModeInjection);
    diag.debug('Ambient mode injection added');
  }

  return trustSystemsResult.summary;
}
