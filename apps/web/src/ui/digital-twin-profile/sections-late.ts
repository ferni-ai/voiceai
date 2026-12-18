/**
 * Digital Twin Profile Sections 4-7 (Communication, Values, Interests, Review)
 *
 * @module digital-twin-profile/sections-late
 */

import { t } from '../../i18n/index.js';
import { contentIcon } from '../icons/content-icons.js';
import { COMMON_CORE_VALUES, profileState } from './types.js';

export function renderCommunicationSection(): string {
  const style = profileState.profile.communicationStyle;
  const formalityVal =
    style.formality === 'very_casual'
      ? 1
      : style.formality === 'casual'
        ? 2
        : style.formality === 'balanced'
          ? 3
          : style.formality === 'formal'
            ? 4
            : 5;
  const paceVal =
    style.pace === 'very_slow'
      ? 1
      : style.pace === 'slow'
        ? 2
        : style.pace === 'moderate'
          ? 3
          : style.pace === 'fast'
            ? 4
            : 5;
  const verbosityVal =
    style.verbosity === 'concise'
      ? 1
      : style.verbosity === 'moderate'
        ? 2
        : style.verbosity === 'detailed'
          ? 3
          : 4;

  return `
    <div class="section section--communication">
      <h3 class="section-title">${t('digitalTwinProfile.communication.title')}</h3>
      <p class="section-description">
        ${t('digitalTwinProfile.communication.description')}
      </p>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.communication.formality')}</label>
        <p class="form-hint">${t('digitalTwinProfile.communication.formalityHint')}</p>
        <div class="slider-container">
          <span class="slider-label">${t('digitalTwinProfile.communication.formalityVeryCasual')}</span>
          <input type="range" min="1" max="5" value="${formalityVal}" class="form-slider" id="formality-slider">
          <span class="slider-label">${t('digitalTwinProfile.communication.formalityVeryFormal')}</span>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.communication.pace')}</label>
        <p class="form-hint">${t('digitalTwinProfile.communication.paceHint')}</p>
        <div class="slider-container">
          <span class="slider-label">${t('digitalTwinProfile.communication.paceVerySlow')}</span>
          <input type="range" min="1" max="5" value="${paceVal}" class="form-slider" id="pace-slider">
          <span class="slider-label">${t('digitalTwinProfile.communication.paceVeryFast')}</span>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.communication.verbosity')}</label>
        <p class="form-hint">${t('digitalTwinProfile.communication.verbosityHint')}</p>
        <div class="slider-container">
          <span class="slider-label">${t('digitalTwinProfile.communication.verbosityConcise')}</span>
          <input type="range" min="1" max="4" value="${verbosityVal}" class="form-slider" id="verbosity-slider">
          <span class="slider-label">${t('digitalTwinProfile.communication.verbosityVerbose')}</span>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.communication.tendencies')}</label>
        <div class="toggle-grid" role="button" tabindex="0">
          <label class="toggle-option">
            <input type="checkbox" id="toggle-storytelling" ${style.storytelling ? 'checked' : ''}>
            <span class="toggle-text" role="button" tabindex="0">${t('digitalTwinProfile.communication.storytelling')}</span>
          </label>
          <label class="toggle-option">
            <input type="checkbox" id="toggle-metaphors" ${style.usesMetaphors ? 'checked' : ''}>
            <span class="toggle-text" role="button" tabindex="0">${t('digitalTwinProfile.communication.metaphors')}</span>
          </label>
          <label class="toggle-option">
            <input type="checkbox" id="toggle-questions" ${style.askingQuestions ? 'checked' : ''}>
            <span class="toggle-text" role="button" tabindex="0">${t('digitalTwinProfile.communication.questions')}</span>
          </label>
          <label class="toggle-option">
            <input type="checkbox" id="toggle-advice" ${style.givingAdvice ? 'checked' : ''}>
            <span class="toggle-text" role="button" tabindex="0">${t('digitalTwinProfile.communication.advice')}</span>
          </label>
        </div>
      </div>
    </div>
  `;
}

function renderValueChips(): string {
  const { coreValues } = profileState.profile;
  return COMMON_CORE_VALUES.map(
    (value) => `
    <button class="value-chip ${coreValues.includes(value) ? 'value-chip--selected' : ''}" 
            data-value="${value}">
      ${value}
    </button>
  `
  ).join('');
}

