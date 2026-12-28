/**
 * Insights View Section Renderers
 *
 * Pure HTML templates and SVG icons for the "What I'm Noticing" modal.
 *
 * @module insights-view/sections
 */

import { t } from '../../i18n/index.js';
import {
  ENERGY_COPY,
  escapeHtml,
  ICONS,
  renderCloseButton,
  WEATHER_COPY,
} from '../engagement-components.js';
import { CHAPTER_ICONS } from '../icons/hub-icons.js';
import { renderInsightsEmptyStateHtml } from '../insights-view-render.js';
import { renderPanelCrossLinksHtml } from '../panel-cross-links.js';
import { relationshipStatsHtml } from '../relationship-facts-view.js';
import type { ChapterCopy, InsightData } from './types.js';

const DEFAULT_CHAPTER_COPY: ChapterCopy = {
  icon: CHAPTER_ICONS.growth,
  verbKey: 'insights.chapter.default.verb',
  encouragementKey: 'insights.chapter.default.encouragement',
};

const chapterCopy = (type: string, icon: string, verbType = type): ChapterCopy => ({
  icon,
  verbKey: `insights.chapter.${verbType}.verb`,
  encouragementKey: `insights.chapter.${type}.encouragement`,
});

// Copy is toned by chapter type: a loss is met gently, never with "something beautiful"
const CHAPTER_COPY: Record<string, ChapterCopy> = {
  struggle: chapterCopy('struggle', CHAPTER_ICONS.struggle, 'default'),
  growth: chapterCopy('growth', CHAPTER_ICONS.growth),
  triumph: chapterCopy('triumph', CHAPTER_ICONS.triumph),
  transition: chapterCopy('transition', CHAPTER_ICONS.transition),
  discovery: chapterCopy('discovery', CHAPTER_ICONS.discovery),
  loss: chapterCopy('loss', CHAPTER_ICONS.struggle),
  connection: chapterCopy('connection', CHAPTER_ICONS.growth),
  decision: chapterCopy('decision', CHAPTER_ICONS.transition),
};

