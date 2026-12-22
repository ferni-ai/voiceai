/**
 * Conversation Memory Tab Renderers
 *
 * Renders the Conversations, Remembered Details, and Topics tabs inside
 * the conversation memory browser modal.
 *
 * @module conversation-memory/render-tabs
 */

import { t } from '../../i18n/index.js';
import { escapeHtml } from './api.js';
import { MEMORY_ICONS } from './render-shell.js';
import type { Conversation, ConversationContext } from './types.js';

export function renderConversationsView(
  container: HTMLElement,
  conversations: Conversation[],
  searchQuery: string,
  onSelect: (conv: Conversation) => void
): void {
  let filtered = conversations;

  if (searchQuery) {
    filtered = conversations.filter(
      (c) =>
        (c.summary?.toLowerCase().includes(searchQuery) ?? false) ||
        c.topics.some((topic) => topic.toLowerCase().includes(searchQuery))
    );
  }

  if (filtered.length === 0) {
    const emptyMessage = searchQuery
      ? t('memoryBrowser.empty.noResults')
      : t('memoryBrowser.empty.conversations');

    container.innerHTML = `
      <div class="memory-empty" role="status">
        <div class="memory-empty__icon" aria-hidden="true">${MEMORY_ICONS.brain}</div>
        <p class="memory-empty__text">${emptyMessage}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="memory-conversations">
      ${filtered.map((conv, i) => renderConversationItemHtml(conv, i === filtered.length - 1)).join('')}
    </div>
  `;

  container.querySelectorAll('.memory-conversation').forEach((el, i) => {
    el.addEventListener('click', () => {
      const conv = filtered[i];
      if (conv) {
        onSelect(conv);
      }

      container
        .querySelectorAll('.memory-conversation')
        .forEach((c) => c.classList.remove('selected'));
      el.classList.add('selected');
    });
  });
}

function renderConversationItemHtml(conv: Conversation, isLast: boolean): string {
  const date = new Date(conv.startedAt);
  const dateStr = date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const timeStr = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  return `
    <div class="memory-conversation" data-id="${conv.id}">
      <div class="memory-conversation__timeline">
        <div class="memory-conversation__dot"></div>
        ${!isLast ? '<div class="memory-conversation__line"></div>' : ''}
      </div>
      <div class="memory-conversation__content">
        <div class="memory-conversation__date">${dateStr} ${t('conversationMemory.atTime', 'at')} ${timeStr}</div>
        <div class="memory-conversation__summary">${conv.summary || t('conversationMemory.conversationFallback', 'Conversation')}</div>
        ${
          conv.topics.length > 0
            ? `
          <div class="memory-conversation__topics">
            ${conv.topics
              .slice(0, 3)
              .map((topic) => `<span class="memory-topic-tag">${topic}</span>`)
              .join('')}
            ${conv.topics.length > 3 ? `<span class="memory-topic-tag">+${conv.topics.length - 3}</span>` : ''}
          </div>
        `
            : ''
        }
        <div class="memory-conversation__meta">
          <span>${t('memoryBrowser.turnCount', { count: conv.turnCount })}</span>
        </div>
      </div>
    </div>
  `;
}

export function renderRememberedView(
  container: HTMLElement,
  context: ConversationContext | null
): void {
  const details = context?.rememberedDetails ?? [];

  if (details.length === 0) {
    container.innerHTML = `
      <div class="memory-empty" role="status">
        <div class="memory-empty__icon" aria-hidden="true">${MEMORY_ICONS.heart}</div>
        <p class="memory-empty__text">${t('memoryBrowser.empty.remembered')}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="memory-details">
      ${details
        .map(
          (detail) => `
        <div class="memory-detail">
          <div class="memory-detail__icon" aria-hidden="true">${MEMORY_ICONS.heart}</div>
          <div class="memory-detail__content">
            <div class="memory-detail__text">${escapeHtml(detail)}</div>
            <div class="memory-detail__source">${t('memoryBrowser.learnedFrom')}</div>
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function renderTopicsView(
  container: HTMLElement,
  conversations: Conversation[],
  onTopicClick: (topic: string) => void
): void {
  const topicCounts = new Map<string, number>();
  for (const conv of conversations) {
    for (const topic of conv.topics) {
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }
  }

  const sortedTopics = Array.from(topicCounts.entries()).sort((a, b) => b[1] - a[1]);

  if (sortedTopics.length === 0) {
    container.innerHTML = `
      <div class="memory-empty" role="status">
        <div class="memory-empty__icon" aria-hidden="true">${MEMORY_ICONS.brain}</div>
        <p class="memory-empty__text">${t('memoryBrowser.empty.topics')}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="memory-topics-grid">
      ${sortedTopics
        .map(
          ([topic, count]) => `
        <button class="memory-topic-pill" data-topic="${topic}">
          ${topic}
          <span class="memory-topic-pill__count">${count}</span>
        </button>
      `
        )
        .join('')}
    </div>
  `;

  container.querySelectorAll('.memory-topic-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      const topic = (pill as HTMLElement).dataset.topic;
      if (topic) {
        onTopicClick(topic);
      }
    });
  });
}
