/**
 * Roadmap Panel Overview & Loading View Renderers
 */

import { isNoStreaksOn } from '../../config/no-streaks.js';
import { t } from '../../i18n/index.js';
import {
  roadmapService,
  smartPromptTracker,
  STAGE_INFO,
  type RoadmapFeature,
  type SmartPromptRecommendation,
} from '../../services/roadmap.service.js';
import { getCurrentStreak, getNextStreakMilestone } from '../../services/seeds-economy.service.js';
import { ICONS } from './icons.js';
import { CATEGORY_PLATFORM, formatRoadmapNumber } from './types.js';

export function renderLoadingHtml(): string {
  return `
      <div class="roadmap-panel__backdrop"></div>
      <div class="roadmap-panel__card">
        <div class="roadmap-panel__loading">
          <div class="roadmap-panel__loading-icon">${ICONS.seed}</div>
          <p class="roadmap-panel__loading-text">${t('roadmap.loading') || 'Loading...'}</p>
        </div>
      </div>
    `;
}

export function renderOverviewHtml(): string {
  const features = roadmapService.getAllFeatures();
  const connectFeatures = features.filter((f) => f.category === 'connect');
  const personalizeFeatures = features.filter((f) => f.category === 'personalize');
  const coreFeatures = features.filter((f) => f.category === CATEGORY_PLATFORM);
  const seedBalance = roadmapService.getSeedBalance();

  return `
      <div class="roadmap-panel__backdrop"></div>
      <div class="roadmap-panel__card">
        <header class="roadmap-panel__header">
          <div class="roadmap-panel__header-content">
            <p class="roadmap-panel__eyebrow">
              <span class="roadmap-panel__eyebrow-icon">${ICONS.leaf}</span>
              ${t('roadmap.eyebrow')}
            </p>
            <h2 class="roadmap-panel__title" id="roadmap-title">${t('roadmap.title')}</h2>
          </div>
          <div class="roadmap-panel__header-stats">
            <div class="roadmap-panel__seed-balance" data-seeds-info>
              <span class="roadmap-panel__seed-icon">${ICONS.seed}</span>
              <span class="roadmap-panel__seed-count">${seedBalance}</span>
              <span class="roadmap-panel__seed-info-trigger" role="button" tabindex="0" title="${t('roadmap.howSeedsWork.title') || 'How do seeds work?'}">?</span>
            </div>
            ${renderStreakProgress()}
          </div>
          <button class="roadmap-panel__close" aria-label="${t('common.close')}">${ICONS.close}</button>
        </header>

        <div class="roadmap-panel__body">
          <p class="roadmap-panel__intro">${t('roadmap.intro')}</p>

          <button class="roadmap-panel__suggest-btn" ${seedBalance < 5 ? 'disabled' : ''}>
            <span class="roadmap-panel__suggest-icon">${ICONS.lightbulb}</span>
            <span class="roadmap-panel__suggest-text">${t('roadmap.plantNewSeed') || 'Plant a New Seed'}</span>
            <span class="roadmap-panel__suggest-cost">${t('roadmap.costSeeds', { count: 5 }) || '5 seeds'}</span>
          </button>

          ${renderRecommendations()}
          ${renderSection('connect', t('roadmap.sections.connect'), connectFeatures)}
          ${renderSection('personalize', t('roadmap.sections.personalize'), personalizeFeatures)}
          ${renderSection(CATEGORY_PLATFORM, t('roadmap.sections.platform'), coreFeatures)}
        </div>

        <footer class="roadmap-panel__footer">
          <p class="roadmap-panel__footer-text">${t('roadmap.footerText')}</p>
        </footer>
      </div>
    `;
}

export function renderSeedsTooltipHtml(): string {
  const streakItems = isNoStreaksOn()
    ? ''
    : `<li>
          <span class="roadmap-panel__seeds-tooltip-icon">${ICONS.flame}</span>
          <span>${t('roadmap.howSeedsWork.streak7')}</span>
        </li>
        <li>
          <span class="roadmap-panel__seeds-tooltip-icon">${ICONS.star}</span>
          <span>${t('roadmap.howSeedsWork.streak30')}</span>
        </li>`;

  return `
      <div class="roadmap-panel__seeds-tooltip-arrow"></div>
      <h4 class="roadmap-panel__seeds-tooltip-title">
        ${t('roadmap.howSeedsWork.title') || 'How Seeds Work'}
      </h4>
      <ul class="roadmap-panel__seeds-tooltip-list">
        <li>
          <span class="roadmap-panel__seeds-tooltip-icon">${ICONS.conversation}</span>
          <span>${t('roadmap.howSeedsWork.conversation')}</span>
        </li>
        ${streakItems}
        <li>
          <span class="roadmap-panel__seeds-tooltip-icon">${ICONS.lightbulb}</span>
          <span>${t('roadmap.howSeedsWork.suggest') || 'Suggest a feature: -5 seeds'}</span>
        </li>
        <li>
          <span class="roadmap-panel__seeds-tooltip-icon">${ICONS.vote}</span>
          <span>${t('roadmap.howSeedsWork.vote') || 'Vote for features: 1-10 seeds'}</span>
        </li>
      </ul>
      <p class="roadmap-panel__seeds-tooltip-note">
        ${t('roadmap.howSeedsWork.note') || 'Seeds help us prioritize what to build next!'}
      </p>
    `;
}

