/**
 * Journey Map & Milestone Scrapbook Renderers
 *
 * Horizontal relationship stage path and polaroid-style milestone category
 * cards for the Journey modal.
 *
 * @module journey/milestones-view
 */

import { t } from '../../i18n/index.js';
import { getCategoryIcon } from '../ferni-milestone-icons.js';
import type { getMilestones } from '../ferni-milestones.ui.js';
import { escapeHtml } from './trust-insights.js';
import type { JourneyCategoryMeta } from './types.js';

const STAGE_ORDER = [
  'first-meeting',
  'getting-started',
  'building-trust',
  'established',
  'deep-partnership',
] as const;

const STAGE_LABELS: Record<string, string> = {
  'first-meeting': 'First Meeting',
  'getting-started': 'Getting Started',
  'building-trust': 'Building Trust',
  'established': 'Established',
  'deep-partnership': 'Deep Partnership',
};

/**
 * Render horizontal journey map showing all stages
 * Current stage has "you are here" indicator with breathing animation
 */
export function renderJourneyMap(currentStage: string, progressPercent: number): string {
  const currentIndex = STAGE_ORDER.indexOf(currentStage as (typeof STAGE_ORDER)[number]);

  return `
    <section class="journey-map-section">
      <div class="journey-map" role="navigation" aria-label="${t('journey.yourJourney')}">
        <div class="journey-map__path">
          ${STAGE_ORDER.map((stage, index) => {
            const isPast = index < currentIndex;
            const isCurrent = index === currentIndex;
            const stateClass = isPast ? 'journey-map__stage--past' : isCurrent ? 'journey-map__stage--current' : 'journey-map__stage--future';

            // Calculate connector fill
            const connectorFill = isPast ? 100 : isCurrent ? progressPercent : 0;

            return `
              ${index > 0 ? `
                <div class="journey-map__connector ${isPast ? 'journey-map__connector--filled' : ''}">
                  <div class="journey-map__connector-fill" style="--fill-progress: ${connectorFill}%"></div>
                </div>
              ` : ''}
              <div class="journey-map__stage ${stateClass}" role="listitem" tabindex="0" aria-label="${STAGE_LABELS[stage]}${isCurrent ? ` - ${t('journey.currentStage')}` : ''}">
                <div class="journey-map__node">
                  ${isCurrent ? '<div class="journey-map__pulse"></div>' : ''}
                  <div class="journey-map__node-inner"></div>
                </div>
                <span class="journey-map__label">${STAGE_LABELS[stage]}</span>
                ${isCurrent ? `<span class="journey-map__here">${t('journey.youAreHere')}</span>` : ''}
              </div>
            `;
          }).join('')}
        </div>
        <p class="journey-map__hint">${t('journey.conversationHint')}</p>
      </div>
    </section>
  `;
}

export function renderCategory(
  category: string,
  items: ReturnType<typeof getMilestones>,
  categoryMeta: Record<string, JourneyCategoryMeta>
): string {
  const meta = categoryMeta[category] ?? categoryMeta.relationship;
  if (!meta) return '';

  const celebratedInCategory = items.filter((m) => m.celebrated).length;

  return `
    <section class="journey-category" data-category="${category}">
      <header class="journey-category__header">
        <span class="journey-category__icon" style="color: ${meta.color}">
          ${meta.icon}
        </span>
        <h3 class="journey-category__title">${t(meta.titleKey)}</h3>
        <span class="journey-category__count">${celebratedInCategory}/${items.length}</span>
      </header>
      <div class="journey-scrapbook">
        ${items.map((m) => renderMilestoneCard(m, meta.color)).join('')}
      </div>
    </section>
  `;
}

/**
 * Render milestone as a polaroid-style scrapbook card
 * Celebrated milestones show full details with warm glow
 * Locked milestones are mysterious silhouettes inviting discovery
 */
function renderMilestoneCard(milestone: ReturnType<typeof getMilestones>[0], color: string): string {
  const isCelebrated = milestone.celebrated;
  const hasProgress = milestone.target && milestone.progress !== undefined;
  const progressPercent = hasProgress
    ? Math.min(100, Math.round(((milestone.progress ?? 0) / (milestone.target ?? 1)) * 100))
    : 0;

  // Random slight rotation for organic scrapbook feel
  const rotation = (Math.random() * 4 - 2).toFixed(2);

  // Format celebration date
  let dateStr = '';
  if (isCelebrated && milestone.celebratedAt) {
    const date = new Date(milestone.celebratedAt);
    dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  // Emoji/icon for the milestone type (or mystery for locked)
  const milestoneIcon = getCategoryIcon(milestone.category).replace(/width="24" height="24"/, 'width="28" height="28"');

  if (isCelebrated) {
    // Celebrated - full polaroid with details
    return `
      <div class="journey-polaroid journey-polaroid--celebrated" 
           style="--milestone-color: ${color}; --rotate: ${rotation}deg"
           tabindex="0"
           role="button"
           aria-label="${escapeHtml(t(milestone.name))}">
        <div class="journey-polaroid__image">
          <div class="journey-polaroid__glow"></div>
          <span class="journey-polaroid__emoji" aria-hidden="true">${milestoneIcon}</span>
        </div>
        <div class="journey-polaroid__caption">
          <span class="journey-polaroid__title">${escapeHtml(t(milestone.name))}</span>
          <p class="journey-polaroid__message">${escapeHtml(t(milestone.message))}</p>
          <div class="journey-polaroid__footer">
            ${dateStr ? `<span class="journey-polaroid__date">${dateStr}</span>` : ''}
            ${milestone.personaId ? `<span class="journey-polaroid__persona">with ${milestone.personaId}</span>` : ''}
          </div>
        </div>
      </div>
    `;
  } else {
    // Locked - mysterious silhouette card
    return `
      <div class="journey-polaroid journey-polaroid--locked" 
           style="--milestone-color: ${color}; --rotate: ${rotation}deg"
           tabindex="0"
           role="button"
           aria-label="${t('journey.mysteryMilestone', 'Mystery milestone - keep exploring to discover')}">
        <div class="journey-polaroid__image journey-polaroid__image--mystery">
          <span class="journey-polaroid__mystery-icon">?</span>
        </div>
        <div class="journey-polaroid__caption">
          <span class="journey-polaroid__title">${escapeHtml(milestone.subtitle ? t(milestone.subtitle) : t('journey.mysteryAwaits'))}</span>
          ${hasProgress ? `
            <div class="journey-polaroid__progress">
              <div class="journey-polaroid__progress-fill" style="width: ${progressPercent}%"></div>
            </div>
            <span class="journey-polaroid__hint">${t('teamRoster.percentDiscovered', { percent: progressPercent })}</span>
          ` : `
            <span class="journey-polaroid__hint">${t('journey.mysteryAwaits')}</span>
          `}
        </div>
      </div>
    `;
  }
}
