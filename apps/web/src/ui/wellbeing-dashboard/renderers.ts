/**
 * Wellbeing Dashboard Section Renderers
 *
 * @module wellbeing-dashboard/renderers
 */

import { formatDate, t } from '../../i18n/index.js';
import { renderDimensionCard, renderQuiet, type DimensionCard } from '../wellbeing-cards.js';
import { ICONS } from './icons.js';
import type {
  Achievement,
  DashboardData,
  MoodCalendarEntry,
  Prediction,
  WellbeingData,
} from './types.js';

export function buildModalHtml(): string {
  return `
    <div class="wellbeing-modal-backdrop"></div>
    <div class="wellbeing-modal">
      <header class="wellbeing-modal__header">
        <p class="wellbeing-modal__eyebrow">${t('wellbeing.yourWellbeing')}</p>
        <h2 id="wellbeing-title" class="wellbeing-modal__title">${t('wellbeing.stateOfMe')}</h2>
        <p class="wellbeing-modal__subtitle">${t('wellbeing.howYouveBeenFeeling')}</p>
        <button class="wellbeing-modal__close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </header>
      <div class="wellbeing-modal__content" id="wellbeing-content">
        <div class="wellbeing-loading">
          <div class="wellbeing-spinner"></div>
        </div>
      </div>
      <footer class="wellbeing-modal__footer">
        <span class="wellbeing-modal__footer-info" id="wellbeing-footer-info"></span>
        <button class="wellbeing-btn" data-action="close">${t('common.done')}</button>
      </footer>
    </div>
  `;
}

function renderScoreSection(overall: WellbeingData): string {
  const circumference = 2 * Math.PI * 60;
  const progress = (overall.overallScore / 100) * circumference;
  const offset = circumference - progress;

  const color =
    overall.overallScore >= 70
      ? 'var(--color-ferni)'
      : overall.overallScore >= 50
        ? 'var(--color-jack)'
        : 'var(--color-maya)';

  const trendIcon =
    overall.trend === 'improving'
      ? ICONS.trendUp
      : overall.trend === 'declining'
        ? ICONS.trendDown
        : '';
  const trendText = t(
    overall.trend === 'improving'
      ? 'wellbeing.improving'
      : overall.trend === 'declining'
        ? 'wellbeing.declining'
        : 'wellbeing.stable'
  );

  return `
    <div class="wellbeing-score-section">
      <div class="wellbeing-score-ring">
        <svg width="160" height="160" viewBox="0 0 160 160">
          <circle
            class="wellbeing-score-ring__background"
            cx="80" cy="80" r="60"
          />
          <circle
            class="wellbeing-score-ring__progress"
            cx="80" cy="80" r="60"
            stroke="${color}"
            stroke-dasharray="${circumference}"
            stroke-dashoffset="${offset}"
          />
        </svg>
        <div class="wellbeing-score-ring__value">
          <span class="wellbeing-score-ring__number">${overall.overallScore}</span>
          <span class="wellbeing-score-ring__label">${t('wellbeing.wellbeing')}</span>
        </div>
      </div>
      <div class="wellbeing-score-trend wellbeing-score-trend--${overall.trend}">
        ${trendIcon} ${trendText}
      </div>
    </div>
  `;
}

function renderDimensions(dimensions: DimensionCard[]): string {
  return `
    <div class="wellbeing-dimensions">
      ${dimensions.map((dim) => renderDimensionCard(dim)).join('')}
    </div>
  `;
}

