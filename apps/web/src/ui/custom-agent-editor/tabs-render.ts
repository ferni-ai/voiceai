/**
 * Custom Agent Editor Info & Personality Tab Renderers
 *
 * Pure HTML builders for the Info tab, Personality tab, and shared range
 * slider controls.
 *
 * @module custom-agent-editor/tabs-render
 */

import { t } from '../../i18n/index.js';
import type { CustomAgent } from '../../services/custom-agent.service.js';

export function renderSlider(
  id: string,
  label: string,
  value: number,
  minLabel: string,
  maxLabel: string
): string {
  const percent = Math.round(value * 100);
  return `
    <div class="editor-slider-group">
      <label class="editor-slider-label">
        <span>${label}</span>
        <span class="editor-slider-value">${percent}%</span>
      </label>
      <input 
        type="range" 
        class="editor-slider" 
        data-personality="${id}"
        min="0" max="100" 
        value="${percent}"
      />
      <div class="editor-slider-labels">
        <span>${minLabel}</span>
        <span>${maxLabel}</span>
      </div>
    </div>
  `;
}

export function renderInfoTab(agent: CustomAgent): string {
  return `
    <div class="editor-tab-content">
      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.basicInformation')}</h3>

        <div class="editor-field">
          <label class="editor-field-label" for="agent-name">${t('customAgentEditor.fieldName')}</label>
          <input
            type="text"
            class="editor-field-input"
            id="agent-name"
            value="${agent.name}"
            placeholder="${t('customAgentEditor.fieldNamePlaceholder')}"
          />
        </div>

        <div class="editor-field">
          <label class="editor-field-label" for="agent-display-name">${t('customAgentEditor.fieldDisplayName')}</label>
          <input
            type="text"
            class="editor-field-input"
            id="agent-display-name"
            value="${agent.displayName || ''}"
            placeholder="${t('customAgentEditor.fieldDisplayNamePlaceholder')}"
          />
        </div>

        <div class="editor-field">
          <label class="editor-field-label" for="agent-description">${t('customAgentEditor.fieldDescription')}</label>
          <textarea
            class="editor-field-textarea"
            id="agent-description"
            placeholder="${t('customAgentEditor.fieldDescriptionPlaceholder')}"
            rows="4"
          >${agent.description}</textarea>
        </div>
      </div>

      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.fieldStatus')}</h3>
        <div class="editor-status-toggle">
          <button
            class="status-option ${agent.status === 'draft' ? 'status-option--active' : ''}"
            data-status="draft"
          >
            <span class="status-dot status-dot--draft"></span>
            ${t('customAgentEditor.statusDraft')}
          </button>
          <button
            class="status-option ${agent.status === 'active' ? 'status-option--active' : ''}"
            data-status="active"
          >
            <span class="status-dot status-dot--active"></span>
            ${t('customAgentEditor.statusActive')}
          </button>
          <button
            class="status-option ${agent.status === 'paused' ? 'status-option--active' : ''}"
            data-status="paused"
          >
            <span class="status-dot status-dot--paused"></span>
            ${t('customAgentEditor.statusPaused')}
          </button>
        </div>
        <p class="editor-hint">${t('customAgentEditor.statusHint')}</p>
      </div>
    </div>
  `;
}

export function renderPersonalityTab(agent: CustomAgent): string {
  const personality = agent.personality;
  const traits = [
    'empathetic',
    'analytical',
    'nurturing',
    'challenging',
    'wise',
    'playful',
    'patient',
    'inspiring',
    'grounded',
    'curious',
  ];

  return `
    <div class="editor-tab-content">
      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.communicationStyle')}</h3>
        
        ${renderSlider('warmth', 'Warmth', personality.warmth, 'Professional', 'Warm & Friendly')}
        ${renderSlider('humorLevel', 'Humor', personality.humorLevel, 'Serious', 'Playful')}
        ${renderSlider('directness', 'Directness', personality.directness, 'Gentle', 'Direct')}
        ${renderSlider('energy', 'Energy', personality.energy, 'Calm', 'Energetic')}
        ${renderSlider('formality', 'Formality', personality.formality, 'Casual', 'Formal')}
      </div>

      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.personalityTraits')}</h3>
        <div class="editor-traits">
          ${traits
            .map(
              (trait) => `
            <button aria-label="${t('accessibility.edit')}" 
              type="button"
              class="editor-trait ${personality.traits.includes(trait) ? 'editor-trait--selected' : ''}"
              data-trait="${trait}"
            >${trait}</button>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.cognitiveStyle')}</h3>
        <div class="editor-profiles">
          <button
            class="editor-profile ${personality.cognitiveProfile === 'empathetic' ? 'editor-profile--selected' : ''}"
            data-profile="empathetic"
          >
            <span class="profile-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
              </svg>
            </span>
            <span class="profile-name">${t('customAgentEditor.empathetic')}</span>
          </button>
          <button
            class="editor-profile ${personality.cognitiveProfile === 'analytical' ? 'editor-profile--selected' : ''}"
            data-profile="analytical"
          >
            <span class="profile-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
                <line x1="12" y1="17" x2="12.01" y2="17"/>
              </svg>
            </span>
            <span class="profile-name">${t('customAgentEditor.analytical')}</span>
          </button>
          <button
            class="editor-profile ${personality.cognitiveProfile === 'balanced' ? 'editor-profile--selected' : ''}"
            data-profile="balanced"
          >
            <span class="profile-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/>
                <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/>
                <path d="M7 21h10"/>
                <path d="M12 3v18"/>
              </svg>
            </span>
            <span class="profile-name">${t('customAgentEditor.balanced')}</span>
          </button>
        </div>
      </div>
    </div>
  `;
}