function renderStreakProgress(): string {
  if (isNoStreaksOn()) return '';
  const currentStreak = getCurrentStreak();
  const nextMilestone = getNextStreakMilestone();

  if (currentStreak === 0) {
    return `
        <div class="roadmap-panel__streak-progress roadmap-panel__streak-progress--inactive">
          <span class="roadmap-panel__streak-icon">${ICONS.flame}</span>
          <span class="roadmap-panel__streak-text">${t('roadmap.streak.startStreak') || 'Start a streak!'}</span>
        </div>
      `;
  }

  const progress = nextMilestone ? Math.min((currentStreak / nextMilestone) * 100, 100) : 100;
  const daysToGo = nextMilestone ? nextMilestone - currentStreak : 0;

  return `
      <div class="roadmap-panel__streak-progress" title="${t('roadmap.streak.tooltip', { days: currentStreak }) || `${currentStreak} day streak!`}">
        <span class="roadmap-panel__streak-icon">${ICONS.flame}</span>
        <span class="roadmap-panel__streak-count">${currentStreak}</span>
        ${
          nextMilestone
            ? `
          <div class="roadmap-panel__streak-bar">
            <div class="roadmap-panel__streak-bar-fill" style="width: ${progress}%"></div>
          </div>
          <span class="roadmap-panel__streak-next" title="${t('roadmap.streak.nextReward', { days: daysToGo }) || `${daysToGo} days to next reward`}">
            ${nextMilestone}
          </span>
        `
            : `
          <span class="roadmap-panel__streak-complete">✓</span>
        `
        }
      </div>
    `;
}

function renderSection(_category: string, title: string, features: RoadmapFeature[]): string {
  if (features.length === 0) return '';

  return `
      <section class="roadmap-panel__section">
        <h3 class="roadmap-panel__section-title">${title}</h3>
        <div class="roadmap-panel__grid">
          ${features.map((f) => renderFeatureCard(f)).join('')}
        </div>
      </section>
    `;
}

function renderRecommendations(): string {
  const recommendations = smartPromptTracker.getRecommendations();
  if (recommendations.length === 0) return '';

  const topRecs = recommendations.slice(0, 3);

  return `
      <section class="roadmap-panel__recommendations">
        <div class="roadmap-panel__recommendations-header">
          <span class="roadmap-panel__recommendations-icon">${ICONS.sparkles}</span>
          <h3 class="roadmap-panel__recommendations-title">
            ${t('roadmap.recommendedForYou') || 'Recommended for you'}
          </h3>
        </div>
        <p class="roadmap-panel__recommendations-subtitle">
          ${t('roadmap.recommendedSubtitle') || 'Based on your conversations'}
        </p>
        <div class="roadmap-panel__recommendations-list">
          ${topRecs.map((rec) => renderRecommendationCard(rec)).join('')}
        </div>
      </section>
    `;
}

function renderRecommendationCard(rec: SmartPromptRecommendation): string {
  const stageInfo = STAGE_INFO[rec.feature.stage];
  const featureIcon = ICONS[rec.feature.icon] ?? ICONS.sparkles;
  const triggerSample = rec.matchedTriggers.slice(0, 2).join(', ');
  const confidenceIcon =
    rec.confidence === 'high'
      ? ICONS.target
      : rec.confidence === 'medium'
        ? ICONS.lightbulb
        : ICONS.seed;

  return `
      <button class="roadmap-recommendation" data-feature-id="${rec.featureId}" data-rec-confidence="${rec.confidence}">
        <div class="roadmap-recommendation__badge">${confidenceIcon}</div>
        <div class="roadmap-recommendation__content">
          <div class="roadmap-recommendation__header">
            <span class="roadmap-recommendation__icon">${featureIcon}</span>
            <span class="roadmap-recommendation__headline">${rec.feature.headline}</span>
          </div>
          <p class="roadmap-recommendation__reason">
            ${t('roadmap.youMentioned') || "You've mentioned"} "${triggerSample}"
          </p>
          <div class="roadmap-recommendation__meta">
            <span class="roadmap-recommendation__stage ${stageInfo.colorClass}">${stageInfo.label}</span>
            <span class="roadmap-recommendation__cta">${t('roadmap.learnMore') || 'Learn more'} →</span>
          </div>
        </div>
        <button class="roadmap-recommendation__dismiss" data-dismiss="${rec.featureId}" aria-label="${t('common.dismiss') || 'Dismiss'}">
          ×
        </button>
      </button>
    `;
}

function renderFeatureCard(feature: RoadmapFeature): string {
  const stageInfo = STAGE_INFO[feature.stage];
  const hasVoted = roadmapService.hasVoted(feature.id);
  const seedsPlanted = roadmapService.getSeedsPlanted(feature.id);
  const featureIcon = ICONS[feature.icon] ?? ICONS.sparkles;
  const stageIcon = ICONS[stageInfo.icon] ?? '';
  const totalSeeds = feature.totalSeeds ?? 0;

  return `
      <button class="roadmap-card" data-feature-id="${feature.id}" data-stage="${feature.stage}">
        <div class="roadmap-card__header">
          <div class="roadmap-card__icon">${featureIcon}</div>
          <span class="roadmap-card__stage ${stageInfo.colorClass}">
            <span class="roadmap-card__stage-icon">${stageIcon}</span>
            ${stageInfo.label}
          </span>
        </div>
        <h4 class="roadmap-card__headline">${feature.headline}</h4>
        ${
          feature.canVote
            ? `
          <div class="roadmap-card__interest">
            <span class="roadmap-card__seed-indicator ${hasVoted ? 'roadmap-card__seed-indicator--voted' : ''}">
              ${ICONS.seed}
            </span>
            <span class="roadmap-card__count">
              ${formatRoadmapNumber(totalSeeds)}${seedsPlanted > 0 ? ` · ${seedsPlanted} ${t('roadmap.yours') || 'yours'}` : ''}
            </span>
          </div>
        `
            : ''
        }
        <span class="roadmap-card__chevron">${ICONS.chevronRight}</span>
      </button>
    `;
}
