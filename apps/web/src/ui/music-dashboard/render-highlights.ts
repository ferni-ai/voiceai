/**
 * Music Dashboard Highlights Renderers
 *
 * Milestones, memorable moments, and persona play stats sections.
 *
 * @module music-dashboard/render-highlights
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { ICONS, insightIcon } from './icons.js';
import type {
  MemorableMoment,
  MilestoneDisplay,
  MusicInsights,
  PersonaPlayStats,
} from './types.js';

export function renderMilestones(
  milestones: MilestoneDisplay[],
  nextMilestone: MusicInsights['nextMilestone']
): string {
  const milestonesHtml = milestones
    .slice(0, 5)
    .map(
      (m) => `
      <div class="music-dashboard__milestone">
        <span class="music-dashboard__milestone-icon" aria-hidden="true">${insightIcon(m.icon)}</span>
        <div class="music-dashboard__milestone-content">
          <span class="music-dashboard__milestone-name">${m.displayName}</span>
          <span class="music-dashboard__milestone-desc">${m.description}</span>
        </div>
      </div>
    `
    )
    .join('');

  const nextHtml = nextMilestone
    ? `
      <div class="music-dashboard__next-milestone">
        <span class="music-dashboard__next-label">${t('musicDashboard.milestone.nextLabel')}</span>
        <span class="music-dashboard__next-name">${nextMilestone.displayName}</span>
        <div class="music-dashboard__next-bar">
          <div class="music-dashboard__next-fill" style="width: ${Math.round(nextMilestone.progress)}%"></div>
        </div>
        <span class="music-dashboard__next-desc">${nextMilestone.description}</span>
      </div>
    `
    : '';

  return `
      <section class="music-dashboard__section">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.trophy}</span>
          ${t('musicDashboard.sections.milestones')}
        </h3>
        ${nextHtml}
        ${milestonesHtml ? `<div class="music-dashboard__milestones">${milestonesHtml}</div>` : ''}
      </section>
    `;
}

export function renderMemorableMoments(moments: MemorableMoment[]): string {
  if (moments.length === 0) return '';

  const momentsHtml = moments
    .map(
      (m) => `
      <div class="music-dashboard__moment">
        <span class="music-dashboard__moment-icon" aria-hidden="true">${insightIcon(m.icon)}</span>
        <div class="music-dashboard__moment-content">
          <span class="music-dashboard__moment-title">${m.title}</span>
          <span class="music-dashboard__moment-value">${m.value}</span>
          <span class="music-dashboard__moment-note">${m.coachingNote}</span>
        </div>
      </div>
    `
    )
    .join('');

  return `
      <section class="music-dashboard__section">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.heart}</span>
          ${t('musicDashboard.sections.moments')}
        </h3>
        <div class="music-dashboard__moments">${momentsHtml}</div>
      </section>
    `;
}

export function renderPersonaStats(stats: PersonaPlayStats[]): string {
  if (stats.length === 0) return '';

  const statsHtml = stats
    .slice(0, 5)
    .map(
      (s) => `
      <div class="music-dashboard__persona-stat">
        <span class="music-dashboard__persona-name">${s.displayName}</span>
        <span class="music-dashboard__persona-games">${tp('musicDashboard.personaGames', s.gamesPlayed)}</span>
      </div>
    `
    )
    .join('');

  return `
      <section class="music-dashboard__section">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.user}</span>
          ${t('musicDashboard.sections.personaStats')}
        </h3>
        <div class="music-dashboard__persona-stats">${statsHtml}</div>
      </section>
    `;
}
