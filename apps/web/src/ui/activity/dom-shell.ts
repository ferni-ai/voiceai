import { t } from '../../i18n/index.js';
import type { ActionStatus, ActionType } from './types.js';

export const ACTION_ICONS: Record<ActionType, string> = {
  call: 'phone',
  text: 'message-square',
  email: 'mail',
  calendar: 'calendar',
  reminder: 'bell',
};

export const actionLabels = (): Record<ActionType, string> => ({
  call: t('activity.actionCall'),
  text: t('activity.actionText'),
  email: t('activity.actionEmail'),
  calendar: t('activity.actionCalendar'),
  reminder: t('activity.actionReminder'),
});

export const statusLabels = (): Record<ActionStatus, string> => ({
  requested: t('activity.statusPending'),
  in_progress: t('activity.statusInProgress'),
  completed: t('activity.statusCompleted'),
  failed: t('activity.statusFailed'),
  cancelled: t('activity.statusCancelled'),
});

export function createActivitySvgIcon(name: string): string {
  // Simple SVG icons (safe - no user content)
  const icons: Record<string, string> = {
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    phone:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z"/></svg>',
    'message-square':
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
    calendar:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>',
  };
  return icons[name] || '';
}

export function createActivityOfflineBanner(): HTMLElement {
  const banner = document.createElement('div');
  banner.className = 'activity-offline-banner';
  banner.style.display = 'none';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const icon = document.createElement('span');
  icon.className = 'activity-offline-banner__icon';
  icon.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 1l22 22M16.72 11.06A10.94 10.94 0 0119 12.55M5 12.55a10.94 10.94 0 015.17-2.39M10.71 5.05A16 16 0 0122.58 9M1.42 9a15.91 15.91 0 014.7-2.88M8.53 16.11a6 6 0 016.95 0M12 20h.01"/></svg>';
  banner.appendChild(icon);

  const text = document.createElement('span');
  text.textContent = t('activity.offline');
  banner.appendChild(text);

  return banner;
}

export function createActivityHeader(onClose: () => void): HTMLElement {
  const header = document.createElement('header');
  header.className = 'activity-panel__header';

  const title = document.createElement('h2');
  title.className = 'activity-panel__title';
  title.textContent = t('activity.title');
  header.appendChild(title);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'activity-panel__close';
  closeBtn.setAttribute('aria-label', t('activity.closeLabel'));
  closeBtn.innerHTML = createActivitySvgIcon('x');
  closeBtn.addEventListener('click', onClose);
  header.appendChild(closeBtn);

  return header;
}

function createFilterButton(
  filter: ActionType | 'all',
  label: string,
  activeFilter: ActionType | 'all',
  onSelect: (filter: ActionType | 'all') => void
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'activity-filter';
  if (filter === activeFilter) {
    btn.classList.add('activity-filter--active');
  }
  btn.setAttribute('data-filter', filter);
  btn.textContent = label;
  btn.addEventListener('click', () => onSelect(filter));
  return btn;
}

export function createActivityFilters(
  activeFilter: ActionType | 'all',
  onSelect: (filter: ActionType | 'all') => void
): HTMLElement {
  const filters = document.createElement('div');
  filters.className = 'activity-panel__filters';
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', t('activity.filterLabel'));

  const allBtn = createFilterButton('all', 'All', activeFilter, onSelect);
  filters.appendChild(allBtn);

  const types: ActionType[] = ['call', 'text', 'email', 'calendar', 'reminder'];
  for (const type of types) {
    const btn = createFilterButton(type, actionLabels()[type], activeFilter, onSelect);
    filters.appendChild(btn);
  }

  return filters;
}