function renderCalendar(calendar: MoodCalendarEntry[], emptyHintFontSize: string): string {
  // Narrow weekday initials in the current locale, Sunday first (matches getDay())
  const days = Array.from({ length: 7 }, (_, i) =>
    formatDate(new Date(2024, 0, 7 + i), { weekday: 'narrow' })
  );

  // Handle empty calendar - show empty state
  if (!calendar || calendar.length === 0) {
    return `
      <div class="wellbeing-calendar-section">
        <div class="wellbeing-calendar">
          ${days.map((d) => `<div class="wellbeing-calendar__day-label">${d}</div>`).join('')}
          ${Array(28)
            .fill(null)
            .map(() => '<div class="wellbeing-calendar__cell wellbeing-calendar__cell--empty"></div>')
            .join('')}
        </div>
        <p style="text-align: center; color: var(--color-text-muted); font-size: ${emptyHintFontSize}; margin-top: var(--space-2, 8px);">
          ${t('wellbeing.keepChatting')}
        </p>
      </div>
    `;
  }

  // Get CSS class for score level (uses CSS variables for theming)
  const getScoreClass = (score: number): string => {
    if (score >= 0.7) return 'wellbeing-calendar__cell--high';
    if (score >= 0.5) return 'wellbeing-calendar__cell--medium';
    if (score >= 0.3) return 'wellbeing-calendar__cell--low';
    return 'wellbeing-calendar__cell--very-low';
  };

  // Pad to start on correct day
  const firstEntry = calendar[0];
  if (!firstEntry) return '';
  const firstDate = new Date(firstEntry.date);
  const startPadding = firstDate.getDay();
  const paddedCalendar: Array<MoodCalendarEntry | null> = Array<MoodCalendarEntry | null>(
    startPadding
  )
    .fill(null)
    .concat(calendar);

  return `
    <div class="wellbeing-calendar-section">
      <div class="wellbeing-calendar">
        ${days.map((d) => `<div class="wellbeing-calendar__day-label">${d}</div>`).join('')}
        ${paddedCalendar
          .map((entry) => {
            if (!entry) {
              return '<div class="wellbeing-calendar__cell wellbeing-calendar__cell--empty"></div>';
            }
            return `
            <div
              class="wellbeing-calendar__cell ${getScoreClass(entry.score)}"
              title="${formatDate(new Date(entry.date))}: ${Math.round(entry.score * 100)}%"
            ></div>
          `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderAchievements(achievements: Achievement[]): string {
  return `
    <div class="wellbeing-achievements">
      ${achievements
        .map(
          (a) => `
        <div class="wellbeing-achievement" title="${a.description}">
          <span class="wellbeing-achievement__icon">${a.icon}</span>
          <span class="wellbeing-achievement__title">${a.title}</span>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function renderPrediction(prediction: Prediction): string {
  const riskGroup =
    prediction.riskFactors.length > 0
      ? `
        <div class="wellbeing-prediction__factor-group">
          <div class="wellbeing-prediction__factor-title wellbeing-prediction__factor-title--risk">
            ${t('wellbeing.watchFor')}
          </div>
          <ul class="wellbeing-prediction__factor-list">
            ${prediction.riskFactors
              .map(
                (f) => `
              <li class="wellbeing-prediction__factor-item">• ${f}</li>
            `
              )
              .join('')}
          </ul>
        </div>`
      : '';
  const protectiveGroup =
    prediction.protectiveFactors.length > 0
      ? `
        <div class="wellbeing-prediction__factor-group">
          <div class="wellbeing-prediction__factor-title wellbeing-prediction__factor-title--protective">
            ${t('wellbeing.helpingYou')}
          </div>
          <ul class="wellbeing-prediction__factor-list">
            ${prediction.protectiveFactors
              .map(
                (f) => `
              <li class="wellbeing-prediction__factor-item">• ${f}</li>
            `
              )
              .join('')}
          </ul>
        </div>`
      : '';

  return `
    <div class="wellbeing-prediction">
      <div class="wellbeing-prediction__forecast">${prediction.nextWeekForecast}</div>
      <div class="wellbeing-prediction__factors">
        ${riskGroup}
        ${protectiveGroup}
      </div>
    </div>
  `;
}

export function renderDashboardSections(data: DashboardData, emptyHintFontSize: string): string {
  return `
    ${renderScoreSection(data.overall)}
    <h3 class="wellbeing-section-title">${t('wellbeing.howYoureDoing')}</h3>
    ${renderDimensions(data.dimensions)}
    ${renderQuiet(data.quiet)}
    <h3 class="wellbeing-section-title">${t('wellbeing.last4Weeks')}</h3>
    ${renderCalendar(data.calendar, emptyHintFontSize)}
    ${
      data.achievements.length > 0
        ? `
      <h3 class="wellbeing-section-title">${t('wellbeing.achievements')}</h3>
      ${renderAchievements(data.achievements)}
    `
        : ''
    }
    ${
      data.prediction
        ? `
      <h3 class="wellbeing-section-title">${t('wellbeing.lookingAhead')}</h3>
      ${renderPrediction(data.prediction)}
    `
        : ''
    }
  `;
}
