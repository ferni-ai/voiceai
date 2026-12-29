/**
 * Tier 2 & Tier 3 Context Builders Runner
 *
 * Executes important (Tier 2) and optional (Tier 3) context builders in
 * parallel under latency budgets and delegates result collection to
 * `tiered-builders-collector.ts`.
 *
 * @module agents/processors/context-injection/tiered-builders-runner
 */

import type {
  ContextInjection,
  EmotionalState,
  TrustContextSummary,
  TurnAnalysisResult,
  TurnContext,
} from '../types.js';
import {
  buildAmbientModeInjections,
  buildBoundaryCheckInjections,
  buildHealthAwarenessInjections,
  buildLifeCoachingInjections,
  buildPersonaSpecificContextInjections,
  buildScientificCoachingInjections,
  buildSemanticIntelligenceInjection,
  buildTrustSystemsInjections,
  buildUserHealthInjection,
  buildVisualMemoryInjections,
  type SemanticIntelligenceInjectionResult,
} from '../injection-builders/index.js';
import { buildLiveSuperhumanInjections } from '../live-superhuman-injections.js';
import { spendSurfacedRecall } from '../live-superhuman-reads.js';
import type { BuilderName } from '../topic-builder-filter.js';
import {
  collectTieredInjectionResults,
  type BehavioralResultLike,
} from './tiered-builders-collector.js';

const IMPORTANT_TIMEOUT_MS = 50;
const OPTIONAL_TIMEOUT_MS = 40;

type RunIfRelevantFn = <T>(
  builder: BuilderName,
  builderFn: () => Promise<T>,
  fallback: T
) => Promise<T>;

type WithTimeoutFn = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T,
  name: string
) => Promise<T>;

export interface TieredBuildersParams {
  ctx: TurnContext;
  analysisResult: TurnAnalysisResult;
  emotionalState: EmotionalState;
  resolvedUserId: string;
  sessionId: string;
  runIfRelevant: RunIfRelevantFn;
  withTimeout: WithTimeoutFn;
}

const SUPERHUMAN_FALLBACK = {
  injections: [] as ContextInjection[],
  signals: {
    commitmentDetected: false,
    valuesConflict: false,
    capacityWarning: false,
    insideJokeOpportunity: false,
    voiceDistressDetected: false,
    predictiveInsight: false,
  },
  processingTimeMs: 0,
};

