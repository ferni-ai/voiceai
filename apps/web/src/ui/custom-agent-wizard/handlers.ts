/**
 * Custom Agent Wizard Step Event Handlers
 *
 * @module custom-agent-wizard/handlers
 */

import { t } from '../../i18n/index.js';
import {
  type AddMemoryRequest,
  type CustomAgentPersonality,
  type CustomAgentType,
  type MemoryType,
  getVoiceLibrary,
} from '../../services/custom-agent.service.js';
import { openMemoryInput, toAddMemoryRequest } from '../memory-input-modal.ui.js';
import { soundUI } from '../sound.ui.js';
import { effectiveVoiceOption } from '../voice-clone-entry.js';
import { bindVoiceCards, ensureVoiceLibrary, stopVoicePreview } from '../voice-library-picker.js';
import { clearRecording, handleAudioUpload, toggleRecording } from './recording.js';
import { WIZARD_STEPS, wizardState } from './state.js';
import { renderVoiceCloneUI, renderVoiceLibraryUI } from './steps-basic.js';

function handleVoiceSelect(voiceId: string): void {
  wizardState.draft.selectedVoiceId = voiceId;
  soundUI.play('click');
}

function bindVoiceLibrary(root: ParentNode): void {
  bindVoiceCards(root, handleVoiceSelect);
  ensureVoiceLibrary(() => {
    const content = wizardState.wizardModal?.querySelector('#voice-content');
    if (!content || effectiveVoiceOption(wizardState.draft.voiceOption) !== 'library') return;
    content.innerHTML = renderVoiceLibraryUI(getVoiceLibrary());
    bindVoiceCards(content, handleVoiceSelect);
  });
}

function handleTypeSelect(e: Event): void {
  const card = e.currentTarget as HTMLElement;
  wizardState.draft.type = card.dataset.type as CustomAgentType;

  wizardState.wizardModal?.querySelectorAll('.type-card').forEach((c) => {
    c.classList.remove('type-card--selected');
    c.setAttribute('aria-pressed', 'false');
  });
  card.classList.add('type-card--selected');
  card.setAttribute('aria-pressed', 'true');
  soundUI.play('click');
}

function handleIconSelect(e: Event): void {
  const btn = e.currentTarget as HTMLElement;
  wizardState.draft.icon = btn.dataset.icon;

  wizardState.wizardModal?.querySelectorAll('.icon-option').forEach((o) => {
    o.classList.remove('icon-option--selected');
  });
  btn.classList.add('icon-option--selected');
  soundUI.play('click');
}

function handleVoiceOptionSelect(e: Event, onRenderStep: () => void): void {
  const btn = e.currentTarget as HTMLElement;
  const option = btn.dataset.voiceOption as 'clone' | 'library' | 'later';
  wizardState.draft.voiceOption = option;

  wizardState.wizardModal?.querySelectorAll('.voice-option').forEach((o) => {
    o.classList.remove('voice-option--selected');
  });
  btn.classList.add('voice-option--selected');

  stopVoicePreview();
  const voiceContent = wizardState.wizardModal?.querySelector('#voice-content');
  if (voiceContent) {
    const voices = getVoiceLibrary();
    if (option === 'clone') {
      voiceContent.innerHTML = renderVoiceCloneUI();
      voiceContent.querySelector('#record-btn')?.addEventListener('click', () => {
        void toggleRecording(onRenderStep);
      });
      voiceContent
        .querySelector('#audio-upload')
        ?.addEventListener('change', (ev) => handleAudioUpload(ev, onRenderStep));
    } else if (option === 'library') {
      voiceContent.innerHTML = renderVoiceLibraryUI(voices);
      bindVoiceLibrary(voiceContent);
    } else {
      voiceContent.innerHTML = `<p class="voice-skip-message">${t('customAgentWizard.voiceOption.laterMessage')}</p>`;
    }
  }
  soundUI.play('click');
}

function handleSliderChange(e: Event): void {
  const slider = e.target as HTMLInputElement;
  const trait = slider.dataset.trait as keyof CustomAgentPersonality;
  const value = parseInt(slider.value, 10) / 100;

  if (!wizardState.draft.personality) wizardState.draft.personality = {};
  (wizardState.draft.personality as Record<string, unknown>)[trait] = value;

  const label = slider.closest('.slider-group')?.querySelector('.slider-value');
  if (label) label.textContent = `${Math.round(value * 100)}%`;
}

