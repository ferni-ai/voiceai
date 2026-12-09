import { formatDate, t } from '../../i18n/index.js';
import { ICONS } from './icons.js';

export function formatTime(isoString: string): string {
  return formatDate(new Date(isoString), { hour: 'numeric', minute: '2-digit' });
}

export function formatEventTime(startTime: string, endTime: string): string {
  return `${formatTime(startTime)} - ${formatTime(endTime)}`;
}

export function formatDuration(start: string, end: string): string {
  const startDate = new Date(start);
  const endDate = new Date(end);
  const minutes = Math.round((endDate.getTime() - startDate.getTime()) / 60000);

  if (minutes < 60) return t('calendarView.minutesShort', { minutes });
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0
    ? t('calendarView.hoursMinutesShort', { hours, minutes: mins })
    : t('calendarView.hoursShort', { hours });
}

export function isToday(date: Date): boolean {
  const today = new Date();
  return (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  );
}

export function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) return str;
  return str.slice(0, maxLength - 1) + '...';
}

export function escapeHtml(text: unknown): string {
  const div = document.createElement('div');
  div.textContent = String(text ?? '');
  return div.innerHTML.replace(/"/g, '&quot;');
}

export function renderEmptyState(message: string): string {
  return `
    <div class="calendar-view__empty">
      <div class="calendar-view__empty-icon">${ICONS.sun}</div>
      <p>${message}</p>
    </div>
  `;
}