export const INSIGHT_ICONS: Record<string, string> = {
  pattern: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4"/><path d="M12 18v4"/><path d="m4.93 4.93 2.83 2.83"/><path d="m16.24 16.24 2.83 2.83"/><path d="M2 12h4"/><path d="M18 12h4"/><path d="m4.93 19.07 2.83-2.83"/><path d="m16.24 7.76 2.83-2.83"/></svg>`,
  growth: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 20h10"/><path d="M10 20c5.5-2.5.8-6.4 3-10"/><path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"/><path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"/></svg>`,
  concern: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
  celebration: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>`,
  memory: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,
};

export function renderInsightsEmptyState(): string {
  return renderInsightsEmptyStateHtml(INSIGHT_ICONS);
}

export function renderInsightsViewHtml(data: InsightData | null): string {
  return `
      <div class="insights-view__backdrop"></div>
      <div class="insights-view__card">
        <header class="insights-view__header">
          <div class="insights-view__header-content">
            <span class="insights-view__eyebrow">${t('insights.forYou')}</span>
            <h2 class="insights-view__title">${t('insights.whatNoticing')}</h2>
          </div>
          ${renderCloseButton(t('common.close'))}
        </header>
        <div class="insights-view__content" id="insights-content">
          ${renderInsightsContentHtml(data)}
        </div>
        ${renderPanelCrossLinksHtml(['hub', 'known', 'your-story'])}
      </div>
    `;
}

export function renderInsightsContentHtml(data: InsightData | null): string {
  if (!data) {
    return renderInsightsEmptyState();
  }

  const sections: string[] = [];

  if (data.presence) {
    sections.push(renderPresence(data.presence));
  }

  if (data.noticing && data.noticing.length > 0) {
    sections.push(renderNoticing(data.noticing));
  }

  if (data.chapter) {
    sections.push(renderChapter(data.chapter));
  }

  if (data.holding) {
    sections.push(renderHolding(data.holding));
  }

  if (data.growth) {
    sections.push(renderGrowth(data.growth));
  }

  if (data.relationship?.milestone) {
    sections.push(renderMilestone(data.relationship));
  }

  return sections.length > 0 ? sections.join('') : renderInsightsEmptyState();
}

function renderPresence(presence: NonNullable<InsightData['presence']>): string {
  const weatherCopy = WEATHER_COPY[presence.weather];
  const energyCopy = ENERGY_COPY[presence.energy];
  const icon = ICONS[presence.weather as keyof typeof ICONS] || ICONS.cloudy;

  return `
      <section class="insights-section insights-section--presence">
        <div class="insights-presence">
          <div class="insights-presence__icon energy-${presence.energy}">
            ${icon}
          </div>
          <div class="insights-presence__content">
            <span class="insights-presence__label">${escapeHtml(t(weatherCopy.labelKey))}</span>
            <span class="insights-presence__energy">${t('engagementPanel.energyLabel', { energy: escapeHtml(t(energyCopy.labelKey)) })}</span>
          </div>
        </div>
        <p class="insights-presence__message">${escapeHtml(t(weatherCopy.encouragementKey))}</p>
        ${presence.note ? `<p class="insights-presence__note">"${escapeHtml(presence.note)}"</p>` : ''}
      </section>
    `;
}

function renderNoticing(insights: NonNullable<InsightData['noticing']>): string {
  const items = insights
    .slice(0, 3)
    .map(
      (insight, index) => `
        <div class="insights-notice" style="animation-delay: ${index * 100}ms">
          <div class="insights-notice__icon insights-notice__icon--${insight.type}">
            ${INSIGHT_ICONS[insight.type] ?? INSIGHT_ICONS.pattern}
          </div>
          <div class="insights-notice__content">
            <p class="insights-notice__text">${escapeHtml(insight.insight)}</p>
            ${insight.evidence ? `<span class="insights-notice__evidence">${escapeHtml(insight.evidence)}</span>` : ''}
          </div>
        </div>
      `
    )
    .join('');

  return `
      <section class="insights-section insights-section--noticing">
        <h3 class="insights-section__title">
          <span class="insights-section__icon">${INSIGHT_ICONS.pattern}</span>
          ${t('insights.patternsSee')}
        </h3>
        <div class="insights-notices">
          ${items}
        </div>
      </section>
    `;
}

function renderChapter(chapter: NonNullable<InsightData['chapter']>): string {
  const copy = CHAPTER_COPY[chapter.type] ?? DEFAULT_CHAPTER_COPY;

  return `
      <section class="insights-section insights-section--chapter">
        <h3 class="insights-section__title">${t('insights.currentChapter')}</h3>
        <div class="insights-chapter">
          <div class="insights-chapter__header">
            <span class="insights-chapter__badge">${t(copy.verbKey)}</span>
            ${chapter.duration ? `<span class="insights-chapter__duration">${escapeHtml(chapter.duration)}</span>` : ''}
          </div>
          <h4 class="insights-chapter__title">${escapeHtml(chapter.title)}</h4>
          <p class="insights-chapter__encouragement">${escapeHtml(t(copy.encouragementKey))}</p>
          ${chapter.arcSummary ? `<p class="insights-chapter__arc">${escapeHtml(chapter.arcSummary)}</p>` : ''}
        </div>
      </section>
    `;
}

function renderHolding(holding: NonNullable<InsightData['holding']>): string {
  const items: string[] = [];

  if (holding.commitments && holding.commitments.length > 0) {
    for (const c of holding.commitments.slice(0, 2)) {
      items.push(`
          <div class="insights-holding__item">
            <span class="insights-holding__bullet">◆</span>
            <span class="insights-holding__text">${escapeHtml(c.text)}</span>
            <span class="insights-holding__time">${c.daysAgo === 0 ? 'today' : c.daysAgo === 1 ? 'yesterday' : `${c.daysAgo} days ago`}</span>
            <button type="button" class="insights-holding__talk-btn" data-action="talk-about-holding">${escapeHtml(t('insights.talkAboutThis'))}</button>
          </div>
        `);
    }
  }

  if (holding.dreams && holding.dreams.length > 0) {
    for (const d of holding.dreams.slice(0, 2)) {
      items.push(`
          <div class="insights-holding__item insights-holding__item--dream">
            <span class="insights-holding__bullet">✦</span>
            <span class="insights-holding__text">${escapeHtml(d.dream)}</span>
            ${d.status === 'dormant' ? '<span class="insights-holding__tag">been a while</span>' : ''}
          </div>
        `);
    }
  }

  if (holding.upcomingDates && holding.upcomingDates.length > 0) {
    for (const ud of holding.upcomingDates.slice(0, 2)) {
      items.push(`
          <div class="insights-holding__item insights-holding__item--date">
            <span class="insights-holding__bullet">○</span>
            <span class="insights-holding__text">${escapeHtml(ud.name)}</span>
            <span class="insights-holding__time">${ud.daysUntil === 0 ? 'today' : ud.daysUntil === 1 ? 'tomorrow' : `in ${ud.daysUntil} days`}</span>
            <button type="button" class="insights-holding__talk-btn" data-action="talk-about-holding">${escapeHtml(t('insights.talkAboutThis'))}</button>
          </div>
        `);
    }
  }

  if (items.length === 0) return '';

  return `
      <section class="insights-section insights-section--holding">
        <h3 class="insights-section__title">
          <span class="insights-section__icon">${INSIGHT_ICONS.memory}</span>
          ${t('insights.holdingFor')}
        </h3>
        <p class="insights-holding__intro">${t('insights.holdingIntro')}</p>
        <div class="insights-holding__list">
          ${items.join('')}
        </div>
      </section>
    `;
}

function renderGrowth(growth: NonNullable<InsightData['growth']>): string {
  return `
      <section class="insights-section insights-section--growth">
        <div class="insights-growth">
          <div class="insights-growth__icon">${INSIGHT_ICONS.growth}</div>
          <div class="insights-growth__content">
            <p class="insights-growth__message">${escapeHtml(growth.message)}</p>
            ${growth.details ? `<span class="insights-growth__details">${escapeHtml(growth.details)}</span>` : ''}
          </div>
        </div>
      </section>
    `;
}

function renderMilestone(relationship: NonNullable<InsightData['relationship']>): string {
  return `
      <section class="insights-section insights-section--milestone">
        <div class="insights-milestone">
          <span class="insights-milestone__badge">${t('insights.journeyTogether')}</span>
          <p class="insights-milestone__text">${escapeHtml(relationship.milestone ?? '')}</p>
          ${relationshipStatsHtml('insights-milestone__stats')}
        </div>
      </section>
    `;
}
