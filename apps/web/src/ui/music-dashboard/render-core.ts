/**
 * Music Dashboard Core Views & Insights Renderers
 *
 * Header, loading/error/empty shells, personality, coaching message,
 * journey stats, strengths, and growth areas.
 *
 * @module music-dashboard/render-core
 */

import { t } from '../../i18n/index.js';
import { ICONS } from './icons.js';
import type { AffinityDisplay, JourneyStats, PersonalitySummary } from './types.js';

export function renderHeader(): string {
  return `
      <header class="music-dashboard__header">
        <div class="music-dashboard__header-content">
          <span class="music-dashboard__icon">${ICONS.music}</span>
          <h2 class="music-dashboard__title">${t('musicDashboard.title')}</h2>
        </div>
        <button class="music-dashboard__close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </header>
    `;
}

export function renderLoadingView(): string {
  return `
      ${renderHeader()}
      <div class="music-dashboard__loading">
        <div class="music-dashboard__loading-spinner"></div>
        <p>${t('musicDashboard.loading')}</p>
      </div>
    `;
}

export function renderErrorView(message: string): string {
  return `
      ${renderHeader()}
      <div class="music-dashboard__error">
        <div class="music-dashboard__error-icon">${ICONS.music}</div>
        <p class="music-dashboard__error-title">${message}</p>
        <p class="music-dashboard__error-hint">${t('musicDashboard.error.hint')}</p>
        <button class="music-dashboard__cta">${t('musicDashboard.buttons.startPlaying')}</button>
      </div>
    `;
}

export function renderEmptyView(sourcesHtml: string, gamesNeeded: number): string {
  return `
      ${renderHeader()}

      <div class="music-dashboard__scroll">
        <div class="music-dashboard__empty-intro" id="music-empty-state-container">
        </div>

        ${sourcesHtml}

        <div class="music-dashboard__empty-cta">
          <p class="music-dashboard__empty-hint">
            ${t('musicDashboard.empty.hint', { count: gamesNeeded })}
          </p>
          <button class="music-dashboard__cta">${t('musicDashboard.buttons.playGame')}</button>
        </div>
      </div>
    `;
}

export function renderPersonality(personality: PersonalitySummary | null): string {
  if (!personality) return '';

  const traitsHtml = personality.traits
    .filter((tr) => tr.confidence >= 0.5)
    .slice(0, 3)
    .map(
      (tr) => `
        <div class="music-dashboard__trait">
          <span class="music-dashboard__trait-name">${tr.displayName}</span>
          <div class="music-dashboard__trait-bar">
            <div class="music-dashboard__trait-fill" style="width: ${Math.round(tr.confidence * 100)}%"></div>
          </div>
          <span class="music-dashboard__trait-explanation">${tr.explanation}</span>
        </div>
      `
    )
    .join('');

  return `
      <section class="music-dashboard__section music-dashboard__personality">
        <div class="music-dashboard__personality-header">
          <span class="music-dashboard__personality-icon">${ICONS.star}</span>
          <div>
            <h3 class="music-dashboard__personality-label">${personality.label}</h3>
            <p class="music-dashboard__personality-desc">${personality.description}</p>
          </div>
        </div>
        ${traitsHtml ? `<div class="music-dashboard__traits">${traitsHtml}</div>` : ''}
        <blockquote class="music-dashboard__quote">${personality.coachingQuote}</blockquote>
      </section>
    `;
}

export function renderCoachingMessage(message: string): string {
  return `
      <section class="music-dashboard__section music-dashboard__coaching">
        <p class="music-dashboard__coaching-message">${message}</p>
      </section>
    `;
}

export function renderJourneyStats(stats: JourneyStats): string {
  return `
      <section class="music-dashboard__section">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.trending}</span>
          ${t('musicDashboard.sections.journey')}
        </h3>
        <div class="music-dashboard__stats-grid">
          <div class="music-dashboard__stat">
            <span class="music-dashboard__stat-value">${stats.totalGames}</span>
            <span class="music-dashboard__stat-label">${t('musicDashboard.stats.gamesPlayed')}</span>
          </div>
          <div class="music-dashboard__stat">
            <span class="music-dashboard__stat-value">${stats.bestStreak}</span>
            <span class="music-dashboard__stat-label">${t('musicDashboard.stats.bestStreak')}</span>
          </div>
          <div class="music-dashboard__stat">
            <span class="music-dashboard__stat-value">${stats.totalMinutes}</span>
            <span class="music-dashboard__stat-label">${t('musicDashboard.stats.minutes')}</span>
          </div>
          <div class="music-dashboard__stat">
            <span class="music-dashboard__stat-value">${stats.gamesThisWeek}</span>
            <span class="music-dashboard__stat-label">${t('musicDashboard.stats.thisWeek')}</span>
          </div>
        </div>
        ${
          stats.favoriteGameDisplayName
            ? `
          <p class="music-dashboard__favorite">
            ${t('musicDashboard.favorite.label')} <strong>${stats.favoriteGameDisplayName}</strong>
          </p>
        `
            : ''
        }
      </section>
    `;
}

export function renderStrengths(strengths: AffinityDisplay[]): string {
  if (strengths.length === 0) return '';

  const strengthsHtml = strengths
    .slice(0, 4)
    .map(
      (s) => `
      <div class="music-dashboard__affinity music-dashboard__affinity--strength">
        <div class="music-dashboard__affinity-header">
          <span class="music-dashboard__affinity-name">${s.displayName}</span>
          <span class="music-dashboard__affinity-score">${s.accuracy}%</span>
        </div>
        <div class="music-dashboard__affinity-bar">
          <div class="music-dashboard__affinity-fill" style="width: ${s.affinityScore}%"></div>
        </div>
        <span class="music-dashboard__affinity-note">${s.coachingNote}</span>
      </div>
    `
    )
    .join('');

  return `
      <section class="music-dashboard__section">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.zap}</span>
          ${t('musicDashboard.sections.strengths')}
        </h3>
        <div class="music-dashboard__affinities">${strengthsHtml}</div>
      </section>
    `;
}

export function renderGrowthAreas(areas: AffinityDisplay[]): string {
  if (areas.length === 0) return '';

  const areasHtml = areas
    .slice(0, 3)
    .map(
      (a) => `
      <div class="music-dashboard__affinity music-dashboard__affinity--growth">
        <div class="music-dashboard__affinity-header">
          <span class="music-dashboard__affinity-name">${a.displayName}</span>
          <span class="music-dashboard__affinity-score">${a.accuracy}%</span>
        </div>
        <div class="music-dashboard__affinity-bar">
          <div class="music-dashboard__affinity-fill" style="width: ${a.affinityScore}%"></div>
        </div>
        <span class="music-dashboard__affinity-note">${a.coachingNote}</span>
      </div>
    `
    )
    .join('');

  return `
      <section class="music-dashboard__section">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.target}</span>
          ${t('musicDashboard.sections.growth')}
        </h3>
        <div class="music-dashboard__affinities">${areasHtml}</div>
      </section>
    `;
}
