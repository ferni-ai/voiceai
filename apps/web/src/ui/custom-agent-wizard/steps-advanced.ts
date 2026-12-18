/**
 * Custom Agent Wizard Steps 4-5 Renderers (Personality & Memories/Review)
 *
 * @module custom-agent-wizard/steps-advanced
 */

import { t } from '../../i18n/index.js';
import { getAgentTypes } from '../../services/custom-agent.service.js';
import { effectiveVoiceOption } from '../voice-clone-entry.js';
import { COGNITIVE_PROFILES, PERSONALITY_TRAIT_LIST } from './icons.js';
import { wizardState } from './state.js';

const PERSONALITY_SLIDERS = [
  {
    trait: 'warmth',
    defaultValue: 0.5,
    labelKey: 'customAgentWizard.personalitySlider.warmth',
    minKey: 'customAgentWizard.personalitySlider.warmthMin',
    maxKey: 'customAgentWizard.personalitySlider.warmthMax',
  },
  {
    trait: 'humorLevel',
    defaultValue: 0.3,
    labelKey: 'customAgentWizard.personalitySlider.humor',
    minKey: 'customAgentWizard.personalitySlider.humorMin',
    maxKey: 'customAgentWizard.personalitySlider.humorMax',
  },
  {
    trait: 'directness',
    defaultValue: 0.5,
    labelKey: 'customAgentWizard.personalitySlider.directness',
    minKey: 'customAgentWizard.personalitySlider.directnessMin',
    maxKey: 'customAgentWizard.personalitySlider.directnessMax',
  },
  {
    trait: 'energy',
    defaultValue: 0.5,
    labelKey: 'customAgentWizard.personalitySlider.energy',
    minKey: 'customAgentWizard.personalitySlider.energyMin',
    maxKey: 'customAgentWizard.personalitySlider.energyMax',
  },
] as const;

