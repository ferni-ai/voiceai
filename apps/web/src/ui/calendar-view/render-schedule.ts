import { formatDate, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import {
  escapeHtml,
  formatDuration,
  formatTime,
  isToday,
  renderEmptyState,
  truncate,
} from './helpers.js';
import { ICONS } from './icons.js';
import type { CalendarEvent, DayOverview, WeekOverview } from './types.js';

export function renderSyncStatus(isConnected: boolean, showExternalEvents: boolean): string {
  if (isConnected) {
    return `
      <div class="calendar-view__sync-status calendar-view__sync-status--connected">
        <div class="calendar-view__sync-info">
          <span class="calendar-view__sync-dot"></span>
          <span>${t('calendarView.googleCalendarSynced')}</span>
        </div>
        <label class="calendar-view__sync-toggle">
          <input type="checkbox" ${showExternalEvents ? 'checked' : ''} data-action="toggle-external">
          <span>${t('calendarView.showEvents')}</span>
        </label>
      </div>
    `;
  }

  return `
    <div class="calendar-view__sync-status">
      <div class="calendar-view__sync-info">
        <span class="calendar-view__sync-hint">${t('calendarView.syncYourCalendarToSeeEvents')}</span>
      </div>
      <button class="calendar-view__sync-btn" data-action="connect-google">
        ${ICONS.link}
        <span>${t('common.connect')}</span>
      </button>
    </div>
  `;
}

export function renderTodayView(todayData: DayOverview | null): string {
  if (!todayData) {
    return renderEmptyState(t('calendarView.noEventsToday'));
  }

  const events = todayData.events || [];
  if (events.length === 0) {
    return `
      <div class="calendar-view__summary calendar-view__summary--clear">
        <div class="calendar-view__summary-icon">${ICONS.sun}</div>
        <div class="calendar-view__summary-text">
          <strong>${t('calendarView.clearDayAhead')}</strong>
          <span>${t('calendarView.noMeetingsScheduled')}</span>
        </div>
      </div>
      ${renderEmptyState(t('calendarView.calendarIsOpen'))}
    `;
  }

  const summaryClass = todayData.isOverloaded ? 'calendar-view__summary--busy' : '';
  const summaryIcon = todayData.isOverloaded ? ICONS.alertTriangle : ICONS.clock;
  const summaryText = tp(
    todayData.isOverloaded ? 'calendarView.heavyDayMeetings' : 'calendarView.meetingsToday',
    todayData.totalMeetings
  );

  const freeHours = Math.round(todayData.freeTimeMinutes / 60);
  const freeText =
    freeHours > 0
      ? t('calendarView.freeTimeHours', { hours: freeHours })
      : t('calendarView.backToBackMeetings');

  return `
    <div class="calendar-view__summary ${summaryClass}">
      <div class="calendar-view__summary-icon">${summaryIcon}</div>
      <div class="calendar-view__summary-text">
        <strong>${summaryText}</strong>
        <span>${freeText}</span>
      </div>
    </div>

    <div class="calendar-view__events">
      ${events.map((event) => renderEvent(event)).join('')}
    </div>
  `;
}

export function renderWeekView(weekData: WeekOverview | null): string {
  if (!weekData?.days) {
    return renderEmptyState(t('calendarView.noEventsThisWeek'));
  }

  const days = weekData.days;
  const totalMeetings = weekData.totalMeetings || 0;
  if (totalMeetings === 0) {
    return renderEmptyState(t('calendarView.weekIsOpen'));
  }

  const busiestDay = weekData.busiestDay;
  const summaryText = busiestDay
    ? tp('calendarView.meetingsThisWeekBusiest', totalMeetings, { day: busiestDay.day })
    : tp('calendarView.meetingsThisWeek', totalMeetings);

  return `
    <div class="calendar-view__summary">
      <div class="calendar-view__summary-icon">${ICONS.calendar}</div>
      <div class="calendar-view__summary-text">
        <strong>${t('calendarView.weekOverview')}</strong>
        <span>${summaryText}</span>
      </div>
    </div>

    <div class="calendar-view__week">
      ${days.map((day) => renderDayCard(day)).join('')}
    </div>
  `;
}

export function renderMonthView(
  currentDate: Date,
  todayData: DayOverview | null,
  weekData: WeekOverview | null
): string {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthName = formatDate(currentDate, { month: 'long' });

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startingDay = firstDay.getDay();

  const today = new Date();
  const isCurrentMonth = today.getMonth() === month && today.getFullYear() === year;
  const todayDate = today.getDate();

  const dayNames = Array.from({ length: 7 }, (_, i) =>
    formatDate(new Date(2024, 0, 7 + i), { weekday: 'short' })
  );

  const monthEvents = getMonthEvents(year, month, todayData, weekData);

  let gridCells = '';
  let dayCount = 1;

  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 7; col++) {
      const cellIndex = row * 7 + col;
      if (cellIndex < startingDay || dayCount > daysInMonth) {
        gridCells += `<div class="calendar-view__grid-cell calendar-view__grid-cell--empty"></div>`;
      } else {
        const isTodayCell = isCurrentMonth && dayCount === todayDate;
        const dayEvents = monthEvents.filter((e) => new Date(e.startTime).getDate() === dayCount);
        const hasEvents = dayEvents.length > 0;

        const cellClasses = [
          'calendar-view__grid-cell',
          isTodayCell ? 'calendar-view__grid-cell--today' : '',
          hasEvents ? 'calendar-view__grid-cell--has-events' : '',
        ]
          .filter(Boolean)
          .join(' ');

        gridCells += `
          <div class="${cellClasses}" data-date="${year}-${String(month + 1).padStart(2, '0')}-${String(dayCount).padStart(2, '0')}">
            <span class="calendar-view__grid-day">${dayCount}</span>
            ${hasEvents ? `<span class="calendar-view__grid-dot"></span>` : ''}
          </div>
        `;
        dayCount++;
      }
    }
    if (dayCount > daysInMonth) break;
  }

  return `
    <div class="calendar-view__month">
      <div class="calendar-view__month-nav">
        <button aria-label="${t('accessibility.previousMonth')}" class="calendar-view__month-btn" data-action="prev-month">
          ${ICONS.chevronLeft}
        </button>
        <div class="calendar-view__month-label">
          <span class="calendar-view__month-name">${monthName}</span>
          <span class="calendar-view__month-year">${year}</span>
        </div>
        <button aria-label="${t('accessibility.nextMonth')}" class="calendar-view__month-btn" data-action="next-month">
          ${ICONS.chevronRight}
        </button>
      </div>

      <div class="calendar-view__grid-header">
        ${dayNames.map((d) => `<div class="calendar-view__grid-header-cell">${d}</div>`).join('')}
      </div>

      <div class="calendar-view__grid">
        ${gridCells}
      </div>

      <div class="calendar-view__month-footer">
        <button class="calendar-view__today-btn" data-action="go-today">
          ${t('common.today')}
        </button>
      </div>
    </div>
  `;
}

