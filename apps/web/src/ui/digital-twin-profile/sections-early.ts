/**
 * Digital Twin Profile Sections 1-3 (Intro, Background, Mannerisms)
 *
 * @module digital-twin-profile/sections-early
 */

import { t } from '../../i18n/index.js';
import { contentIcon } from '../icons/content-icons.js';
import { profileState } from './types.js';

export function renderIntroSection(): string {
  return `
    <div class="section section--intro">
      <div class="intro-hero">
        <div class="intro-icon">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="8" r="5"/>
            <path d="M20 21a8 8 0 0 0-16 0"/>
          </svg>
        </div>
        <h3 class="intro-title">${t('digitalTwinProfile.intro.title')}</h3>
        <p class="intro-description">
          ${t('digitalTwinProfile.intro.description')}
        </p>
      </div>

      <div class="intro-features">
        <div class="feature">
          <span class="feature-icon" aria-hidden="true">${contentIcon('bookOpen', 20)}</span>
          <span class="feature-text">${t('digitalTwinProfile.intro.features.story')}</span>
        </div>
        <div class="feature">
          <span class="feature-icon" aria-hidden="true">${contentIcon('message', 20)}</span>
          <span class="feature-text">${t('digitalTwinProfile.intro.features.expression')}</span>
        </div>
        <div class="feature">
          <span class="feature-icon" aria-hidden="true">${contentIcon('heart', 20)}</span>
          <span class="feature-text">${t('digitalTwinProfile.intro.features.values')}</span>
        </div>
        <div class="feature">
          <span class="feature-icon" aria-hidden="true">${contentIcon('sparkles', 20)}</span>
          <span class="feature-text">${t('digitalTwinProfile.intro.features.mannerisms')}</span>
        </div>
      </div>

      <p class="intro-note">
        ${t('digitalTwinProfile.intro.note')}
      </p>
    </div>
  `;
}

export function renderBackgroundSection(): string {
  const { profile } = profileState;
  return `
    <div class="section section--background">
      <h3 class="section-title">${t('digitalTwinProfile.background.title')}</h3>
      <p class="section-description">
        ${t('digitalTwinProfile.background.description')}
      </p>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.background.lifeChapters')}</label>
        <p class="form-hint">${t('digitalTwinProfile.background.lifeChaptersHint')}</p>
        
        <div class="chapters-list" id="chapters-list">
          ${profile.lifeChapters
            .map(
              (chapter, i) => `
            <div class="chapter-card" data-index="${i}">
              <input type="text" class="chapter-title" placeholder="${t('digitalTwinProfile.background.chapterTitlePlaceholder')}"
                     value="${chapter.title}" data-field="title">
              <input type="text" class="chapter-years" placeholder="${t('digitalTwinProfile.background.chapterYearsPlaceholder')}"
                     value="${chapter.years}" data-field="years">
              <textarea class="chapter-desc" placeholder="${t('digitalTwinProfile.background.chapterDescPlaceholder')}"
                        data-field="description">${chapter.description}</textarea>
              <button class="chapter-remove" data-action="remove-chapter" data-index="${i}">${t('digitalTwinProfile.background.remove')}</button>
            </div>
          `
            )
            .join('')}
        </div>
        <button class="add-btn" data-action="add-chapter">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          ${t('digitalTwinProfile.background.addChapter')}
        </button>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.background.keyRelationships')}</label>
        <p class="form-hint">${t('digitalTwinProfile.background.keyRelationshipsHint')}</p>

        <div class="relationships-list" id="relationships-list">
          ${profile.keyRelationships
            .map(
              (rel, i) => `
            <div class="relationship-row" data-index="${i}">
              <input type="text" placeholder="${t('digitalTwinProfile.background.namePlaceholder')}" value="${rel.name}" data-field="name">
              <input type="text" placeholder="${t('digitalTwinProfile.background.relationshipPlaceholder')}" value="${rel.relationship}" data-field="relationship">
              <button aria-label="${t('accessibility.close')}" class="remove-btn" data-action="remove-relationship" data-index="${i}">×</button>
            </div>
          `
            )
            .join('')}
        </div>
        <button class="add-btn" data-action="add-relationship">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          ${t('digitalTwinProfile.background.addRelationship')}
        </button>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.background.formativeExperiences')}</label>
        <p class="form-hint">${t('digitalTwinProfile.background.formativeExperiencesHint')}</p>
        <textarea class="form-textarea" id="formative-experiences"
                  placeholder="${t('digitalTwinProfile.background.formativeExperiencesPlaceholder')}"
        >${profile.formativeExperiences.join('\n')}</textarea>
        <span class="form-hint">${t('digitalTwinProfile.background.formativeExperiencesHelper')}</span>
      </div>
    </div>
  `;
}

