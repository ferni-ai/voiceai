/**
 * Conversation Memory API & Utilities
 *
 * Network fetchers and pure formatting/debounce utilities for the
 * conversation memory browser.
 *
 * @module conversation-memory/api
 */

import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import type { Conversation, ConversationContext, ConversationMemory } from './types.js';

const log = createLogger('ConversationMemory');

export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  ms: number
): (...args: Args) => void {
  let timeoutId: ReturnType<typeof setTimeout>;
  return (...args: Args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), ms);
  };
}

export async function fetchMemory(): Promise<ConversationMemory | null> {
  try {
    const response = await apiGet<ConversationMemory>('/api/voice/memory');
    if (!response.ok || !response.data) return null;
    return response.data;
  } catch (error) {
    log.error('Failed to fetch memory:', error);
    return null;
  }
}

export async function fetchConversations(limit = 20): Promise<Conversation[]> {
  try {
    const response = await apiGet<{ conversations?: Conversation[] }>(
      `/api/voice/memory/conversations?limit=${limit}`
    );
    if (!response.ok || !response.data) return [];
    return response.data.conversations ?? [];
  } catch (error) {
    log.error('Failed to fetch conversations:', error);
    return [];
  }
}

export async function fetchContext(): Promise<ConversationContext | null> {
  try {
    const response = await apiGet<ConversationContext>('/api/voice/memory/context');
    if (!response.ok || !response.data) return null;
    return response.data;
  } catch (error) {
    log.error('Failed to fetch context:', error);
    return null;
  }
}

/** Escape HTML to prevent XSS */
export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}
