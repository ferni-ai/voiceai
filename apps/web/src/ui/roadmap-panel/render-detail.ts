/**
 * Roadmap Panel Feature Detail Renderer
 */

import { t } from '../../i18n/index.js';
import { roadmapService, STAGE_INFO, type RoadmapFeature } from '../../services/roadmap.service.js';
import { ICONS } from './icons.js';
import { formatRoadmapNumber } from './types.js';

export function renderFeatureDetailHtml(feature: RoadmapFeature): string {
  const stageInfo = STAGE_INFO[feature.stage];
  const seedsPlanted = roadmapService.getSeedsPlanted(feature.id);
  const seedBalance = roadmapService.getSeedBalance();
  const featureIcon = ICONS[feature.icon] ?? ICONS.sparkles;
  const stageIcon = ICONS[stageInfo.icon] ?? '';

  return `
      <div class="roadmap-panel__backdrop"></div>
      <div class="roadmap-panel__card roadmap-panel__card--detail">
        <header class="roadmap-panel__header">
          <button class="roadmap-panel__back" aria-label="${t('common.back')}">${ICONS.back}</button>
          <div class="roadmap-panel__header-content">
            <p class="roadmap-panel__eyebrow">
              <span class="roadmap-panel__eyebrow-icon">${ICONS.leaf}</span>
              ${t('roadmap.eyebrow')}
            </p>
            <h2 class="roadmap-panel__title" id="roadmap-title">${feature.headline}</h2>
          </div>
          <div class="roadmap-panel__seed-balance" title="${t('roadmap.seedBalanceTooltip') || 'Your seeds to plant on features'}">
            <span class="roadmap-panel__seed-icon">${ICONS.seed}</span>
            <span class="roadmap-panel__seed-count">${seedBalance}</span>
          </div>
          <button class="roadmap-panel__close" aria-label="${t('common.close')}">${ICONS.close}</button>
        </header>

        <div class="roadmap-panel__body">
          <div class="roadmap-detail__header">
            <div class="roadmap-detail__icon ${stageInfo.colorClass}">
              ${featureIcon}
            </div>
            <div class="roadmap-detail__stage ${stageInfo.colorClass}">
              <span class="roadmap-detail__stage-icon">${stageIcon}</span>
              ${stageInfo.label}
            </div>
          </div>

          <p class="roadmap-detail__description">${feature.description}</p>

          <div class="roadmap-detail__section">
            <h3 class="roadmap-detail__section-title">${t('roadmap.betterThanHuman')}</h3>
            <ul class="roadmap-detail__list">
              ${feature.superhuman.map((s) => `<li class="roadmap-detail__list-item">${s}</li>`).join('')}
            </ul>
          </div>

          ${renderExistingSection(feature)}
          ${renderVoteSection(feature, seedsPlanted, seedBalance)}
        </div>
      </div>
    `;
}

function renderExistingSection(feature: RoadmapFeature): string {
  if (!feature.existing || feature.existing.length === 0) return '';

  return `
      <div class="roadmap-detail__section roadmap-detail__section--existing">
        <h3 class="roadmap-detail__section-title">${t('roadmap.alreadyGrowing')}</h3>
        <ul class="roadmap-detail__list roadmap-detail__list--existing">
          ${feature.existing
            .map(
              (item) =>
                `<li class="roadmap-detail__list-item"><span class="roadmap-detail__check">${ICONS.check}</span> ${item}</li>`
            )
            .join('')}
        </ul>
      </div>
    `;
}

function renderVoteSection(
  feature: RoadmapFeature,
  seedsPlanted: number,
  seedBalance: number
): string {
  if (!feature.canVote) return '';

  const hasVoted = seedsPlanted > 0;
  const totalSeeds = feature.totalSeeds ?? 0;
  const uniqueVoters = feature.uniqueVoters ?? 0;

  return `
      <div class="roadmap-detail__vote">
        <div class="roadmap-detail__seed-stats">
          <div class="roadmap-detail__seed-total">
            <span class="roadmap-detail__seed-total-icon">${ICONS.seed}</span>
            <span class="roadmap-detail__seed-total-label">${t('roadmap.seedsPlanted', {
              count: `<span class="roadmap-detail__seed-total-count">${formatRoadmapNumber(totalSeeds)}</span>`,
            })}</span>
          </div>
          <div class="roadmap-detail__seed-gardeners">
            ${
              t('roadmap.gardeners', { count: formatRoadmapNumber(uniqueVoters) }) ||
              `${formatRoadmapNumber(uniqueVoters)} gardeners`
            }
          </div>
        </div>

        ${
          hasVoted
            ? `
          <div class="roadmap-detail__your-seeds">
            <span class="roadmap-detail__your-seeds-label">${t('roadmap.yourSeeds') || 'Your seeds'}:</span>
            <span class="roadmap-detail__your-seeds-count">${seedsPlanted}</span>
          </div>
        `
            : ''
        }

        ${renderSeedAllocator(feature, seedBalance)}

        ${
          hasVoted
            ? `
          <button class="roadmap-detail__remove-btn"
                  data-action="unplant"
                  data-feature="${feature.id}">
            ${t('roadmap.removeSeeds') || 'Remove my seeds'} (${t('roadmap.refund50') || '50% refund'})
          </button>
        `
            : ''
        }
      </div>
    `;
}

function renderSeedAllocator(feature: RoadmapFeature, seedBalance: number): string {
  if (seedBalance <= 0) {
    return `
        <p class="roadmap-detail__vote-hint roadmap-detail__vote-hint--empty">
          ${t('roadmap.noSeedsHint') || 'Have more conversations to earn seeds!'}
        </p>
      `;
  }

  return `
      <div class="roadmap-detail__allocator">
        <label class="roadmap-detail__allocator-label">
          ${t('roadmap.plantSeeds') || 'Plant seeds on this feature'}
        </label>
        <div class="roadmap-detail__slider-row">
          <button class="roadmap-detail__slider-btn" data-action="decrease" aria-label="${t('accessibility.decrease')}">−</button>
          <div class="roadmap-detail__slider-container">
            <input type="range"
                   class="roadmap-detail__slider" aria-label="${t('roadmap.plantSeeds')}"
                   min="1"
                   max="${Math.min(10, seedBalance)}"
                   value="1"
                   data-feature="${feature.id}">
            <div class="roadmap-detail__slider-track"></div>
          </div>
          <button class="roadmap-detail__slider-btn" data-action="increase" aria-label="${t('accessibility.increase')}">+</button>
        </div>
        <div class="roadmap-detail__slider-value">
          <span class="roadmap-detail__slider-seeds">${ICONS.seed}</span>
          <span class="roadmap-detail__slider-count">1</span>
          <span class="roadmap-detail__slider-label">${t('roadmap.seedsToPlant') || 'seed to plant'}</span>
        </div>
        <button class="roadmap-detail__plant-btn"
                data-action="plant-multiple"
                data-feature="${feature.id}">
          <span class="roadmap-detail__plant-btn-icon">${ICONS.seed}</span>
          <span class="roadmap-detail__plant-btn-text">${t('roadmap.plantNow') || 'Plant Now'}</span>
        </button>
      </div>
    `;
}