function getMonthEvents(
  year: number,
  month: number,
  todayData: DayOverview | null,
  weekData: WeekOverview | null
): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  if (todayData?.events) events.push(...todayData.events);
  if (weekData?.days) {
    for (const day of weekData.days) {
      if (day.events) events.push(...day.events);
    }
  }
  return events.filter((e) => {
    const date = new Date(e.startTime);
    return date.getMonth() === month && date.getFullYear() === year;
  });
}

function renderDayCard(day: DayOverview): string {
  const date = new Date(day.date);
  const isTodayDay = isToday(date);
  const dayName = formatDate(date, { weekday: 'short' });
  const dayNum = date.getDate();
  const eventCount = day.totalMeetings || 0;
  const events = day.events || [];

  const statusClass = day.isOverloaded
    ? 'calendar-view__day--busy'
    : eventCount === 0
      ? 'calendar-view__day--clear'
      : '';

  return `
    <div class="calendar-view__day ${statusClass} ${isTodayDay ? 'calendar-view__day--today' : ''}">
      <div class="calendar-view__day-header">
        <span class="calendar-view__day-name">${dayName}</span>
        <span class="calendar-view__day-num">${dayNum}</span>
      </div>
      <div class="calendar-view__day-content">
        ${eventCount === 0 ? `<span class="calendar-view__day-empty">${t('calendarView.free')}</span>` : ''}
        ${events
          .slice(0, 3)
          .map(
            (e) => `
          <div class="calendar-view__mini-event" title="${escapeHtml(e.title)}">
            <span class="calendar-view__mini-time">${formatTime(e.startTime)}</span>
            <span class="calendar-view__mini-title">${escapeHtml(truncate(e.title, 20))}</span>
          </div>
        `
          )
          .join('')}
        ${events.length > 3 ? `<span class="calendar-view__day-more">${t('calendarView.moreEvents', { count: events.length - 3 })}</span>` : ''}
      </div>
    </div>
  `;
}

function renderEvent(event: CalendarEvent): string {
  const startTime = formatTime(event.startTime);
  const endTime = formatTime(event.endTime);
  const duration = formatDuration(event.startTime, event.endTime);

  return `
    <div class="calendar-view__event" data-event-id="${event.id}">
      <div class="calendar-view__event-time">
        <span class="calendar-view__event-start">${startTime}</span>
        <span class="calendar-view__event-end">${endTime}</span>
      </div>
      <div class="calendar-view__event-details">
        <h4 class="calendar-view__event-title">${escapeHtml(event.title)}</h4>
        <div class="calendar-view__event-meta">
          <span class="calendar-view__event-duration">${ICONS.clock} ${duration}</span>
          ${event.location ? `<span class="calendar-view__event-location">${ICONS.mapPin} ${escapeHtml(truncate(event.location, 30))}</span>` : ''}
        </div>
      </div>
    </div>
  `;
}
