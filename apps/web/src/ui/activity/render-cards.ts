import { t } from '../../i18n/index.js';
import { contentIcon } from '../icons/content-icons.js';
import {
  ACTION_ICONS,
  actionLabels,
  createActivitySvgIcon,
  statusLabels,
} from './dom-shell.js';
import type { ActionType, FerniAction } from './types.js';

function formatTypeLabel(action: FerniAction): string {
  const baseLabel = actionLabels()[action.type];
  if (action.request.target) {
    return `${baseLabel} to ${action.request.target}`;
  }
  return baseLabel;
}

function formatTime(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const diff = now.getTime() - date.getTime();

  // Less than 1 hour: show "Xm ago"
  if (diff < 60 * 60 * 1000) {
    const mins = Math.floor(diff / (60 * 1000));
    return mins <= 1 ? 'Just now' : `${mins}m ago`;
  }

  // Less than 24 hours: show time
  if (diff < 24 * 60 * 60 * 1000) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  // Otherwise: show date
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function groupByDate(actions: FerniAction[]): Record<string, FerniAction[]> {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);

  const groups = {
    Today: [] as FerniAction[],
    Yesterday: [] as FerniAction[],
    'This Week': [] as FerniAction[],
    Earlier: [] as FerniAction[],
  };

  for (const action of actions) {
    const date = new Date(action.createdAt);
    if (date >= today) {
      groups.Today.push(action);
    } else if (date >= yesterday) {
      groups.Yesterday.push(action);
    } else if (date >= weekAgo) {
      groups['This Week'].push(action);
    } else {
      groups.Earlier.push(action);
    }
  }

  return groups;
}

function createActionCard(action: FerniAction): HTMLElement {
  const card = document.createElement('div');
  card.className = 'activity-card';

  const header = document.createElement('div');
  header.className = 'activity-card__header';

  const iconWrapper = document.createElement('span');
  iconWrapper.className = 'activity-card__icon';
  iconWrapper.innerHTML = createActivitySvgIcon(ACTION_ICONS[action.type]);
  header.appendChild(iconWrapper);

  const typeLabel = document.createElement('span');
  typeLabel.className = 'activity-card__type';
  typeLabel.textContent = formatTypeLabel(action);
  header.appendChild(typeLabel);

  const time = document.createElement('span');
  time.className = 'activity-card__time';
  time.textContent = formatTime(action.createdAt);
  header.appendChild(time);

  card.appendChild(header);

  const status = document.createElement('div');
  status.className = 'activity-card__status';

  const statusDot = document.createElement('span');
  statusDot.className = `activity-card__status-dot activity-card__status-dot--${action.status}`;
  status.appendChild(statusDot);

  const statusText = document.createElement('span');
  statusText.textContent = statusLabels()[action.status];
  status.appendChild(statusText);

  card.appendChild(status);

  const description = document.createElement('div');
  description.className = 'activity-card__description';
  description.textContent = action.request.description;
  card.appendChild(description);

  if (action.execution?.resultSummary) {
    const result = document.createElement('div');
    result.className = 'activity-card__result';
    result.textContent = action.execution.resultSummary;
    card.appendChild(result);
  }

  return card;
}

function createGroup(label: string, actions: FerniAction[]): HTMLElement {
  const group = document.createElement('div');
  group.className = 'activity-group';

  const labelEl = document.createElement('div');
  labelEl.className = 'activity-group__label';
  labelEl.textContent = label;
  group.appendChild(labelEl);

  for (const action of actions) {
    const card = createActionCard(action);
    group.appendChild(card);
  }

  return group;
}

export function renderActivityEmpty(content: HTMLElement, activeFilter: ActionType | 'all'): void {
  const empty = document.createElement('div');
  empty.className = 'activity-empty';

  const icon = document.createElement('div');
  icon.className = 'activity-empty__icon';
  icon.innerHTML = contentIcon('clipboard', 48);
  empty.appendChild(icon);

  const text = document.createElement('p');
  text.className = 'activity-empty__text';
  text.textContent =
    activeFilter === 'all'
      ? 'No activity yet. Ask Ferni to call someone or send a message!'
      : `No ${actionLabels()[activeFilter].toLowerCase()} activity yet.`;
  empty.appendChild(text);

  content.appendChild(empty);
}

export function renderActivityError(content: HTMLElement): void {
  content.innerHTML = '';

  const empty = document.createElement('div');
  empty.className = 'activity-empty';

  const icon = document.createElement('div');
  icon.className = 'activity-empty__icon';
  icon.innerHTML = contentIcon('frown', 48);
  empty.appendChild(icon);

  const text = document.createElement('p');
  text.className = 'activity-empty__text';
  text.textContent = t('activity.error');
  empty.appendChild(text);

  content.appendChild(empty);
}

export function renderActivityList(
  content: HTMLElement,
  actions: FerniAction[],
  activeFilter: ActionType | 'all'
): void {
  content.innerHTML = '';

  const filtered =
    activeFilter === 'all' ? actions : actions.filter((a) => a.type === activeFilter);

  if (filtered.length === 0) {
    renderActivityEmpty(content, activeFilter);
    return;
  }

  const groups = groupByDate(filtered);

  for (const [label, groupActions] of Object.entries(groups)) {
    if (groupActions.length === 0) continue;

    const group = createGroup(label, groupActions);
    content.appendChild(group);
  }
}
