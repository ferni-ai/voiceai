import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { escapeHtml } from './helpers.js';
import { ICONS } from './icons.js';
import {
  generateIntentions,
  generateMayaPatternNotice,
  getEventEmotionalContext,
  getWeekWithInsights,
  renderPracticeEvent,
  type PracticeWeekDayItem,
} from './practice-helpers.js';
import {
  MOMENTUM_KEYS,
  type CalendarEvent,
  type DayOverview,
  type PracticeViewAPIResponse,
  type WeekOverview,
} from './types.js';

export { generateMayaPatternNotice, getEventEmotionalContext };

export interface PracticeViewRenderInput {
  isLoading: boolean;
  apiData: PracticeViewAPIResponse | null;
  todayData: DayOverview | null;
  weekData: WeekOverview | null;
}

function renderWeekStrip(weekDays: PracticeWeekDayItem[]): string {
  return `
    <div class="calendar-view__practice-week" tabindex="0" role="region" aria-label="${t('calendarView.weekRegion')}">
      ${weekDays
        .map(
          (day) => `
        <div class="calendar-view__practice-day ${day.isToday ? 'calendar-view__practice-day--today' : ''}" data-date="${day.date}">
          <div class="calendar-view__practice-day-name">${day.shortName}</div>
          <div class="calendar-view__practice-day-num">${day.dayNum}</div>
          <div class="calendar-view__practice-day-indicators">
            ${day.hasEvent ? `<span class="calendar-view__practice-indicator calendar-view__practice-indicator--event" title="${t('calendarView.event')}"></span>` : ''}
            ${day.hasTask ? `<span class="calendar-view__practice-indicator calendar-view__practice-indicator--task" title="${t('calendarView.task')}"></span>` : ''}
            ${day.hasReminder ? `<span class="calendar-view__practice-indicator calendar-view__practice-indicator--reminder" title="${t('calendarView.reminder')}"></span>` : ''}
            ${day.hasHabit ? `<span class="calendar-view__practice-indicator calendar-view__practice-indicator--habit" title="${t('calendarView.habit')}"></span>` : ''}
          </div>
          <div class="calendar-view__practice-day-insight">${escapeHtml(day.insight ?? '')}</div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function renderIntentionsSection(
  intentions: Array<{
    id?: string;
    text: string;
    completed: boolean;
    insight?: string;
    insightPersona?: string;
  }>
): string {
  if (intentions.length === 0) return '';
  return `
    <div class="calendar-view__practice-section">
      <div class="calendar-view__practice-section-header">
        <span class="calendar-view__practice-section-eyebrow">${t('calendarView.intentions')}</span>
      </div>
      ${intentions
        .map(
          (intention) => `
        <div class="calendar-view__practice-intention">
          <div class="calendar-view__practice-intention-check">
            <input type="checkbox" ${intention.completed ? 'checked' : ''} ${intention.id ? `data-intention-id="${escapeHtml(intention.id)}"` : 'disabled'} aria-label="${escapeHtml(t('calendarView.markComplete', { text: intention.text }))}">
          </div>
          <div class="calendar-view__practice-intention-content">
            <span class="calendar-view__practice-intention-text">${escapeHtml(intention.text)}</span>
            ${
              intention.insight
                ? `<div class="calendar-view__practice-intention-insight">
                    <span class="calendar-view__practice-insight-persona">${escapeHtml(intention.insightPersona ?? '')}</span>
                    ${escapeHtml(intention.insight)}
                  </div>`
                : ''
            }
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function renderStatsSection(apiData: PracticeViewAPIResponse | null): string {
  const followThrough = apiData?.stats?.followThroughPercent;
  const habitsThisWeek = apiData?.stats?.habitsCompletedThisWeek;
  const momentumTrend = apiData?.stats?.momentumTrend;
  const hasRealStats =
    typeof followThrough === 'number' ||
    typeof habitsThisWeek === 'number' ||
    typeof momentumTrend === 'string';

  if (!hasRealStats) {
    return `
      <div class="calendar-view__practice-stats calendar-view__practice-stats--empty">
        <p class="calendar-view__practice-stats-empty-copy">${t('calendarView.progressMessage')}</p>
      </div>
    `;
  }

  return `
    <div class="calendar-view__practice-stats">
      <div class="calendar-view__practice-stat">
        <div class="calendar-view__practice-stat-value">${typeof followThrough === 'number' ? `${followThrough}%` : '—'}</div>
        <div class="calendar-view__practice-stat-label">${t('calendarView.followThrough')}</div>
      </div>
      <div class="calendar-view__practice-stat">
        <div class="calendar-view__practice-stat-value">${typeof habitsThisWeek === 'number' ? habitsThisWeek : '—'}</div>
        <div class="calendar-view__practice-stat-label">${t('calendarView.habitsThisWeek')}</div>
      </div>
      <div class="calendar-view__practice-stat">
        <div class="calendar-view__practice-stat-value">${typeof momentumTrend === 'string' ? t(MOMENTUM_KEYS[momentumTrend]) : '—'}</div>
        <div class="calendar-view__practice-stat-label">${t('calendarView.momentum')}</div>
      </div>
    </div>
  `;
}

function renderCrossPersonaInsights(apiData: PracticeViewAPIResponse | null): string {
  if (!apiData?.crossPersonaInsights?.length) return '';
  return `
    <div class="calendar-view__practice-insights">
      <div class="calendar-view__practice-section-header">
        <span class="calendar-view__practice-section-eyebrow">${t('calendarView.teamInsights')}</span>
      </div>
      ${apiData.crossPersonaInsights
        .slice(0, 2)
        .map(
          (insight) => `
        <div class="calendar-view__practice-whisper">
          <div class="calendar-view__practice-whisper-persona">
            <div class="calendar-view__practice-persona-dot" style="background: var(--color-${/^[a-z]+$/.test(insight.persona) ? insight.persona : 'ferni'}, var(--color-ferni))"></div>
            <span>${escapeHtml(
              t(
                insight.type === 'notice'
                  ? 'calendarView.personaNotices'
                  : insight.type === 'celebrate'
                    ? 'calendarView.personaCelebrates'
                    : 'calendarView.personaSuggests',
                { persona: insight.persona.charAt(0).toUpperCase() + insight.persona.slice(1) }
              )
            )}</span>
          </div>
          <p class="calendar-view__practice-whisper-text">"${escapeHtml(insight.message)}"</p>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function renderPracticeView(input: PracticeViewRenderInput): string {
  if (input.isLoading) {
    return `
      <div class="calendar-view__practice calendar-view__practice--loading">
        <div class="calendar-view__practice-loading">
          <div class="calendar-view__practice-loading-spinner"></div>
          <span>${t('calendarView.jordanIsOrganizingYourWeek')}</span>
        </div>
      </div>
    `;
  }

  const { apiData, todayData, weekData } = input;
  const weekDays: PracticeWeekDayItem[] = apiData?.week
    ? apiData.week.map((day) => ({
        date: day.date,
        shortName: day.shortName,
        dayNum: day.dayNum,
        isToday: day.isToday,
        hasEvent: day.events.length > 0,
        hasTask: day.tasks.length > 0,
        hasReminder: day.reminders.length > 0,
        hasHabit: day.habits.length > 0,
        insight: day.insight,
      }))
    : getWeekWithInsights(new Date(), weekData);

  const todayEvents: CalendarEvent[] = apiData?.todayEvents
    ? apiData.todayEvents.map((event) => ({
        id: event.id,
        title: event.title,
        startTime: event.startTime,
        endTime: event.endTime,
        location: event.location,
        isAllDay: event.isAllDay ?? false,
        status: (event.status as 'confirmed' | 'tentative' | 'cancelled') ?? 'confirmed',
      }))
    : todayData?.events || [];

  const intentions = apiData?.intentions || generateIntentions();
  const mayaNotices = apiData
    ? apiData.mayaNotices?.message
    : generateMayaPatternNotice(weekData);

  const todayEventsMarkup =
    todayEvents.length > 0
      ? `<div class="calendar-view__practice-section">
          <div class="calendar-view__practice-section-header">
            <span class="calendar-view__practice-section-eyebrow">${t('calendarView.today')}</span>
            <span class="calendar-view__practice-section-count">${tp('calendarView.eventCount', todayEvents.length)}</span>
          </div>
          ${todayEvents.map((event) => renderPracticeEvent(event)).join('')}
        </div>`
      : `<div class="calendar-view__practice-clear">
          <div class="calendar-view__practice-clear-icon">${ICONS.sun}</div>
          <div class="calendar-view__practice-clear-text">
            <strong>${t('calendarView.clearDayAhead')}</strong>
            <span>${t('calendarView.spaceForWhatMatters')}</span>
          </div>
        </div>`;

  return `
    <div class="calendar-view__practice">
      <div class="calendar-view__practice-persona">
        <div class="calendar-view__practice-persona-dot" style="background: var(--color-jordan, #c4856a)"></div>
        <span class="calendar-view__practice-persona-name">${t('calendarView.jordanOrchestrates')}</span>
      </div>
      ${renderWeekStrip(weekDays)}
      <div class="calendar-view__practice-today">
        ${todayEventsMarkup}
        ${renderIntentionsSection(intentions)}
        ${
          mayaNotices
            ? `<div class="calendar-view__practice-whisper">
                <div class="calendar-view__practice-whisper-persona">
                  <div class="calendar-view__practice-persona-dot" style="background: var(--color-maya, #a67a6a)"></div>
                  <span>${t('calendarView.mayaNotices')}</span>
                </div>
                <p class="calendar-view__practice-whisper-text">"${escapeHtml(mayaNotices)}"</p>
              </div>`
            : ''
        }
      </div>
      ${renderStatsSection(apiData)}
      ${renderCrossPersonaInsights(apiData)}
    </div>
  `;
}
