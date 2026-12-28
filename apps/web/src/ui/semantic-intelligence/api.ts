/**
 * API data fetchers for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/api
 */

import { createLogger } from '../../utils/logger.js';
import { apiGet, getUserId } from '../../utils/api.js';
import type {
  BehavioralContext,
  CoachingContext,
  Commitment,
  DeepAnalysisResult,
  OpenLoop,
  RelationshipSummary,
  SelfAwarenessContext,
  SemanticInsight,
  TemporalContext,
} from './types.js';

const log = createLogger('SemanticIntelligencePanel');

export async function fetchInsights(): Promise<SemanticInsight[]> {
  const userId = getUserId();
  if (!userId) return [];

  try {
    const response = await apiGet<{ insights: SemanticInsight[] }>(
      `/api/semantic-intelligence/insights?userId=${userId}`
    );
    return response.data?.insights ?? [];
  } catch (error) {
    log.debug({ error }, 'Failed to fetch insights');
    return [];
  }
}

export async function fetchOpenLoops(): Promise<OpenLoop[]> {
  const userId = getUserId();
  if (!userId) return [];

  try {
    const response = await apiGet<{ loops: OpenLoop[] }>(
      `/api/semantic-intelligence/open-loops?userId=${userId}`
    );
    return response.data?.loops ?? [];
  } catch (error) {
    log.debug({ error }, 'Failed to fetch open loops');
    return [];
  }
}

export async function fetchCommitments(): Promise<{
  pending: Commitment[];
  remembered: Commitment[];
}> {
  const userId = getUserId();
  if (!userId) return { pending: [], remembered: [] };

  try {
    const response = await apiGet<{ pending: Commitment[]; remembered: Commitment[] }>(
      `/api/semantic-intelligence/commitments?userId=${userId}`
    );
    return {
      pending: response.data?.pending ?? [],
      remembered: response.data?.remembered ?? [],
    };
  } catch (error) {
    log.debug({ error }, 'Failed to fetch commitments');
    return { pending: [], remembered: [] };
  }
}

export async function fetchRelationships(): Promise<RelationshipSummary | null> {
  const userId = getUserId();
  if (!userId) return null;

  try {
    const response = await apiGet<{
      totalPeople: number;
      summary?: { topSupporter?: string; energyDrainer?: string; mostMentioned?: string };
    }>(`/api/semantic-intelligence/relationships?userId=${userId}`);
    const data = response.data;
    return {
      totalPeople: data?.totalPeople ?? 0,
      topSupporter: data?.summary?.topSupporter,
      energyDrainer: data?.summary?.energyDrainer,
      mostMentioned: data?.summary?.mostMentioned,
    };
  } catch (error) {
    log.debug({ error }, 'Failed to fetch relationships');
    return null;
  }
}

export async function fetchTemporal(): Promise<TemporalContext | null> {
  const userId = getUserId();
  if (!userId) return null;

  try {
    const response = await apiGet<TemporalContext>(
      `/api/semantic-intelligence/temporal?userId=${userId}`
    );
    return response.data ?? null;
  } catch (error) {
    log.debug({ error }, 'Failed to fetch temporal patterns');
    return null;
  }
}

export async function fetchBehavioral(): Promise<BehavioralContext | null> {
  const userId = getUserId();
  if (!userId) return null;

  try {
    const response = await apiGet<{
      sabotagePatterns?: Array<{ pattern: string; frequency: number }>;
      emotionalBaseline?: { dominantEmotion: string; stability: number };
    }>(`/api/semantic-intelligence/behavioral?userId=${userId}`);
    const data = response.data;
    return {
      sabotagePatterns: data?.sabotagePatterns ?? [],
      emotionalBaseline: data?.emotionalBaseline ?? { dominantEmotion: 'neutral', stability: 0.5 },
    };
  } catch (error) {
    log.debug({ error }, 'Failed to fetch behavioral intelligence');
    return null;
  }
}

export async function fetchCoaching(): Promise<CoachingContext | null> {
  const userId = getUserId();
  if (!userId) return null;

  try {
    const response = await apiGet<{
      learningStyle?: { primary?: string };
      effectiveness?: { bestApproach?: string };
      resistance?: { sensitiveTopics?: string[] };
    }>(`/api/semantic-intelligence/coaching?userId=${userId}`);
    const data = response.data;
    return {
      learningStyle: data?.learningStyle?.primary,
      bestApproach: data?.effectiveness?.bestApproach,
      resistanceTopics: data?.resistance?.sensitiveTopics ?? [],
    };
  } catch (error) {
    log.debug({ error }, 'Failed to fetch coaching intelligence');
    return null;
  }
}

export async function fetchSelfAwareness(): Promise<SelfAwarenessContext | null> {
  const userId = getUserId();
  if (!userId) return null;

  try {
    const response = await apiGet<{
      blindSpots?: Array<{ area: string; evidence: string }>;
      valuesAlignment?: { misaligned?: Array<{ value: string; behavior: string }> };
    }>(`/api/semantic-intelligence/self-awareness?userId=${userId}`);
    const data = response.data;
    return {
      blindSpots: data?.blindSpots ?? [],
      valuesMisalignment: data?.valuesAlignment?.misaligned ?? [],
    };
  } catch (error) {
    log.debug({ error }, 'Failed to fetch self-awareness data');
    return null;
  }
}

export async function fetchDeepAnalysis(): Promise<DeepAnalysisResult | null> {
  const userId = getUserId();
  if (!userId) return null;

  try {
    const response = await apiGet<DeepAnalysisResult>(
      `/api/semantic-intelligence/deep-analysis?userId=${userId}`
    );
    return response.data ?? null;
  } catch (error) {
    log.debug({ error }, 'Failed to fetch deep analysis');
    return null;
  }
}
