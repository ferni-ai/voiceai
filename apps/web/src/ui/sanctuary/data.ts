/**
 * Sanctuary API Data Loading
 *
 * @module ui/sanctuary/data
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import type { Command } from '../commands.ui.js';
import {
  getDefaultInsights,
  getDefaultPractices,
  getGreeting,
  getInspirations,
  getTimeContext,
  transformCommandsToPractices,
} from './defaults.js';
import type {
  BetterThanHumanInsight,
  GuidedPractice,
  Inspiration,
  PracticeCategory,
  SanctuaryData,
  TimeContext,
} from './types.js';

const log = createLogger('Sanctuary');

interface UnifiedSanctuaryResponse {
  greeting: string;
  timeContext: string;
  insights: Array<{
    id: string;
    type: string;
    title: string;
    description: string;
    icon: string;
    priority: string;
    actionLabel?: string;
    actionType?: string;
  }>;
  practices: Array<{
    id: string;
    name: string;
    description: string;
    category: string;
    icon: string;
    duration: string;
    prompt: string;
    tags: string[];
    recommended: boolean;
    reasonRecommended?: string;
  }>;
  inspiration?: { quote: string; source: string };
}

async function fetchUnifiedSanctuary(
  userId: string,
  personaId: string,
  timeContext: TimeContext,
  fallbackGreeting: string
): Promise<SanctuaryData | null> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const result = await apiGet<UnifiedSanctuaryResponse>(
    `/api/sanctuary?userId=${encodeURIComponent(userId)}&tz=${encodeURIComponent(tz)}`
  );
  if (!result.ok || !result.data) return null;

  const data = result.data;
  const insights: BetterThanHumanInsight[] = (data.insights || []).map((i) => ({
    id: i.id,
    type:
      i.type === 'superhuman' || i.type === 'pattern'
        ? ('pattern' as const)
        : i.type === 'commitment'
          ? ('memory' as const)
          : ('observation' as const),
    icon: i.icon || 'sparkles',
    title: i.title,
    description: i.description,
    actionable: !!i.actionLabel,
    action: i.actionLabel,
  }));

  const practices: GuidedPractice[] = (data.practices || []).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    category: (p.category || 'reflect') as PracticeCategory,
    duration: p.duration,
    personaId,
    prompt: p.prompt,
    icon: p.icon,
    recommended: p.recommended,
    recommendedReason: p.reasonRecommended,
  }));

  const inspirations: Inspiration[] = data.inspiration
    ? [
        {
          id: 'api-inspiration',
          type: 'quote',
          content: data.inspiration.quote,
          source: data.inspiration.source,
        },
      ]
    : getInspirations(timeContext);

  return {
    greeting: data.greeting || fallbackGreeting,
    timeContext,
    insights: insights.length > 0 ? insights : getDefaultInsights(),
    practices: practices.length > 0 ? practices : getDefaultPractices(),
    inspirations,
  };
}

export async function loadSanctuaryData(personaId: string): Promise<SanctuaryData> {
  const timeContext = getTimeContext();
  const greeting = getGreeting(timeContext);

  try {
    const userId = localStorage.getItem('ferni_user_id') ?? 'anonymous';
    const unified = await fetchUnifiedSanctuary(userId, personaId, timeContext, greeting);
    if (unified) return unified;

    const [insightsResult, commandsResult] = await Promise.all([
      apiGet<{
        noticing?: Array<{ type: string; insight: string; evidence?: string; personaId?: string }>;
        growth?: { message: string; details?: string };
        holding?: {
          commitments?: Array<{ text: string; daysAgo: number }>;
          dreams?: Array<{ dream: string; status: string }>;
        };
      }>(`/api/insights/${userId}`),
      apiGet<{ personaId: string; commands: Command[]; count: number }>(
        `/api/commands/${personaId}`
      ),
    ]);

    let insights = getDefaultInsights(!insightsResult.ok);
    if (insightsResult.ok && insightsResult.data) {
      const apiInsights: BetterThanHumanInsight[] = [];
      for (const n of insightsResult.data.noticing ?? []) {
        apiInsights.push({
          id: `notice-${apiInsights.length}`,
          type:
            n.type === 'pattern' ? 'pattern' : n.type === 'celebration' ? 'memory' : 'observation',
          icon: n.type === 'concern' ? 'heart' : n.type === 'celebration' ? 'sparkle' : 'eye',
          title: t(
            n.type === 'concern'
              ? 'sanctuary.noticeConcern'
              : n.type === 'celebration'
                ? 'sanctuary.noticeCelebration'
                : 'sanctuary.noticePattern'
          ),
          description: n.insight,
          personaId: n.personaId,
        });
      }
      if (insightsResult.data.growth) {
        apiInsights.push({
          id: 'growth',
          type: 'pattern',
          icon: 'sun',
          title: t('sanctuary.insightGrowth'),
          description: insightsResult.data.growth.message,
        });
      }
      const commitment = insightsResult.data.holding?.commitments?.[0];
      if (commitment) {
        apiInsights.push({
          id: 'commitment',
          type: 'memory',
          icon: 'heart',
          title: t('sanctuary.sectionTitle.insights'),
          description: tp('sanctuary.commitmentReminder', commitment.daysAgo, {
            text: commitment.text,
          }),
          actionable: true,
          action: t('sanctuary.checkInOnThis'),
        });
      }
      if (apiInsights.length > 0) insights = apiInsights;
    }

    const practices =
      commandsResult.ok && commandsResult.data?.commands?.length
        ? transformCommandsToPractices(commandsResult.data.commands, personaId)
        : getDefaultPractices();

    return {
      greeting,
      timeContext,
      insights,
      practices,
      inspirations: getInspirations(timeContext),
    };
  } catch (error) {
    log.warn({ error }, 'Failed to load sanctuary data, using defaults');
    return {
      greeting,
      timeContext,
      insights: getDefaultInsights(true),
      practices: getDefaultPractices(),
      inspirations: getInspirations(timeContext),
    };
  }
}
