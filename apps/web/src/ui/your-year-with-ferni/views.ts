/**
 * View templates for "Your Year with Ferni" Visualization
 *
 * @module ui/your-year-with-ferni/views
 */

import { formatDate, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { escapeHtml } from '../trust-dashboard-data.js';
import type { PersonaGradient, YearData, YourYearCssTokens } from './types.js';

const DISPLAY_NAMES: Record<string, string> = {
  ferni: 'Ferni',
  maya: 'Maya',
  peter: 'Peter',
  jordan: 'Jordan',
  alex: 'Alex',
  nayan: 'Nayan',
  'maya-santos': 'Maya',
  'peter-john': 'Peter',
  'jordan-taylor': 'Jordan',
  'alex-chen': 'Alex',
  'nayan-patel': 'Nayan',
};

function renderHeaderAvatar(tokens: YourYearCssTokens): string {
  return `<!-- Ferni Luxo-style avatar -->
          <div class="your-year-avatar" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="64" height="64">
              <defs>
                <linearGradient id="header-ferni-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="${tokens.avatarGradStart}"/>
                  <stop offset="100%" stop-color="${tokens.avatarGradEnd}"/>
                </linearGradient>
                <clipPath id="header-ferni-clip">
                  <circle cx="32" cy="32" r="29"/>
                </clipPath>
              </defs>
              <!-- Presence ring -->
              <circle cx="32" cy="32" r="31" fill="none" stroke="${tokens.avatarRingStroke}" stroke-width="1.5"/>
              <!-- Main orb -->
              <g clip-path="url(#header-ferni-clip)">
                <circle cx="32" cy="32" r="29" fill="url(#header-ferni-grad)"/>
                <!-- LUXO STYLE: opaque white eyes, NO pupils -->
                <ellipse cx="23" cy="31" rx="4.5" ry="6.5" fill="white"/>
                <ellipse cx="41" cy="31" rx="4.5" ry="6.5" fill="white"/>
              </g>
            </svg>
          </div>`;
}

function renderStatCard(label: string, value: string, subtext: string): string {
  return `
      <div class="your-year-stat-card">
        <div class="your-year-stat-value">${value}</div>
        <div class="your-year-stat-label">${label}</div>
        <div class="your-year-stat-subtext">${subtext}</div>
      </div>
    `;
}

function renderHeatMap(data: YearData): string {
  // The last 13 weeks of calendar days in this zone, quiet days included (they were dropped)
  const counts = new Map(data.conversationCounts.map((d) => [d.date, d.count]));
  const now = new Date();
  const days = Array.from({ length: 91 }, (_, i) =>
    new Intl.DateTimeFormat('en-CA').format(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90 + i, 12)
    )
  );
  return Array.from({ length: 13 }, (_, w) => days.slice(w * 7, w * 7 + 7))
    .map(
      (week) => `
      <div class="heatmap-week">
        ${week
          .map((date) => {
            const count = counts.get(date) ?? 0;
            return `<div class="heatmap-day" data-count="${count}" data-intensity="${Math.min(4, count)}" title="${tp('yourYearWithFerni.heatmapDayTitle', count, { date })}"></div>`;
          })
          .join('')}
      </div>
    `
    )
    .join('');
}

function renderTimeline(data: YearData): string {
  return data.emotionalJourney
    .map((moment) => {
      const date = moment.date instanceof Date ? moment.date : new Date(moment.date);
      return `
      <div class="timeline-item" role="listitem">
        <div class="timeline-dot" aria-hidden="true"></div>
        <div class="timeline-content">
          <div class="timeline-date">${formatDate(date, { month: 'short', day: 'numeric' })}</div>
          <div class="timeline-emotion">${escapeHtml(moment.emotion)}</div>
          ${moment.context ? `<div class="timeline-context">${escapeHtml(moment.context)}</div>` : ''}
        </div>
      </div>
    `;
    })
    .join('');
}

function renderTeam(data: YearData, personaGradients: Record<string, PersonaGradient>): string {
  return data.teamUnlocks
    .map((member) => {
      const personaId = member.personaId.toLowerCase();
      const gradient = personaGradients[personaId] ?? {
        light: member.primaryColor,
        dark: member.primaryColor,
        ring: `${member.primaryColor}40`,
      };
      const displayName =
        DISPLAY_NAMES[personaId] ?? member.personaName.split('-')[0] ?? member.personaName;

      // Luxo-style SVG avatar with gradient and white eyes (NO pupils per brand CLAUDE.md)
      return `
      <div class="team-member" role="listitem">
        <div class="team-avatar" style="color: ${gradient.ring}" aria-hidden="true">
          <svg viewBox="0 0 56 56" width="56" height="56" class="team-avatar-orb">
            <defs>
              <linearGradient id="grad-${personaId}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="${gradient.light}"/>
                <stop offset="100%" stop-color="${gradient.dark}"/>
              </linearGradient>
              <clipPath id="clip-${personaId}">
                <circle cx="28" cy="28" r="26"/>
              </clipPath>
            </defs>
            <!-- Presence ring -->
            <circle cx="28" cy="28" r="27" fill="none" stroke="${gradient.ring}" stroke-width="1.5"/>
            <!-- Main orb -->
            <g clip-path="url(#clip-${personaId})">
              <circle cx="28" cy="28" r="26" fill="url(#grad-${personaId})"/>
              <!-- LUXO STYLE: opaque white eyes, NO pupils per brand/CLAUDE.md -->
              <ellipse cx="21" cy="27" rx="4" ry="5.5" fill="white"/>
              <ellipse cx="35" cy="27" rx="4" ry="5.5" fill="white"/>
            </g>
          </svg>
        </div>
        <div class="team-name">${displayName}</div>
      </div>
    `;
    })
    .join('');
}

