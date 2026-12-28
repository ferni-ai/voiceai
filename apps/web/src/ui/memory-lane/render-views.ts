/**
 * Tab content and memory card renderers for Memory Lane UI.
 *
 * @module ui/memory-lane/render-views
 */

import { t } from '../../i18n/index.js';
import { createEmptyState } from '../components/empty-state.js';
import { getMemoryMoodIcon } from '../icons/shared-icons.js';
import { ICONS } from './icons.js';
import type { Memory, TabId, TimelineGroup } from './types.js';

export type ReactionHandler = (
  memoryId: string,
  reaction: 'loved' | 'dismissed',
  button: HTMLButtonElement
) => void;

export interface RenderCallbacks {
  onClose: () => void;
  onReaction: ReactionHandler;
}

function formatMemoryDate(isoDate: string, yearAgo: number, showYearsAgo: boolean): string {
  const date = new Date(isoDate);
  const month = date.toLocaleString('default', { month: 'short' });
  const day = date.getDate();

  if (showYearsAgo && yearAgo > 0) {
    const yearsText = yearAgo === 1 ? '1 year ago' : `${yearAgo} years ago`;
    return `${month} ${day}, ${yearsText}`;
  }

  if (yearAgo === 0) {
    return t('memoryLane.earlierThisYear');
  }

  return `${month} ${day}, ${date.getFullYear()}`;
}

function createMemoryCard(
  memory: Memory,
  onReaction: ReactionHandler,
  showYearsAgo = false
): HTMLElement {
  const card = document.createElement('div');
  card.className = `memory-lane-card memory-lane-card--${memory.emotionalTone}`;
  card.setAttribute('data-memory-id', memory.id);

  const dateBadge = document.createElement('div');
  dateBadge.className = 'memory-lane-card__date';
  dateBadge.textContent = formatMemoryDate(memory.occurredAt, memory.yearAgo, showYearsAgo);
  card.appendChild(dateBadge);

  const icon = document.createElement('span');
  icon.className = 'memory-lane-card__icon';
  icon.innerHTML = getMemoryMoodIcon(memory.emotionalTone);
  icon.setAttribute('aria-hidden', 'true');
  card.appendChild(icon);

  const content = document.createElement('p');
  content.className = 'memory-lane-card__content';
  content.textContent = memory.content;
  card.appendChild(content);

  if (memory.personaName) {
    const persona = document.createElement('span');
    persona.className = 'memory-lane-card__persona';
    persona.textContent = t('memoryLane.withPersona', { personaName: memory.personaName });
    card.appendChild(persona);
  }

  const reactions = document.createElement('div');
  reactions.className = 'memory-lane-card__reactions';

  const loveBtn = document.createElement('button');
  loveBtn.className = 'memory-lane-card__reaction';
  if (memory.userReaction === 'loved') {
    loveBtn.classList.add('memory-lane-card__reaction--active');
  }
  loveBtn.innerHTML = memory.userReaction === 'loved' ? ICONS.heartFilled : ICONS.heart;
  loveBtn.setAttribute('aria-label', t('memoryLane.loveLabel'));
  loveBtn.setAttribute('title', t('memoryLane.loveTitle'));
  loveBtn.addEventListener('click', () => onReaction(memory.id, 'loved', loveBtn));

  const dismissBtn = document.createElement('button');
  dismissBtn.className = 'memory-lane-card__reaction memory-lane-card__reaction--dismiss';
  dismissBtn.innerHTML = ICONS.x;
  dismissBtn.setAttribute('aria-label', t('memoryLane.dismissLabel'));
  dismissBtn.setAttribute('title', t('memoryLane.dismissTitle'));
  dismissBtn.addEventListener('click', () => onReaction(memory.id, 'dismissed', dismissBtn));

  reactions.appendChild(loveBtn);
  reactions.appendChild(dismissBtn);
  card.appendChild(reactions);

  return card;
}

function renderEmptyState(
  container: HTMLElement,
  tab: TabId,
  failedTab: TabId | null,
  onClose: () => void
): void {
  const failed = failedTab === tab;
  if (tab === 'on-this-day' || failed) {
    const empty = document.createElement('div');
    empty.className = failed ? 'memory-lane-empty memory-lane-error' : 'memory-lane-empty';

    const text = document.createElement('p');
    text.className = 'memory-lane-empty__text';
    text.textContent = failed ? t('memoryLane.loadError') : t('memoryLane.emptyOnThisDay');

    const subtext = document.createElement('p');
    subtext.className = 'memory-lane-empty__subtext';
    subtext.textContent = failed ? '' : t('memoryLane.emptyOnThisDaySubtext');

    empty.appendChild(text);
    empty.appendChild(subtext);
    container.appendChild(empty);
    return;
  }

  const emptyState = createEmptyState('memory-lane', {
    compact: true,
    actionLabel: t('emptyState.talkToFerni'),
    onAction: () => {
      onClose();
      window.dispatchEvent(
        new CustomEvent('ferni:start-conversation', {
          detail: { personaId: 'ferni' },
        })
      );
    },
  });
  container.appendChild(emptyState);
}

export function renderMemoryList(
  container: HTMLElement,
  memories: Memory[],
  failedTab: TabId | null,
  callbacks: RenderCallbacks
): void {
  if (memories.length === 0) {
    renderEmptyState(container, 'highlights', failedTab, callbacks.onClose);
    return;
  }

  const list = document.createElement('div');
  list.className = 'memory-lane-list';

  for (const memory of memories) {
    list.appendChild(createMemoryCard(memory, callbacks.onReaction));
  }

  container.appendChild(list);
}

export function renderOnThisDay(
  container: HTMLElement,
  memories: Memory[],
  failedTab: TabId | null,
  callbacks: RenderCallbacks
): void {
  if (memories.length === 0) {
    renderEmptyState(container, 'on-this-day', failedTab, callbacks.onClose);
    return;
  }

  const today = new Date();
  const dateHeader = document.createElement('div');
  dateHeader.className = 'memory-lane-date-header';
  dateHeader.textContent = today.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
  });
  container.appendChild(dateHeader);

  const list = document.createElement('div');
  list.className = 'memory-lane-list';

  for (const memory of memories) {
    list.appendChild(createMemoryCard(memory, callbacks.onReaction, true));
  }

  container.appendChild(list);
}

export function renderTimeline(
  container: HTMLElement,
  groups: TimelineGroup[],
  failedTab: TabId | null,
  callbacks: RenderCallbacks
): void {
  if (groups.length === 0) {
    renderEmptyState(container, 'timeline', failedTab, callbacks.onClose);
    return;
  }

  const timeline = document.createElement('div');
  timeline.className = 'memory-lane-timeline';

  for (const group of groups) {
    const groupEl = document.createElement('div');
    groupEl.className = 'memory-lane-timeline__group';

    const groupHeader = document.createElement('div');
    groupHeader.className = 'memory-lane-timeline__header';
    groupHeader.textContent = group.label;
    groupEl.appendChild(groupHeader);

    for (const memory of group.memories) {
      groupEl.appendChild(createMemoryCard(memory, callbacks.onReaction));
    }

    timeline.appendChild(groupEl);
  }

  container.appendChild(timeline);
}
