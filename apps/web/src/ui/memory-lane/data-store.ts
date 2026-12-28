/**
 * Data caching, API loading, and check-date persistence for Memory Lane UI.
 *
 * @module ui/memory-lane/data-store
 */

import { getAuthState } from '../../services/firebase-auth.service.js';
import { apiGet } from '../../utils/api.js';
import type {
  HighlightsResponse,
  Memory,
  OnThisDayResponse,
  TabId,
  TimelineGroup,
  TimelineResponse,
} from './types.js';

const STORAGE_KEY = 'ferni_memory_lane_last_check';

export interface MemoryLaneCache {
  highlights: Memory[];
  onThisDay: Memory[];
  timeline: TimelineGroup[];
  failedTab: TabId | null;
}

export function createMemoryLaneCache(): MemoryLaneCache {
  return {
    highlights: [],
    onThisDay: [],
    timeline: [],
    failedTab: null,
  };
}

export function getLastCheckDate(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveLastCheckDate(date: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, date);
  } catch {
    // Ignore
  }
}

export async function loadMemoriesForTab(
  cache: MemoryLaneCache,
  tabId: TabId,
  onWarn: (msg: string, meta: Record<string, unknown>) => void
): Promise<void> {
  if (!getAuthState().isAuthenticated) return;
  cache.failedTab = null;
  try {
    if (tabId === 'highlights' && cache.highlights.length === 0) {
      const response = await apiGet<HighlightsResponse>('/api/memories/highlights');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      cache.highlights = response.data?.memories ?? [];
    } else if (tabId === 'on-this-day' && cache.onThisDay.length === 0) {
      const response = await apiGet<OnThisDayResponse>('/api/memories/on-this-day');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      cache.onThisDay = response.data?.memories ?? [];
    } else if (tabId === 'timeline' && cache.timeline.length === 0) {
      const response = await apiGet<TimelineResponse>('/api/memories/timeline');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      cache.timeline = response.data?.groups ?? [];
    }
  } catch (err) {
    onWarn('Failed to load memory data', { error: String(err), tabId });
    cache.failedTab = tabId;
  }
}

export function applyReactionToCache(
  cache: MemoryLaneCache,
  memoryId: string,
  reaction: 'loved' | 'dismissed'
): void {
  const updateMemory = (memories: Memory[]) => {
    const memory = memories.find((m) => m.id === memoryId);
    if (memory) memory.userReaction = reaction;
    return reaction === 'dismissed' ? memories.filter((m) => m.id !== memoryId) : memories;
  };

  cache.highlights = updateMemory(cache.highlights);
  cache.onThisDay = updateMemory(cache.onThisDay);
  for (const group of cache.timeline) {
    group.memories = updateMemory(group.memories);
  }
}