function handleTraitToggle(e: Event): void {
  const chip = e.currentTarget as HTMLElement;
  const trait = chip.dataset.traitChip;
  if (!trait) return;

  if (!wizardState.draft.personality) wizardState.draft.personality = { traits: [] };
  if (!wizardState.draft.personality.traits) wizardState.draft.personality.traits = [];

  const index = wizardState.draft.personality.traits.indexOf(trait);
  if (index >= 0) {
    wizardState.draft.personality.traits.splice(index, 1);
    chip.classList.remove('trait-chip--selected');
  } else {
    wizardState.draft.personality.traits.push(trait);
    chip.classList.add('trait-chip--selected');
  }
  soundUI.play('click');
}

function handleProfileSelect(e: Event): void {
  const opt = e.currentTarget as HTMLElement;
  const profile = opt.dataset.profile as 'empathetic' | 'analytical' | 'balanced';

  if (!wizardState.draft.personality) wizardState.draft.personality = {};
  wizardState.draft.personality.cognitiveProfile = profile;

  wizardState.wizardModal?.querySelectorAll('.profile-option').forEach((o) => {
    o.classList.remove('profile-option--selected');
  });
  opt.classList.add('profile-option--selected');
  soundUI.play('click');
}

async function handleAddMemory(e: Event, onRenderStep: () => void): Promise<void> {
  const btn = e.currentTarget as HTMLElement;
  const type = btn.dataset.memoryType as MemoryType;
  const result = await openMemoryInput(type);

  if (result) {
    const memory: AddMemoryRequest = toAddMemoryRequest(result);
    if (!wizardState.draft.memories) wizardState.draft.memories = [];
    wizardState.draft.memories.push(memory);
    onRenderStep();
  }
}

function handleRemoveMemory(e: Event, onRenderStep: () => void): void {
  const btn = e.currentTarget as HTMLElement;
  const index = parseInt(btn.dataset.removeMemory || '0', 10);

  if (wizardState.draft.memories) {
    wizardState.draft.memories.splice(index, 1);
    onRenderStep();
    soundUI.play('click');
  }
}

/** Attaches step-specific event listeners for the currently rendered step. */
export function attachStepListeners(onRenderStep: () => void): void {
  const content = wizardState.wizardModal?.querySelector('#wizard-content');
  if (!content) return;

  const currentWizardStep = WIZARD_STEPS[wizardState.currentStep];
  if (!currentWizardStep) return;

  switch (currentWizardStep.id) {
    case 'type':
      content.querySelectorAll('.type-card').forEach((card) => {
        card.addEventListener('click', handleTypeSelect);
      });
      break;

    case 'info': {
      const nameInput = content.querySelector<HTMLInputElement>('#agent-name');
      const displayNameInput = content.querySelector<HTMLInputElement>('#agent-display-name');
      const descInput = content.querySelector<HTMLTextAreaElement>('#agent-description');
      nameInput?.addEventListener('input', () => {
        wizardState.draft.name = nameInput.value;
      });
      displayNameInput?.addEventListener('input', () => {
        wizardState.draft.displayName = displayNameInput.value;
      });
      descInput?.addEventListener('input', () => {
        wizardState.draft.description = descInput.value;
      });
      content.querySelectorAll('.icon-option').forEach((btn) => {
        btn.addEventListener('click', handleIconSelect);
      });
      break;
    }

    case 'voice':
      content.querySelectorAll('.voice-option').forEach((btn) => {
        btn.addEventListener('click', (ev) => handleVoiceOptionSelect(ev, onRenderStep));
      });
      bindVoiceLibrary(content);
      content.querySelector('#record-btn')?.addEventListener('click', () => {
        void toggleRecording(onRenderStep);
      });
      content.querySelector('#clear-recording')?.addEventListener('click', () => {
        clearRecording(onRenderStep);
      });
      content.querySelector('#audio-upload')?.addEventListener('change', (ev) => {
        handleAudioUpload(ev, onRenderStep);
      });
      break;

    case 'personality':
      content.querySelectorAll('.personality-slider').forEach((slider) => {
        slider.addEventListener('input', handleSliderChange);
      });
      content.querySelectorAll('.trait-chip').forEach((chip) => {
        chip.addEventListener('click', handleTraitToggle);
      });
      content.querySelectorAll('.profile-option').forEach((opt) => {
        opt.addEventListener('click', handleProfileSelect);
      });
      break;

    case 'memories':
      content.querySelectorAll('.memory-type-btn').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          void handleAddMemory(ev, onRenderStep);
        });
      });
      content.querySelectorAll('[data-remove-memory]').forEach((btn) => {
        btn.addEventListener('click', (ev) => handleRemoveMemory(ev, onRenderStep));
      });
      break;
  }
}
