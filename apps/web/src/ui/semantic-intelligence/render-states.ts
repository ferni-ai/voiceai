/**
 * Loading state and empty-state teaser renderers for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/render-states
 */

import { relationshipStageService } from '../../services/relationship-stage.service.js';
import { ICONS } from './icons.js';
import type { TabId, TeaserConfig } from './types.js';

export function renderLoadingState(message: string): string {
  return `
    <div class="semantic-loading">
      <div class="semantic-loading__spinner">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
          <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round">
            <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/>
          </path>
        </svg>
      </div>
      <p class="semantic-loading__text">${message}</p>
    </div>
  `;
}

const TEASER_CONFIGS: Record<TabId, TeaserConfig> = {
  insights: {
    icon: ICONS.brain,
    title: "What I'll notice",
    description: "As we talk more, I'll start seeing patterns you might not see yourself.",
    previewItems: [
      { icon: ICONS.lightbulb, text: '"Sunday evenings seem hard for you..."' },
      { icon: ICONS.eye, text: '"When you\'re stressed, you tend to..."' },
      { icon: ICONS.sparkles, text: '"I\'ve noticed you light up when..."' },
    ],
    daysRequired: 7,
  },
  loops: {
    icon: ICONS.repeat,
    title: 'Things I track',
    description: "I'll remember the threads of our conversations worth following up on.",
    previewItems: [
      { icon: ICONS.target, text: '"That goal you mentioned last week..."' },
      { icon: ICONS.calendar, text: '"How did that meeting go?"' },
      { icon: ICONS.helpCircle, text: '"You had a question about..."' },
    ],
    daysRequired: 3,
  },
  commitments: {
    icon: ICONS.heartHandshake,
    title: 'What I hold for you',
    description: 'I never forget the things you tell me matter.',
    previewItems: [
      { icon: ICONS.bellRing, text: '"Check back about that decision..."' },
      { icon: ICONS.shieldCheck, text: '"Boundary: Don\'t bring up..."' },
      { icon: ICONS.heart, text: '"Remember: You\'re working on..."' },
    ],
    daysRequired: 7,
  },
  relationships: {
    icon: ICONS.users,
    title: 'Your people',
    description: "I'll learn who brings you energy and who drains it.",
    previewItems: [
      { icon: ICONS.heart, text: '"Sarah seems to lift you up..."' },
      { icon: ICONS.battery, text: '"Meetings with X seem heavy..."' },
      { icon: ICONS.messageCircle, text: '"You talk about Mom often..."' },
    ],
    daysRequired: 14,
  },
  patterns: {
    icon: ICONS.activity,
    title: 'Your rhythms',
    description: "I'll notice when you're at your best and when things get hard.",
    previewItems: [
      { icon: ICONS.sun, text: '"Mornings are your best time..."' },
      { icon: ICONS.moon, text: '"End of month feels heavy..."' },
      { icon: ICONS.trendingUp, text: '"Exercise lifts your mood..."' },
    ],
    daysRequired: 14,
  },
  coaching: {
    icon: ICONS.sprout,
    title: 'How you grow',
    description: "I'll learn the best way to support you.",
    previewItems: [
      { icon: ICONS.brain, text: '"You learn best by doing..."' },
      { icon: ICONS.compass, text: '"Questions work better than advice..."' },
      { icon: ICONS.shieldCheck, text: '"Approach money topics gently..."' },
    ],
    daysRequired: 21,
  },
  awareness: {
    icon: ICONS.eye,
    title: 'Self-awareness',
    description: "I'll reflect back what you might not see.",
    previewItems: [
      { icon: ICONS.sparkles, text: '"You say you value X, but..."' },
      { icon: ICONS.eye, text: '"There\'s a pattern when..."' },
      { icon: ICONS.compass, text: '"Your actions show..."' },
    ],
    daysRequired: 30,
  },
  deepanalysis: {
    icon: ICONS.sparkles,
    title: 'Deep patterns',
    description: "After more conversations, I'll mine for deeper insights.",
    previewItems: [
      { icon: ICONS.brain, text: 'Cross-conversation patterns' },
      { icon: ICONS.trendingUp, text: 'Predictive insights' },
      { icon: ICONS.compass, text: 'Values alignment tracking' },
    ],
    daysRequired: 21,
  },
};

function getTeaserConfig(tab: string): TeaserConfig {
  switch (tab) {
    case 'insights':
      return TEASER_CONFIGS.insights;
    case 'loops':
      return TEASER_CONFIGS.loops;
    case 'commitments':
      return TEASER_CONFIGS.commitments;
    case 'relationships':
      return TEASER_CONFIGS.relationships;
    case 'patterns':
      return TEASER_CONFIGS.patterns;
    case 'coaching':
      return TEASER_CONFIGS.coaching;
    case 'awareness':
      return TEASER_CONFIGS.awareness;
    case 'deep':
    case 'deepanalysis':
      return TEASER_CONFIGS.deepanalysis;
    default:
      return TEASER_CONFIGS.insights;
  }
}

export function renderEmptyTeaser(tab: string): string {
  const config = getTeaserConfig(tab);
  const metrics = relationshipStageService.getMetrics();
  const daysRemaining = Math.max(0, config.daysRequired - metrics.daysSinceFirstMeeting);
  const isAlmostUnlocked = daysRemaining <= 3 && daysRemaining > 0;

  return `
    <div class="semantic-teaser">
      <div class="semantic-teaser__badge">
        <span class="semantic-teaser__badge-icon">${ICONS.eye}</span>
        Preview
      </div>

      <div class="semantic-teaser__header">
        <div class="semantic-teaser__icon">${config.icon}</div>
        <h3 class="semantic-teaser__title">${config.title}</h3>
        <p class="semantic-teaser__description">${config.description}</p>
      </div>

      <div class="semantic-teaser__preview">
        ${config.previewItems
          .map(
            (item, i) => `
          <div class="semantic-teaser__item" style="animation-delay: ${i * 100}ms">
            <span class="semantic-teaser__item-icon">${item.icon}</span>
            <span class="semantic-teaser__item-text">${item.text}</span>
          </div>
        `
          )
          .join('')}
        <div class="semantic-teaser__fade"></div>
      </div>

      <div class="semantic-teaser__unlock ${isAlmostUnlocked ? 'semantic-teaser__unlock--soon' : ''}">
        ${
          daysRemaining > 0
            ? `<p class="semantic-teaser__unlock-text">After ${daysRemaining} more day${daysRemaining !== 1 ? 's' : ''}, this will be yours.</p>`
            : `<p class="semantic-teaser__unlock-text">Keep chatting to unlock these insights.</p>`
        }
      </div>

      <div class="semantic-teaser__cta">
        Every conversation brings us closer.
      </div>
    </div>
  `;
}
