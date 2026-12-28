/**
 * Custom Agent Wizard Steps 1-3 Renderers (Type, Basic Info, Voice Setup)
 *
 * @module custom-agent-wizard/steps-basic
 */

import { t } from '../../i18n/index.js';
import { getAgentTypes, getVoiceLibrary } from '../../services/custom-agent.service.js';
import {
  effectiveVoiceOption,
  renderCloneVoiceOption,
  visibleAgentTypes,
  voiceCopyKey,
} from '../voice-clone-entry.js';
import { renderVoiceLibrary } from '../voice-library-picker.js';
import { AGENT_ICON_OPTIONS, getTypeIconSvg } from './icons.js';
import { wizardState } from './state.js';

/** Renders Step 1: Choose Agent Type */
export function renderTypeStep(): string {
  const types = visibleAgentTypes(getAgentTypes());
  const selectedType = wizardState.draft.type;

  return `
    <div class="wizard-step wizard-step--type">
      <div class="step-header">
        <h2 class="step-title" id="wizard-title">${t('customAgentWizard.typeStep.title')}</h2>
        <p class="step-subtitle">${t('customAgentWizard.typeStep.subtitle')}</p>
      </div>
      
      <div class="type-grid">
        ${types
          .map(
            (type) => `
          <button aria-label="${t(type.nameKey)}"
            class="type-card ${selectedType === type.id ? 'type-card--selected' : ''}" 
            data-type="${type.id}"
            aria-pressed="${selectedType === type.id}"
          >
            <div class="type-icon">${getTypeIconSvg(type.icon)}</div>
            <h3 class="type-name">${t(type.nameKey)}</h3>
            <p class="type-description">${t(type.descriptionKey)}</p>
            <ul class="type-features">
              ${type.featureKeys.slice(0, 2).map((key) => `<li>${t(key)}</li>`).join('')}
            </ul>
            <div class="type-selected-indicator">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </div>
          </button>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

/** Renders Step 2: Basic Info */
export function renderInfoStep(): string {
  const { draft } = wizardState;
  const typeInfo = getAgentTypes().find((item) => item.id === draft.type);
  const typeLabel = t(typeInfo?.nameKey ?? 'marketplace.creations.custom');

  return `
    <div class="wizard-step wizard-step--info">
      <div class="step-header">
        <h2 class="step-title" id="wizard-title">${t('customAgentWizard.infoStep.title')}</h2>
        <p class="step-subtitle">${t('customAgentWizard.infoStep.creatingType', { type: typeLabel })}</p>
      </div>
      
      <form class="info-form" id="info-form">
        <div class="form-group">
          <label for="agent-name" class="form-label">${t('customAgentWizard.infoStep.nameLabel')}</label>
          <input
            type="text"
            id="agent-name"
            class="form-input"
            placeholder="${t('agentWizard.namePlaceholder')}"
            value="${draft.name || ''}"
            maxlength="50"
            required
          />
          <span class="form-hint">${t('customAgentWizard.infoStep.nameHint')}</span>
        </div>

        <div class="form-group">
          <label for="agent-display-name" class="form-label">${t('customAgentWizard.infoStep.displayNameLabel')}</label>
          <input
            type="text"
            id="agent-display-name"
            class="form-input"
            placeholder="${t('agentWizard.displayNamePlaceholder')}"
            value="${draft.displayName || ''}"
            maxlength="100"
          />
          <span class="form-hint">${t('customAgentWizard.infoStep.displayNameHint')}</span>
        </div>

        <div class="form-group">
          <label for="agent-description" class="form-label">${t('customAgentWizard.infoStep.descriptionLabel')}</label>
          <textarea
            id="agent-description"
            class="form-input form-textarea"
            placeholder="${t('agentWizard.descriptionPlaceholder')}"
            maxlength="500"
            rows="4"
            required
          >${draft.description || ''}</textarea>
          <span class="form-hint">${t('customAgentWizard.infoStep.descriptionHint')}</span>
        </div>

        <div class="form-group">
          <label class="form-label">${t('customAgentWizard.infoStep.iconLabel')}</label>
          <div class="icon-picker" id="icon-picker">
            ${AGENT_ICON_OPTIONS.map(
              (icon) => `
              <button 
                type="button" 
                class="icon-option ${draft.icon === icon.id ? 'icon-option--selected' : ''}" 
                data-icon="${icon.id}"
                aria-label="${icon.id}"
              >${icon.svg}</button>
            `
            ).join('')}
          </div>
        </div>
      </form>
    </div>
  `;
}

/** Renders voice cloning UI */
export function renderVoiceCloneUI(): string {
  const { isRecording, recordedAudioBlob } = wizardState;
  return `
    <div class="voice-clone-section">
      <div class="recording-area" id="recording-area">
        <div class="recording-visualizer">
          <div class="recording-circle ${isRecording ? 'recording' : ''}">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
              <line x1="12" y1="19" x2="12" y2="23"></line>
              <line x1="8" y1="23" x2="16" y2="23"></line>
            </svg>
          </div>
        </div>
        
        <div class="recording-controls">
          <button class="recording-btn ${isRecording ? 'recording-btn--stop' : ''}" id="record-btn">
            ${isRecording ? t('ui.customagentwizard.stopRecording') : t('customAgentWizard.voiceClone.startRecording')}
          </button>
          <p class="recording-hint">${t('customAgentWizard.voiceClone.recordingHint')}</p>
        </div>

        ${
          recordedAudioBlob
            ? `
          <div class="recorded-preview">
            <audio id="recorded-audio" controls src="${URL.createObjectURL(recordedAudioBlob)}"></audio>
            <button class="preview-action" id="clear-recording">${t('customAgentWizard.voiceClone.clearAndRerecord')}</button>
          </div>
        `
            : ''
        }
      </div>

      <div class="upload-alternative">
        <span class="divider-text">${t('customAgentWizard.voiceClone.or')}</span>
        <label for="audio-upload" class="upload-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="17 8 12 3 7 8"></polyline>
            <line x1="12" y1="3" x2="12" y2="15"></line>
          </svg>
          ${t('accessibility.upload')}
        </label>
        <input type="file" id="audio-upload" accept="audio/*" hidden />
      </div>
    </div>
  `;
}

/** Renders voice library UI */
export function renderVoiceLibraryUI(voices: ReturnType<typeof getVoiceLibrary>): string {
  return renderVoiceLibrary(voices, wizardState.draft.selectedVoiceId);
}

/** Renders Step 3: Voice Setup */
export function renderVoiceStep(): string {
  const voiceOption = effectiveVoiceOption(wizardState.draft.voiceOption);
  const voices = getVoiceLibrary();

  return `
    <div class="wizard-step wizard-step--voice">
      <div class="step-header">
        <h2 class="step-title" id="wizard-title">${t('customAgentWizard.voiceStep.title')}</h2>
        <p class="step-subtitle">${t(voiceCopyKey('customAgentWizard.voiceStep.subtitle'))}</p>
      </div>
      
      <div class="voice-options">${renderCloneVoiceOption(voiceOption === 'clone')}

        <button
          class="voice-option ${voiceOption === 'library' ? 'voice-option--selected' : ''}"
          data-voice-option="library"
        >
          <div class="voice-option-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 18V5l12-2v13"></path>
              <circle cx="6" cy="18" r="3"></circle>
              <circle cx="18" cy="16" r="3"></circle>
            </svg>
          </div>
          <div class="voice-option-content">
            <h3>${t('customAgentWizard.voiceOption.libraryTitle')}</h3>
            <p>${t('customAgentWizard.voiceOption.libraryDescription')}</p>
          </div>
        </button>

        <button
          class="voice-option ${voiceOption === 'later' ? 'voice-option--selected' : ''}"
          data-voice-option="later"
        >
          <div class="voice-option-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
          </div>
          <div class="voice-option-content">
            <h3>${t('customAgentWizard.voiceOption.laterTitle')}</h3>
            <p>${t('customAgentWizard.voiceOption.laterDescription')}</p>
          </div>
        </button>
      </div>

      <div class="voice-content" id="voice-content">
        ${voiceOption === 'clone' ? renderVoiceCloneUI() : ''}
        ${voiceOption === 'library' ? renderVoiceLibraryUI(voices) : ''}
        ${voiceOption === 'later' ? `<p class="voice-skip-message">${t('customAgentWizard.voiceOption.laterMessage')}</p>` : ''}
      </div>
    </div>
  `;
}
