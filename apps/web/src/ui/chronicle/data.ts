/**
 * Chronicle Data Loading & Copy Helpers
 *
 * @module ui/chronicle/data
 */

import { t } from '../../i18n/index.js';
import { apiGet, getUserId } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import * as entriesUi from '../chronicle-entries.ui.js';
import type { ChronicleData, JournalEntry, JournalInsight, TimeContext } from './types.js';

const log = createLogger('ChronicleUI');

export function getTimeContext(): TimeContext {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export function pickVariant(prefix: string, count: number): string {
  return t(`${prefix}.option${1 + Math.floor(Math.random() * count)}`);
}

export function getGreeting(timeContext: TimeContext): string {
  return pickVariant(`chronicle.greetings.${timeContext}`, 3);
}

export function getJournalPrompts(timeContext: TimeContext): string[] {
  return Array.from({ length: 4 }, (_, i) => t(`chronicle.prompts.${timeContext}.option${i + 1}`));
}

export function getConversationWelcome(data: ChronicleData | null): string {
  const timeContext = data?.timeContext ?? 'evening';
  if (!data?.entries.length) return t('chronicle.welcome.empty');
  return pickVariant(`chronicle.welcome.${timeContext}`, 2);
}

export async function loadChronicleData(): Promise<ChronicleData> {
  const timeContext = getTimeContext();
  const greeting = getGreeting(timeContext);
  const userId = getUserId();
  let result = null;

  try {
    if (userId) {
      result = await entriesUi.withDeadline(
        apiGet<{
          recentEntries: Array<{
            id: string;
            content: string;
            type: 'voice' | 'text';
            createdAt: string;
            mood?: string;
            audioUrl?: string;
            themes?: string[];
            editable?: boolean;
          }>;
          insights: JournalInsight[];
          prompts: Array<{
            id: string;
            category: string;
            difficulty: 'gentle' | 'moderate' | 'deep';
            text: string;
            followUp?: string;
          }>;
          stats: {
            totalEntries: number;
            averageMood?: string;
            moodTrend?: 'improving' | 'declining' | 'stable';
            entriesThisWeek: number;
            topThemes: string[];
          };
        }>(entriesUi.chroniclePath(userId))
      );

      if (result?.ok && Array.isArray(result.data?.recentEntries)) {
        const transformedEntries: JournalEntry[] = (result.data.recentEntries ?? []).map((e) => ({
          id: e.id,
          content: e.content,
          mood: e.mood,
          themes: e.themes,
          createdAt: e.createdAt,
          source: e.type === 'voice' ? 'voice' : 'text',
          editable: e.editable === true,
        }));
        const insights = entriesUi.knownInsights(result.data.insights);
        return { greeting, timeContext, entries: transformedEntries, insights };
      }
    }
  } catch (error) {
    log.warn({ error }, 'Failed to load chronicle data');
  }

  const loadError = userId ? entriesUi.loadErrorOf(result) : 'signedOut';
  return { greeting, timeContext, entries: [], insights: [], loadError };
}