export function renderMannerismsSection(): string {
  const { profile } = profileState;
  return `
    <div class="section section--mannerisms">
      <h3 class="section-title">${t('digitalTwinProfile.mannerisms.title')}</h3>
      <p class="section-description">
        ${t('digitalTwinProfile.mannerisms.description')}
      </p>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.mannerisms.signaturePhrases')}</label>
        <p class="form-hint">${t('digitalTwinProfile.mannerisms.signaturePhrasesHint')}</p>
        
        <div class="phrases-list" id="phrases-list">
          ${profile.signaturePhrases
            .map(
              (phrase, i) => `
            <div class="phrase-row" data-index="${i}">
              <input type="text" class="phrase-text" placeholder="${t('digitalTwinProfile.mannerisms.phrasePlaceholder')}"
                     value="${phrase.phrase}" data-field="phrase">
              <input type="text" class="phrase-context" placeholder="${t('digitalTwinProfile.mannerisms.phraseContextPlaceholder')}"
                     value="${phrase.context}" data-field="context">
              <button aria-label="${t('accessibility.close')}" class="remove-btn" data-action="remove-phrase" data-index="${i}">×</button>
            </div>
          `
            )
            .join('')}
        </div>
        <button class="add-btn" data-action="add-phrase">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          ${t('digitalTwinProfile.mannerisms.addPhrase')}
        </button>
      </div>

      <div class="form-row">
        <div class="form-group form-group--half">
          <label class="form-label">${t('digitalTwinProfile.mannerisms.greeting')}</label>
          <input type="text" class="form-input" id="greeting-style"
                 placeholder="${t('digitalTwinProfile.mannerisms.greetingPlaceholder')}"
                 value="${profile.greetingStyle}">
        </div>
        <div class="form-group form-group--half">
          <label class="form-label">${t('digitalTwinProfile.mannerisms.goodbye')}</label>
          <input type="text" class="form-input" id="farewell-style"
                 placeholder="${t('digitalTwinProfile.mannerisms.farewellPlaceholder')}"
                 value="${profile.farewellStyle}">
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">${t('digitalTwinProfile.mannerisms.emotions')}</label>
        <div class="emotion-grid">
          <div class="emotion-input">
            <span class="emotion-label">${contentIcon('smile', 14)} When happy:</span>
            <input type="text" id="expr-happy" placeholder="${t('digitalTwinProfile.mannerisms.exprHappyPlaceholder')}"
                   value="${profile.expressionsWhenHappy.join(', ')}">
          </div>
          <div class="emotion-input">
            <span class="emotion-label">${contentIcon('frown', 14)} When sad:</span>
            <input type="text" id="expr-sad" placeholder="${t('digitalTwinProfile.mannerisms.exprSadPlaceholder')}"
                   value="${profile.expressionsWhenSad.join(', ')}">
          </div>
          <div class="emotion-input">
            <span class="emotion-label">${contentIcon('party', 14)} When excited:</span>
            <input type="text" id="expr-excited" placeholder="${t('digitalTwinProfile.mannerisms.exprExcitedPlaceholder')}"
                   value="${profile.expressionsWhenExcited.join(', ')}">
          </div>
          <div class="emotion-input">
            <span class="emotion-label">${contentIcon('angry', 14)} When frustrated:</span>
            <input type="text" id="expr-frustrated" placeholder="${t('digitalTwinProfile.mannerisms.exprFrustratedPlaceholder')}"
                   value="${profile.expressionsWhenFrustrated.join(', ')}">
          </div>
        </div>
      </div>
    </div>
  `;
}
