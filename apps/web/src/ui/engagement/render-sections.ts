/**
 * Section HTML renderers for Engagement UI (emotional weather, 7-day trend,
 * ritual streaks, and summary stats).
 *
 * @module ui/engagement/render-sections
 */

import { isNoStreaksOn } from '../../config/no-streaks.js';
import { formatDate, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import {
  ENERGY_COPY,
  ICONS,
  WEATHER_COPY,
  escapeHtml,
  getStreakMilestoneMessage,
  renderStreakDots,
  type IconName,
} from '../engagement-components.js';
import type { EmotionalWeatherData, EngagementStats, RitualStreakData } from './types.js';

/**
 * Render weather trend visualization
 */
export function renderWeatherTrend(history: EmotionalWeatherData[]): string {
  // Map weather to numeric values for the chart
  const weatherValues: Record<string, number> = {
    sunny: 5,
    rainbow: 5,
    'partly-cloudy': 4,
    cloudy: 3,
    foggy: 2,
    rainy: 2,
    stormy: 1,
  };

  // Reverse to show oldest to newest (left to right)
  const reversed = [...history].reverse();

  const dots = reversed
    .map((day, index) => {
      const value = weatherValues[day.primary] || 3;
      const date = new Date(day.recordedAt);
      const dayName = formatDate(date, { weekday: 'short' });
      const bottom = ((value - 1) / 4) * 60; // Scale to 60px height
      const icon = ICONS[day.primary as IconName] || ICONS.cloudy;

      return `
        <div class="weather-trend__point" style="--index: ${index}; --bottom: ${bottom}px" title="${dayName}: ${WEATHER_COPY[day.primary] ? t(WEATHER_COPY[day.primary].labelKey) : day.primary}">
          <span class="weather-trend__icon">${icon}</span>
          <span class="weather-trend__day">${dayName}</span>
        </div>
      `;
    })
    .join('');

  // Create trend line path
  const pathPoints = reversed
    .map((day, index) => {
      const value = weatherValues[day.primary] || 3;
      const x = (index / Math.max(reversed.length - 1, 1)) * 100;
      const y = 100 - ((value - 1) / 4) * 100;
      return `${x},${y}`;
    })
    .join(' ');

  return `
      <section class="engagement-card engagement-card--trend">
        <div class="engagement-section-header">
          <span class="engagement-section-label">${t('engagementPanel.yourWeek')}</span>
          <span class="engagement-trend-hint">${t('engagementPanel.weatherTrend')}</span>
        </div>
        <div class="weather-trend">
          <svg class="weather-trend__line" viewBox="0 0 100 100" preserveAspectRatio="none">
            <polyline 
              points="${pathPoints}" 
              fill="none" 
              stroke="var(--persona-primary, var(--color-accent-primary))" 
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              opacity="0.3"
            />
          </svg>
          <div class="weather-trend__points">
            ${dots}
          </div>
        </div>
      </section>
    `;
}

/**
 * Render emotional weather section
 */
export function renderWeatherSection(weather: EmotionalWeatherData): string {
  const icon = ICONS[weather.primary as IconName] || ICONS.cloudy;
  const copy = WEATHER_COPY[weather.primary];
  const energyCopy = ENERGY_COPY[weather.energy];
  const energyClass = `energy-${weather.energy}`;

  return `
      <section class="engagement-card engagement-card--weather ${energyClass}">
        <div class="engagement-section-header">
          <span class="engagement-section-label">${t('engagementPanel.howYouFeel')}</span>
        </div>
        <div class="engagement-weather">
          <div class="engagement-weather__icon" aria-hidden="true">
            ${icon}
          </div>
          <div class="engagement-weather__info">
            <span class="engagement-weather__label">${escapeHtml(t(copy.labelKey))}</span>
            <span class="engagement-weather__energy">${t('engagementPanel.energyLabel', { energy: escapeHtml(t(energyCopy.labelKey)) })}</span>
          </div>
        </div>
        <p class="engagement-weather__encouragement">${escapeHtml(t(copy.encouragementKey))}</p>
        ${weather.note ? `<p class="engagement-weather__note">"${escapeHtml(weather.note)}"</p>` : ''}
      </section>
    `;
}

/**
 * Render no streaks message - encouraging
 */
function renderNoStreaksMessage(): string {
  return `
      <p class="engagement-streaks__empty">
        ${t('engagementPanel.noRitualsMessage')}<br/>
        <span class="engagement-streaks__cta">${t('engagementPanel.noRitualsCta')}</span>
      </p>
    `;
}

/** Render a ritual. Under VITE_NO_STREAKS: name and due state only, no count. */
function renderStreakItem(streak: RitualStreakData): string {
  const noStreaks = isNoStreaksOn();
  const isPersonalBest =
    !noStreaks && streak.currentStreak >= streak.longestStreak && streak.currentStreak > 1;
  const milestoneMessage = noStreaks ? null : getStreakMilestoneMessage(streak.currentStreak);
  const isDue = streak.dueToday;

  return `
      <div class="engagement-streak ${isDue ? 'engagement-streak--due' : ''}" data-persona="${escapeHtml(streak.personaId)}">
        <div class="engagement-streak__header">
          <span class="engagement-streak__name">${escapeHtml(streak.ritualName)}</span>
          ${isPersonalBest ? `<span class="engagement-streak__best">${t('engagementPanel.personalBest')}</span>` : ''}
        </div>
        ${
          noStreaks
            ? ''
            : `<div class="engagement-streak__body">
          <span class="engagement-streak__count">
            ${tp('engagementPanel.streakDays', streak.currentStreak)}
          </span>
          ${renderStreakDots(streak.currentStreak, 7, streak.personaId)}
        </div>`
        }
        ${milestoneMessage ? `<p class="engagement-streak__milestone">${escapeHtml(milestoneMessage)}</p>` : ''}
      </div>
    `;
}

/**
 * Render streaks section
 */
export function renderStreaksSection(streaks: RitualStreakData[]): string {
  const activeStreaks = streaks.filter((s) => s.currentStreak > 0);
  const dueStreaks = streaks.filter((s) => s.dueToday);

  const streakItems = activeStreaks
    .sort((a, b) => b.currentStreak - a.currentStreak)
    .slice(0, 4)
    .map((streak) => renderStreakItem(streak))
    .join('');

  const dueLabel =
    dueStreaks.length > 0
      ? `<span class="engagement-badge">${tp('engagementPanel.readyForYou', dueStreaks.length)}</span>`
      : '';

  return `
      <section class="engagement-card engagement-card--streaks">
        <div class="engagement-section-header">
          <span class="engagement-section-label">${t('engagementPanel.yourRituals')}</span>
          ${dueLabel}
        </div>
        <div class="engagement-streaks">
          ${activeStreaks.length > 0 ? streakItems : renderNoStreaksMessage()}
        </div>
      </section>
    `;
}

/**
 * Render stats section
 */
export function renderStatsSection(stats: EngagementStats): string {
  const statsItems: { value: number | string; label: string }[] = [
    { value: stats.totalRitualDays, label: t('engagementPanel.totalDays') },
    ...(isNoStreaksOn()
      ? []
      : [{ value: stats.longestOverallStreak, label: t('engagementPanel.bestStreak') }]),
    { value: stats.currentActiveStreaks, label: t('engagementPanel.activeRituals') },
  ];

  const statsHtml = statsItems
    .map(
      (stat) => `
        <div class="engagement-stat">
          <span class="engagement-stat__value">${stat.value}</span>
          <span class="engagement-stat__label">${stat.label}</span>
        </div>
      `
    )
    .join('');

  return `
      <section class="engagement-card engagement-card--stats">
        <div class="engagement-section-header">
          <span class="engagement-section-label">${t('accessibility.yourJourney')}</span>
        </div>
        <div class="engagement-stats">
          ${statsHtml}
        </div>
      </section>
    `;
}