/** Renders Step 4: Personality */
export function renderPersonalityStep(): string {
  const personality = wizardState.draft.personality || {};

  return `
    <div class="wizard-step wizard-step--personality">
      <div class="step-header">
        <h2 class="step-title" id="wizard-title">${t('customAgentWizard.personalityStep.title')}</h2>
        <p class="step-subtitle">${t('customAgentWizard.personalityStep.subtitle')}</p>
      </div>
      
      <div class="personality-form">
        <div class="personality-sliders">
          ${PERSONALITY_SLIDERS.map((slider) => {
            const raw = personality[slider.trait] || slider.defaultValue;
            const pct = Math.round(raw * 100);
            return `
              <div class="slider-group">
                <label class="slider-label">
                  <span>${t(slider.labelKey)}</span>
                  <span class="slider-value">${pct}%</span>
                </label>
                <input
                  type="range"
                  class="personality-slider"
                  data-trait="${slider.trait}"
                  min="0" max="100"
                  value="${raw * 100}"
                />
                <div class="slider-labels">
                  <span>${t(slider.minKey)}</span>
                  <span>${t(slider.maxKey)}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="personality-traits">
          <label class="form-label">${t('customAgentWizard.personalityTraits')}</label>
          <div class="traits-grid">
            ${PERSONALITY_TRAIT_LIST.map(
              (trait) => `
              <button 
                type="button" 
                class="trait-chip ${(personality.traits || []).includes(trait) ? 'trait-chip--selected' : ''}" 
                data-trait-chip="${trait}"
              >${trait}</button>
            `
            ).join('')}
          </div>
        </div>

        <div class="personality-profile">
          <label class="form-label">${t('customAgentWizard.cognitiveStyle')}</label>
          <div class="profile-options">
            ${COGNITIVE_PROFILES.map((profile) => {
              const selected =
                profile.id === 'balanced'
                  ? (personality.cognitiveProfile || 'balanced') === 'balanced'
                  : personality.cognitiveProfile === profile.id;
              return `
                <button
                  type="button"
                  class="profile-option ${selected ? 'profile-option--selected' : ''}"
                  data-profile="${profile.id}"
                >
                  <span class="profile-icon">${profile.svg}</span>
                  <span class="profile-name">${t(profile.nameKey)}</span>
                  <span class="profile-desc">${t(profile.descKey)}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

/** Renders Step 5: Memories & Review */
export function renderMemoriesStep(): string {
  const { draft } = wizardState;
  const memories = draft.memories || [];
  const isDigitalTwin = draft.type === 'twin';
  const voiceChoice = effectiveVoiceOption(draft.voiceOption);
  const voiceSummary =
    voiceChoice === 'clone'
      ? t('customAgentWizard.review.customClone')
      : voiceChoice === 'library'
        ? t('customAgentWizard.review.libraryVoice')
        : t('customAgentWizard.review.defaultName');

  return `
    <div class="wizard-step wizard-step--memories">
      <div class="step-header">
        <h2 class="step-title" id="wizard-title">${isDigitalTwin ? t('customAgentWizard.memoriesStep.digitalTwinTitle') : t('customAgentWizard.steps.memories')}</h2>
        <p class="step-subtitle">${isDigitalTwin ? t('customAgentWizard.memoriesStep.digitalTwinSubtitle') : t('customAgentWizard.steps.memoriesSubtitle')}</p>
      </div>
      
      <div class="memories-section">
        ${
          isDigitalTwin
            ? `
          <div class="journal-prompt">
            <p class="journal-hint">${t('customAgentWizard.memoriesStep.journalHint')}</p>
            <div class="recording-area" id="memory-recording-area">
              <button class="recording-btn large-btn" id="journal-record-btn">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                </svg>
                ${t('accessibility.recordJournalEntry')}
              </button>
            </div>
          </div>
        `
            : `
          <div class="memory-types">
            <button class="memory-type-btn" data-memory-type="story">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
              </svg>
              ${t('accessibility.addStory')}
            </button>
            <button class="memory-type-btn" data-memory-type="wisdom">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="16" x2="12" y2="12"></line>
                <line x1="12" y1="8" x2="12.01" y2="8"></line>
              </svg>
              ${t('accessibility.addWisdom')}
            </button>
            <button class="memory-type-btn" data-memory-type="sharedMoment">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
              </svg>
              ${t('accessibility.addMoment')}
            </button>
          </div>
        `
        }

        <div class="added-memories" id="added-memories">
          ${
            memories.length > 0
              ? `
            <h4 class="memories-header">${t('customAgentWizard.memoriesStep.addedMemoriesHeader', { count: memories.length })}</h4>
            <div class="memories-list">
              ${memories
                .map(
                  (mem, i) => `
                <div class="memory-item" data-memory-index="${i}">
                  <span class="memory-type-badge">${mem.type}</span>
                  <p class="memory-preview">${mem.title || mem.phrase || mem.content.substring(0, 50)}...</p>
                  <button class="memory-remove" data-remove-memory="${i}" aria-label="${t('accessibility.removeMemory')}">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
              `
                )
                .join('')}
            </div>
          `
              : `<p class="no-memories-hint">${t('customAgentWizard.memoriesStep.addMemoriesHint')}</p>`
          }
        </div>
      </div>

      <div class="review-section">
        <h3 class="review-title">${t('customAgentWizard.review.title')}</h3>
        <div class="review-summary">
          <div class="summary-item">
            <span class="summary-label">${t('customAgentWizard.review.nameSummaryLabel')}</span>
            <span class="summary-value">${draft.displayName || draft.name || t('customAgentWizard.review.defaultName')}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">${t('customAgentWizard.review.typeSummaryLabel')}</span>
            <span class="summary-value">${t(getAgentTypes().find((info) => info.id === draft.type)?.nameKey ?? 'customAgentWizard.review.defaultName')}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">${t('customAgentWizard.review.voiceSummaryLabel')}</span>
            <span class="summary-value">${voiceSummary}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">${t('customAgentWizard.review.memoriesSummaryLabel')}</span>
            <span class="summary-value">${t('customAgentWizard.review.addedCount', { count: memories.length })}</span>
          </div>
        </div>
      </div>
    </div>
  `;
}