function renderDreams(data: YearData): string {
  const achievedIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
    </svg>`;
  const activeIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 22c4-4 8-7.582 8-12a8 8 0 1 0-16 0c0 4.418 4 8 8 12z"/>
      <circle cx="12" cy="10" r="3"/>
    </svg>`;

  return data.dreams
    .map(
      (dream) => `
      <div class="dream-item ${dream.status}" role="listitem">
        <div class="dream-icon" aria-hidden="true">${dream.status === 'achieved' ? achievedIcon : activeIcon}</div>
        <div class="dream-content">
          <div class="dream-text">${escapeHtml(dream.dream)}</div>
          <div class="dream-meta">${tp('yourYearWithFerni.dreamMeta', dream.mentionCount, { type: escapeHtml(dream.type) })}</div>
        </div>
      </div>
    `
    )
    .join('');
}

export function renderEmptyStateMarkup(tokens: YourYearCssTokens): string {
  return `
      <div class="your-year-backdrop"></div>
      <div class="your-year-modal your-year-modal--empty" role="dialog" aria-modal="true" aria-labelledby="your-year-title">
        <button class="your-year-close" aria-label="${t('accessibility.closeYearReview')}">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>

        <header class="your-year-header">
          ${renderHeaderAvatar(tokens)}
          <span class="your-year-eyebrow">${t('yourYearWithFerni.eyebrow')}</span>
          <h2 id="your-year-title" class="your-year-title">${t('yourYearWithFerni.title')}</h2>
        </header>

        <div class="your-year-content your-year-content--empty" id="your-year-empty-container">
        </div>
      </div>
    `;
}

export function renderFullYearMarkup(
  data: YearData,
  tokens: YourYearCssTokens,
  personaGradients: Record<string, PersonaGradient>
): string {
  return `
      <div class="your-year-backdrop"></div>
      <div class="your-year-modal" role="dialog" aria-modal="true" aria-labelledby="your-year-title">
        <button class="your-year-close" aria-label="${t('accessibility.closeYearReview')}">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>

        <header class="your-year-header">
          ${renderHeaderAvatar(tokens)}
          <span class="your-year-eyebrow">${t('yourYearWithFerni.eyebrow')}</span>
          <h2 id="your-year-title" class="your-year-title">${t('yourYearWithFerni.title')}</h2>
          <p class="your-year-subtitle">${typeof data.stats.totalMinutes === 'number' ? t('yourYearWithFerni.subtitle', { conversations: tp('yourYearWithFerni.conversationCount', data.stats.totalConversations), minutes: tp('yourYearWithFerni.minuteCount', data.stats.totalMinutes) }) : t('yourYearWithFerni.subtitleNoMinutes', { conversations: tp('yourYearWithFerni.conversationCount', data.stats.totalConversations) })}</p>
        </header>

        <div class="your-year-content">
          <!-- Stats Grid -->
          <section class="your-year-stats">
            ${renderStatCard(t('yourYearWithFerni.statConversations'), data.stats.totalConversations.toString(), t('yourYearWithFerni.statTotal'))}
            ${data.stats.dreamsTracked > 0 ? renderStatCard(t('yourYearWithFerni.statDreamsTracked'), data.stats.dreamsTracked.toString(), t('yourYearWithFerni.statGrowing')) : ''}
          </section>

          <!-- Heat Map -->
          <section class="your-year-section">
            <h3 class="your-year-section-title">${t('yourYearWithFerni.conversationActivity')}</h3>
            <div class="your-year-heatmap">
              ${renderHeatMap(data)}
            </div>
          </section>

          ${data.emotionalJourney.length === 0 ? '' : `<section class="your-year-section" aria-labelledby="milestones-title">
            <h3 id="milestones-title" class="your-year-section-title">${t('yourYearWithFerni.emotionalMilestones')}</h3>
            <div class="your-year-timeline" role="list" aria-label="${t('accessibility.emotionalMilestonesTimeline')}">
              ${renderTimeline(data)}
            </div>
          </section>`}

          <!-- The team (no streaks, no unlocks: Seth, 2026-10-11 TEAM_BY_NEED) -->
          <section class="your-year-section" aria-labelledby="team-title">
            <h3 id="team-title" class="your-year-section-title">${t('accessibility.yourTeam')}</h3>
            ${
              data.teamUnlocks.length > 0
                ? `<div class="your-year-team" role="list" aria-label="${t('accessibility.yourTeam')}">${renderTeam(data, personaGradients)}</div>`
                : `<p class="your-year-team-empty">${t('yourYearWithFerni.teamUnavailable')}</p>`
            }
          </section>

          ${data.dreams.length === 0 ? '' : `<section class="your-year-section" aria-labelledby="dreams-title">
            <h3 id="dreams-title" class="your-year-section-title">${t('yourYearWithFerni.dreamsGuarding')}</h3>
            <div class="your-year-dreams" role="list" aria-label="${t('accessibility.yourTrackedDreams')}">
              ${renderDreams(data)}
            </div>
          </section>`}
        </div>
      </div>
    `;
}