export function renderValuesSection(): string {
  const { profile } = profileState;
  return `
    <div class="section section--values">
      <h3 class="section-title">${t('digitalTwinProfile.values.title')}</h3>
      <p class="section-description">
        ${t('digitalTwinProfile.values.description')}
      </p>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.values.core')}</label>
        <p class="form-hint">${t('digitalTwinProfile.values.coreHint')}</p>
        <div class="values-chips" id="values-chips">
          ${renderValueChips()}
        </div>
        <div class="custom-value-input">
          <input type="text" id="custom-value" placeholder="${t('digitalTwinProfile.values.customValuePlaceholder')}">
          <button class="add-btn add-btn--small" data-action="add-custom-value">${t('digitalTwinProfile.values.add')}</button>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.values.philosophy')}</label>
        <p class="form-hint">${t('digitalTwinProfile.values.philosophyHint')}</p>
        <textarea class="form-textarea" id="life-philosophy"
                  placeholder="${t('digitalTwinProfile.values.lifePhilosophyPlaceholder')}"
        >${profile.lifePhilosophy}</textarea>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.values.matters')}</label>
        <p class="form-hint">${t('digitalTwinProfile.values.mattersHint')}</p>
        <textarea class="form-textarea" id="what-matters"
                  placeholder="${t('digitalTwinProfile.values.whatMattersPlaceholder')}"
        >${profile.whatMatters.join('\n')}</textarea>
        <span class="form-hint">${t('digitalTwinProfile.values.mattersHelper')}</span>
      </div>
    </div>
  `;
}

export function renderInterestsSection(): string {
  const { profile } = profileState;
  return `
    <div class="section section--interests">
      <h3 class="section-title">${t('digitalTwinProfile.interests.title')}</h3>
      <p class="section-description">
        ${t('digitalTwinProfile.interests.description')}
      </p>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.interests.passions')}</label>
        <p class="form-hint">${t('digitalTwinProfile.interests.passionsHint')}</p>
        <textarea class="form-textarea" id="passions"
                  placeholder="${t('digitalTwinProfile.interests.passionsPlaceholder')}"
        >${profile.passions.join('\n')}</textarea>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.interests.hobbies')}</label>
        <p class="form-hint">${t('digitalTwinProfile.interests.hobbiesHint')}</p>
        <textarea class="form-textarea" id="hobbies"
                  placeholder="${t('digitalTwinProfile.interests.hobbiesPlaceholder')}"
        >${profile.hobbies.join('\n')}</textarea>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.interests.favoriteTopics')}</label>
        <p class="form-hint">${t('digitalTwinProfile.interests.favoriteTopicsHint')}</p>
        <textarea class="form-textarea" id="favorite-topics"
                  placeholder="${t('digitalTwinProfile.interests.favoriteTopicsPlaceholder')}"
        >${profile.favoriteTopics.join('\n')}</textarea>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.interests.avoid')}</label>
        <p class="form-hint">${t('digitalTwinProfile.interests.avoidHint')}</p>
        <textarea class="form-textarea" id="avoid-topics"
                  placeholder="${t('digitalTwinProfile.interests.avoidTopicsPlaceholder')}"
        >${profile.thingsToAvoid.join('\n')}</textarea>
      </div>
    </div>
  `;
}

export function renderReviewSection(): string {
  const { profile } = profileState;
  const phraseCount = profile.signaturePhrases.length;
  const chapterCount = profile.lifeChapters.length;
  const valueCount = profile.coreValues.length;
  const interestCount = profile.passions.length + profile.hobbies.length;

  return `
    <div class="section section--review">
      <h3 class="section-title">${t('digitalTwinProfile.review.title')}</h3>
      <p class="section-description">
        ${t('digitalTwinProfile.review.description')}
      </p>

      <div class="review-grid">
        <div class="review-card">
          <span class="review-icon" aria-hidden="true">${contentIcon('bookOpen', 24)}</span>
          <span class="review-stat">${chapterCount}</span>
          <span class="review-label">${t('digitalTwinProfile.review.lifeChapters')}</span>
        </div>
        <div class="review-card">
          <span class="review-icon" aria-hidden="true">${contentIcon('message', 24)}</span>
          <span class="review-stat">${phraseCount}</span>
          <span class="review-label">${t('digitalTwinProfile.review.signaturePhrases')}</span>
        </div>
        <div class="review-card">
          <span class="review-icon" aria-hidden="true">${contentIcon('heart', 24)}</span>
          <span class="review-stat">${valueCount}</span>
          <span class="review-label">${t('digitalTwinProfile.review.coreValues')}</span>
        </div>
        <div class="review-card">
          <span class="review-icon" aria-hidden="true">${contentIcon('sparkles', 24)}</span>
          <span class="review-stat">${interestCount}</span>
          <span class="review-label">${t('digitalTwinProfile.review.interests')}</span>
        </div>
      </div>

      ${
        profile.lifePhilosophy
          ? `
        <div class="review-philosophy">
          <h4>${t('digitalTwinProfile.review.philosophy')}</h4>
          <p>"${profile.lifePhilosophy}"</p>
        </div>
      `
          : ''
      }

      ${
        profile.signaturePhrases.length > 0
          ? `
        <div class="review-phrases">
          <h4>${t('digitalTwinProfile.review.things')}</h4>
          <div class="phrase-tags">
            ${profile.signaturePhrases.map((p) => `<span class="phrase-tag">"${p.phrase}"</span>`).join('')}
          </div>
        </div>
      `
          : ''
      }

      <div class="review-note">
        <p>${t('digitalTwinProfile.review.note')}</p>
      </div>
    </div>
  `;
}
