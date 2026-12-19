/**
 * State, cache management, data loading, and content rendering dispatch
 * for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/controller
 */

import { createLogger } from '../../utils/logger.js';
import {
  fetchBehavioral,
  fetchCoaching,
  fetchCommitments,
  fetchDeepAnalysis,
  fetchInsights,
  fetchOpenLoops,
  fetchRelationships,
  fetchSelfAwareness,
  fetchTemporal,
} from './api.js';
import { renderCommitmentsTab, renderInsightsTab, renderLoopsTab } from './render-primary-tabs.js';
import { renderCoachingTab, renderRelationshipsTab } from './render-relationships-coaching.js';
import { renderPatternsTab } from './render-patterns-tab.js';
import { renderAwarenessTab } from './render-awareness-tab.js';
import { renderDeepAnalysisTab } from './render-deep-analysis-tab.js';
import type {
  BehavioralContext,
  CoachingContext,
  Commitment,
  DeepAnalysisResult,
  OpenLoop,
  RelationshipSummary,
  SelfAwarenessContext,
  SemanticInsight,
  TabId,
  TemporalContext,
} from './types.js';

const log = createLogger('SemanticIntelligencePanel');

// Cache TTL - 2 minutes (data doesn't change rapidly)
const CACHE_TTL_MS = 2 * 60 * 1000;

let currentTab: TabId = 'insights';
let isLoading = false;

let cachedInsights: SemanticInsight[] = [];
let cachedInsightsTime = 0;

let cachedLoops: OpenLoop[] = [];
let cachedLoopsTime = 0;

let cachedCommitments: Commitment[] = [];
let cachedCommitmentsTime = 0;

let cachedRelationships: RelationshipSummary | null = null;
let cachedRelationshipsTime = 0;

let cachedTemporal: TemporalContext | null = null;
let cachedBehavioral: BehavioralContext | null = null;
let cachedPatternsTime = 0;

let cachedCoaching: CoachingContext | null = null;
let cachedCoachingTime = 0;

let cachedSelfAwareness: SelfAwarenessContext | null = null;
let cachedSelfAwarenessTime = 0;

let cachedDeepAnalysis: DeepAnalysisResult | null = null;
let cachedDeepAnalysisTime = 0;

function isCacheValid(cacheTime: number): boolean {
  return Date.now() - cacheTime < CACHE_TTL_MS;
}

export function getCurrentTab(): TabId {
  return currentTab;
}

export function setCurrentTab(tab: TabId): void {
  currentTab = tab;
}

export function renderCurrentTabContent(): string {
  switch (currentTab) {
    case 'insights':
      return renderInsightsTab(cachedInsights, isLoading);
    case 'loops':
      return renderLoopsTab(cachedLoops, isLoading);
    case 'commitments':
      return renderCommitmentsTab(cachedCommitments, isLoading);
    case 'relationships':
      return renderRelationshipsTab(cachedRelationships, isLoading);
    case 'patterns':
      return renderPatternsTab(cachedTemporal, cachedBehavioral, isLoading);
    case 'coaching':
      return renderCoachingTab(cachedCoaching, isLoading);
    case 'awareness':
      return renderAwarenessTab(cachedSelfAwareness, isLoading);
    case 'deepanalysis':
      return renderDeepAnalysisTab(cachedDeepAnalysis, isLoading);
    default:
      return '';
  }
}

function needsTabFetch(tab: TabId): boolean {
  switch (tab) {
    case 'insights':
      return cachedInsights.length === 0 || !isCacheValid(cachedInsightsTime);
    case 'loops':
      return cachedLoops.length === 0 || !isCacheValid(cachedLoopsTime);
    case 'commitments':
      return cachedCommitments.length === 0 || !isCacheValid(cachedCommitmentsTime);
    case 'relationships':
      return !cachedRelationships || !isCacheValid(cachedRelationshipsTime);
    case 'patterns':
      return (!cachedTemporal && !cachedBehavioral) || !isCacheValid(cachedPatternsTime);
    case 'coaching':
      return !cachedCoaching || !isCacheValid(cachedCoachingTime);
    case 'awareness':
      return !cachedSelfAwareness || !isCacheValid(cachedSelfAwarenessTime);
    case 'deepanalysis':
      return !cachedDeepAnalysis || !isCacheValid(cachedDeepAnalysisTime);
  }
}

async function fetchTabIntoCache(tab: TabId, now: number): Promise<void> {
  switch (tab) {
    case 'insights':
      cachedInsights = await fetchInsights();
      cachedInsightsTime = now;
      break;
    case 'loops':
      cachedLoops = await fetchOpenLoops();
      cachedLoopsTime = now;
      break;
    case 'commitments': {
      const commitmentData = await fetchCommitments();
      cachedCommitments = [...commitmentData.pending, ...commitmentData.remembered];
      cachedCommitmentsTime = now;
      break;
    }
    case 'relationships':
      cachedRelationships = await fetchRelationships();
      cachedRelationshipsTime = now;
      break;
    case 'patterns':
      [cachedTemporal, cachedBehavioral] = await Promise.all([fetchTemporal(), fetchBehavioral()]);
      cachedPatternsTime = now;
      break;
    case 'coaching':
      cachedCoaching = await fetchCoaching();
      cachedCoachingTime = now;
      break;
    case 'awareness':
      cachedSelfAwareness = await fetchSelfAwareness();
      cachedSelfAwarenessTime = now;
      break;
    case 'deepanalysis':
      cachedDeepAnalysis = await fetchDeepAnalysis();
      cachedDeepAnalysisTime = now;
      break;
  }
}

export async function loadTabData(tab: TabId, onRender: () => void): Promise<void> {
  const now = Date.now();

  if (!needsTabFetch(tab)) {
    onRender();
    return;
  }

  isLoading = true;
  onRender();

  try {
    await fetchTabIntoCache(tab, now);
  } catch (error) {
    log.debug({ error, tab }, 'Failed to load tab data');
  }

  isLoading = false;
  onRender();
}
