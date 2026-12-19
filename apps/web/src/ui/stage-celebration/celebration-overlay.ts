/**
 * Stage Celebration Overlay DOM & Rendering
 *
 * Builds the milestone celebration modal and renders stage-up details,
 * mini journey progress, unlocks, and optional celebration sound.
 *
 * @module stage-celebration/celebration-overlay
 */

import { t } from '../../i18n/index.js';
import {
  getTranslatedStageName,
  relationshipStageService,
  type StageChangeEvent,
} from '../../services/relationship-stage.service.js';
import { createLogger } from '../../utils/logger.js';
import { STAGE_ICONS } from './icons.js';
import { CELEBRATION_STAGES, STAGE_UNLOCKS } from './types.js';

export function createCelebrationOverlayDom(onHide: () => void): HTMLElement {
  const overlay = document.createElement('div');
  overlay.className = 'relationship-celebration';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'celebration-title');

  overlay.innerHTML = `
    <div class="celebration-backdrop"></div>
    <div class="celebration-card">
      <!-- Celebration Header -->
      <div class="celebration-icon">${STAGE_ICONS.sparkles}</div>
      <p class="celebration-eyebrow">${t('stages.milestoneReached')}</p>
      <h2 class="celebration-title" id="celebration-title"></h2>
      <p class="celebration-message"></p>
      
      <!-- Mini Journey Map -->
      <div class="celebration-journey-mini">
        <div class="celebration-journey-path"></div>
      </div>
      
      <!-- Stage Badge -->
      <div class="celebration-stage-badge">
        <span class="stage-from"></span>
        <span class="stage-arrow">${STAGE_ICONS.chevronRight}</span>
        <span class="stage-to"></span>
      </div>
      
      <!-- What's Unlocked -->
      <div class="celebration-unlocks">
        <p class="celebration-unlocks-label">${t('stageCelebration.nowAvailable')}</p>
        <ul class="celebration-unlocks-list"></ul>
      </div>
      
      <button aria-label="${t('stages.continueOurJourney')}" class="celebration-dismiss">
        <span>${t('stages.continueOurJourney')}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="celebration-dismiss-icon"><path d="m9 18 6-6-6-6"/></svg>
      </button>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector('.celebration-backdrop')?.addEventListener('click', onHide);
  overlay.querySelector('.celebration-dismiss')?.addEventListener('click', onHide);

  return overlay;
}

export function renderCelebrationOverlay(
  overlay: HTMLElement,
  event: StageChangeEvent
): void {
  const stageUpMsg = relationshipStageService.getStageUpMessage(event.newStage);
  const newStageIndex = CELEBRATION_STAGES.indexOf(event.newStage);

  const title = overlay.querySelector('.celebration-title');
  const message = overlay.querySelector('.celebration-message');
  const stageFrom = overlay.querySelector('.stage-from');
  const stageTo = overlay.querySelector('.stage-to');

  if (title) title.textContent = stageUpMsg.title;
  if (message) message.textContent = stageUpMsg.message;
  if (stageFrom) stageFrom.textContent = getTranslatedStageName(event.previousStage);
  if (stageTo) stageTo.textContent = getTranslatedStageName(event.newStage);

  const journeyPath = overlay.querySelector('.celebration-journey-path');
  if (journeyPath) {
    journeyPath.innerHTML = CELEBRATION_STAGES.map((_stage, i) => {
      const isPast = i < newStageIndex;
      const isCurrent = i === newStageIndex;
      const stateClass = isPast ? 'past' : isCurrent ? 'current' : 'future';
      return `
        <div class="celebration-journey-node celebration-journey-node--${stateClass}">
          <div class="celebration-journey-dot"></div>
        </div>
        ${i < CELEBRATION_STAGES.length - 1 ? `<div class="celebration-journey-connector celebration-journey-connector--${isPast || isCurrent ? 'filled' : 'empty'}"></div>` : ''}
      `;
    }).join('');
  }

  const unlocksList = overlay.querySelector('.celebration-unlocks-list');
  const unlocks = STAGE_UNLOCKS[event.newStage] || [];
  if (unlocksList) {
    unlocksList.innerHTML = unlocks
      .map(
        (unlock) =>
          `<li class="celebration-unlock-item">${STAGE_ICONS.sparkles}<span>${t(unlock)}</span></li>`
      )
      .join('');
  }

  const unlocksSection = overlay.querySelector('.celebration-unlocks') as HTMLElement;
  if (unlocksSection) {
    unlocksSection.style.display = unlocks.length > 0 ? '' : 'none';
  }

  overlay.classList.add('visible');

  try {
    const audio = new Audio('/sounds/level-up.mp3');
    audio.volume = 0.3;
    audio.play().catch((e) => {
      if (import.meta.env?.DEV) createLogger('RelProgress').debug('Audio play blocked:', e);
    });
  } catch {
    // Sound initialization failed - non-critical
  }
}