function runTier2Builders(params: TieredBuildersParams) {
  const {
    ctx,
    analysisResult,
    emotionalState,
    resolvedUserId,
    sessionId,
    runIfRelevant,
    withTimeout,
  } = params;
  const { services, userData, persona, userText } = ctx;
  const { analysis, currentTopic } = analysisResult;

  const builderInput = {
    userText,
    services,
    userData,
    persona,
    analysis,
    currentTopic,
    emotionalState,
    sessionId: services.sessionId,
  };

  const scientificFallback = { injections: [], endpointingRecommendation: undefined };
  const coachingFallback: never[] = [];
  const trustFallback: { injections: ContextInjection[]; summary: TrustContextSummary } = {
    injections: [],
    summary: {} as TrustContextSummary,
  };
  const boundaryFallback: never[] = [];
  const semanticIntelligenceFallback: SemanticIntelligenceInjectionResult = { injection: null };

  return Promise.all([
    runIfRelevant(
      'scientific-coaching',
      async () =>
        withTimeout(
          buildScientificCoachingInjections(builderInput),
          IMPORTANT_TIMEOUT_MS,
          scientificFallback,
          'scientific-coaching'
        ),
      scientificFallback
    ),
    runIfRelevant(
      'life-coaching',
      async () =>
        withTimeout(
          buildLifeCoachingInjections(builderInput),
          IMPORTANT_TIMEOUT_MS,
          coachingFallback,
          'life-coaching'
        ),
      coachingFallback
    ),
    withTimeout(
      buildTrustSystemsInjections(builderInput),
      IMPORTANT_TIMEOUT_MS,
      trustFallback,
      'trust-systems'
    ),
    runIfRelevant(
      'boundary-check',
      async () =>
        withTimeout(
          buildBoundaryCheckInjections({ userId: resolvedUserId, currentTopic }),
          IMPORTANT_TIMEOUT_MS,
          boundaryFallback,
          'boundary-check'
        ),
      boundaryFallback
    ),
    runIfRelevant(
      'live-superhuman',
      async () =>
        withTimeout(
          buildLiveSuperhumanInjections({
            userId: resolvedUserId,
            sessionId,
            userText,
            currentTopic,
            emotionalState,
            voiceEmotion: userData.voiceEmotion
              ? {
                  primary: userData.voiceEmotion.primary,
                  confidence: userData.voiceEmotion.confidence,
                  stressLevel: userData.voiceEmotion.stressLevel,
                  valence: userData.voiceEmotion.valence,
                  anxietyMarkers: userData.voiceEmotion.anxietyMarkers,
                  prosody: userData.voiceEmotion.prosody,
                }
              : undefined,
            analysis,
            turnCount: userData.turnCount ?? 0,
            totalConversations: services.userProfile?.totalConversations,
          }),
          IMPORTANT_TIMEOUT_MS,
          SUPERHUMAN_FALLBACK,
          'live-superhuman'
        ).then(async (result) => spendSurfacedRecall(result, services.sessionId)),
      SUPERHUMAN_FALLBACK
    ),
    withTimeout(
      buildSemanticIntelligenceInjection({
        userId: resolvedUserId,
        sessionId,
        personaId: persona.id,
        userText,
        recentTools: userData?.conversationState?.getToolExecutionData?.()?.recentlyUsedTools,
        recentTopics: currentTopic ? [currentTopic] : undefined,
      }),
      IMPORTANT_TIMEOUT_MS,
      semanticIntelligenceFallback,
      'semantic-intelligence'
    ),
    withTimeout(
      buildPersonaSpecificContextInjections({
        services,
        userData,
        persona,
        userText,
        analysis,
        turnCount: userData.turnCount ?? 0,
        isHandoff: Boolean(userData.isHandoff),
      }),
      IMPORTANT_TIMEOUT_MS,
      [] as ContextInjection[],
      'persona-context'
    ),
  ]);
}

function runTier3Builders(params: TieredBuildersParams) {
  const { resolvedUserId, runIfRelevant, withTimeout } = params;
  return Promise.all([
    runIfRelevant(
      'health-awareness',
      async () =>
        withTimeout(buildHealthAwarenessInjections(), OPTIONAL_TIMEOUT_MS, [], 'health-awareness'),
      []
    ),
    runIfRelevant(
      'user-health',
      async () =>
        withTimeout(
          buildUserHealthInjection(resolvedUserId),
          OPTIONAL_TIMEOUT_MS,
          null,
          'user-health'
        ),
      null
    ),
    runIfRelevant(
      'visual-memory',
      async () =>
        withTimeout(
          buildVisualMemoryInjections(resolvedUserId),
          OPTIONAL_TIMEOUT_MS,
          null,
          'visual-memory'
        ),
      null
    ),
    runIfRelevant(
      'ambient-mode',
      async () =>
        withTimeout(
          buildAmbientModeInjections(resolvedUserId),
          OPTIONAL_TIMEOUT_MS,
          null,
          'ambient-mode'
        ),
      null
    ),
  ]);
}

/** Run Tier 2 (important) and Tier 3 (optional) builders in parallel and append injections. */
export async function runAndCollectTier2AndTier3(
  params: TieredBuildersParams,
  behavioralResult: BehavioralResultLike,
  injections: ContextInjection[]
): Promise<TrustContextSummary> {
  const [tier2Results, tier3Results] = await Promise.all([
    runTier2Builders(params),
    runTier3Builders(params),
  ]);

  const [
    scientificResult,
    coachingInjections,
    trustSystemsResult,
    boundaryInjections,
    liveSuperhumanResult,
    semanticIntelligenceResult,
    personaSpecificInjections,
  ] = tier2Results;
  const [healthInjections, userHealthInjection, visualMemoryInjection, ambientModeInjection] =
    tier3Results;

  return collectTieredInjectionResults(
    {
      userData: params.ctx.userData,
      sessionId: params.sessionId,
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
    },
    injections
  );
}
