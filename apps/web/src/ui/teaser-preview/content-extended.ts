/**
 * Extended teaser preview HTML templates (memories, people, growth analytics, habits).
 *
 * @module teaser-preview/content-extended
 */

import { formatDate, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { contentIcon } from '../icons/content-icons.js';
import type { TeaserContent } from './types.js';

type ExtendedTeaserType = 'memories' | 'your_people' | 'growth_analytics' | 'habits';

function getMemoriesAndPeople(): Pick<Record<ExtendedTeaserType, TeaserContent>, 'memories' | 'your_people'> {
  return {
    memories: {
      title: t('teaserPreview.memories.title'),
      message: t('teaserPreview.memories.message'),
      daysRequired: 7,
      previewHtml: `
      <div class="teaser-memories">
        <div class="teaser-memory-card">
          <span class="teaser-memory-date">${formatDate(new Date(2000, 11, 15), { month: 'short', day: 'numeric' })}</span>
          <span class="teaser-memory-type">${t('accessibility.breakthrough')}</span>
          <p class="teaser-memory-content">${t('teaserPreview.memories.contentPerfectionism')}</p>
          <span class="teaser-memory-persona">${t('logMoment.withContact', { name: t('team.members.ferni.name') })}</span>
        </div>
        <div class="teaser-memory-card">
          <span class="teaser-memory-date">${formatDate(new Date(2000, 11, 12), { month: 'short', day: 'numeric' })}</span>
          <span class="teaser-memory-type">${t('teaserPreview.memories.win')}</span>
          <p class="teaser-memory-content">${t('teaserPreview.memories.contentManager')}</p>
          <span class="teaser-memory-persona">${t('logMoment.withContact', { name: t('team.members.alex.name') })}</span>
        </div>
        <div class="teaser-memory-card teaser-memory-card--faded">
          <span class="teaser-memory-date">${formatDate(new Date(2000, 11, 8), { month: 'short', day: 'numeric' })}</span>
          <span class="teaser-memory-type">${t('memoryThreads.nodeTypes.commitment')}</span>
          <p class="teaser-memory-content">${t('teaserPreview.memories.contentMom')}</p>
          <span class="teaser-memory-persona">${t('logMoment.withContact', { name: t('team.members.ferni.name') })}</span>
        </div>
      </div>
    `,
    },

    your_people: {
      title: t('teaserPreview.people.title'),
      message: t('teaserPreview.people.message'),
      daysRequired: 14,
      previewHtml: `
      <div class="teaser-people">
        <div class="teaser-person-card">
          <div class="teaser-person-avatar">${t('teaserPreview.people.sarah').charAt(0)}</div>
          <div class="teaser-person-info">
            <span class="teaser-person-name">${t('teaserPreview.people.sarah')}</span>
            <span class="teaser-person-relation">${tp('teaserPreview.people.mentioned', 12, { relation: t('addPerson.relationships.friend') })}</span>
            <span class="teaser-person-sentiment teaser-person-sentiment--positive">${t('teaserPreview.people.joy')}</span>
          </div>
        </div>
        <div class="teaser-person-card">
          <div class="teaser-person-avatar">${t('teaserPreview.people.mom').charAt(0)}</div>
          <div class="teaser-person-info">
            <span class="teaser-person-name">${t('teaserPreview.people.mom')}</span>
            <span class="teaser-person-relation">${tp('teaserPreview.people.mentioned', 8, { relation: t('addPerson.relationships.family') })}</span>
            <span class="teaser-person-sentiment teaser-person-sentiment--mixed">${t('teaserPreview.people.complex')}</span>
          </div>
        </div>
        <div class="teaser-person-card teaser-person-card--faded">
          <div class="teaser-person-avatar">${t('teaserPreview.people.david').charAt(0)}</div>
          <div class="teaser-person-info">
            <span class="teaser-person-name">${t('teaserPreview.people.david')}</span>
            <span class="teaser-person-relation">${t('teaserPreview.people.lastMentioned', { relation: t('addPerson.relationships.friend'), when: t('common.daysAgo', { count: 30 }) })}</span>
            <span class="teaser-person-sentiment teaser-person-sentiment--check">${t('teaserPreview.people.reconnect')}</span>
          </div>
        </div>
      </div>
    `,
    },
  };
}

function getGrowthAndHabits(): Pick<Record<ExtendedTeaserType, TeaserContent>, 'growth_analytics' | 'habits'> {
  return {
    growth_analytics: {
      title: t('teaserPreview.growth.title'),
      message: t('teaserPreview.growth.message'),
      daysRequired: 14,
      previewHtml: `
      <div class="teaser-analytics">
        <div class="teaser-analytics-chart">
          <svg viewBox="0 0 300 120" class="teaser-chart">
            <defs>
              <linearGradient id="growthGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" style="stop-color: var(--persona-text); stop-opacity: 0.3"/>
                <stop offset="100%" style="stop-color: var(--persona-text); stop-opacity: 0"/>
              </linearGradient>
            </defs>
            <path d="M0,100 Q50,95 75,80 T150,60 T225,40 T300,30" fill="none" 
                  stroke="var(--persona-primary)" stroke-width="3" stroke-linecap="round"/>
            <path d="M0,100 Q50,95 75,80 T150,60 T225,40 T300,30 L300,120 L0,120 Z" 
                  fill="url(#growthGradient)"/>
          </svg>
          <div class="teaser-chart-labels">
            ${[1, 2, 3, 4].map((n) => `<span>${t('teaserPreview.growth.week', { number: n })}</span>`).join('')}
          </div>
        </div>
        <div class="teaser-analytics-stats">
          <div class="teaser-analytics-stat">
            <span class="teaser-analytics-stat-value">↑ 23%</span>
            <span class="teaser-analytics-stat-label">${t('trustJourney.growthTypes.self_awareness')}</span>
          </div>
          <div class="teaser-analytics-stat">
            <span class="teaser-analytics-stat-value">↑ 18%</span>
            <span class="teaser-analytics-stat-label">${t('teaserPreview.growth.consistency')}</span>
          </div>
          <div class="teaser-analytics-stat">
            <span class="teaser-analytics-stat-value">↑ 31%</span>
            <span class="teaser-analytics-stat-label">${t('teaserPreview.growth.followThrough')}</span>
          </div>
        </div>
      </div>
    `,
    },

    habits: {
      title: t('teaserPreview.habits.title'),
      message: t('teaserPreview.habits.message'),
      daysRequired: 7,
      previewHtml: `
      <div class="teaser-habits">
        <div class="teaser-habit-card">
          <div class="teaser-habit-info">
            <span class="teaser-habit-name">${t('teaserPreview.habits.morningWalk')}</span>
            <span class="teaser-habit-streak">${contentIcon('flame', 11)} ${tp('moments.streakTitle', 12)}</span>
          </div>
          <div class="teaser-habit-calendar">
            ${Array.from({ length: 7 }, (_, i) => {
              const filled = i < 5 || i === 6;
              return `<div class="teaser-habit-day ${filled ? 'teaser-habit-day--done' : ''}"></div>`;
            }).join('')}
          </div>
        </div>
        <div class="teaser-habit-card">
          <div class="teaser-habit-info">
            <span class="teaser-habit-name">${t('teaserPreview.habits.readBeforeBed')}</span>
            <span class="teaser-habit-streak">${contentIcon('sprout', 11)} ${tp('moments.streakTitle', 5)}</span>
          </div>
          <div class="teaser-habit-calendar">
            ${Array.from({ length: 7 }, (_, i) => {
              const filled = i >= 2;
              return `<div class="teaser-habit-day ${filled ? 'teaser-habit-day--done' : ''}"></div>`;
            }).join('')}
          </div>
        </div>
        <div class="teaser-habit-card teaser-habit-card--at-risk">
          <div class="teaser-habit-info">
            <span class="teaser-habit-name">${t('teaserPreview.habits.meditation')}</span>
            <span class="teaser-habit-streak">${contentIcon('alert', 11)} ${t('accessibility.needsAttention')}</span>
          </div>
          <div class="teaser-habit-calendar">
            ${Array.from({ length: 7 }, (_, i) => {
              const filled = i === 0 || i === 1 || i === 5;
              return `<div class="teaser-habit-day ${filled ? 'teaser-habit-day--done' : ''}"></div>`;
            }).join('')}
          </div>
        </div>
      </div>
    `,
    },
  };
}

export function getExtendedTeaserContent(): Record<ExtendedTeaserType, TeaserContent> {
  return {
    ...getMemoriesAndPeople(),
    ...getGrowthAndHabits(),
  };
}
