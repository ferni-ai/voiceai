/**
 * Custom Agent Wizard Modal Controller & Navigation
 *
 * @module custom-agent-wizard/controller
 */

import { DURATION, EASING, safeAnimate } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import {
  clearAgentDraft,
  loadAgentDraft,
  saveAgentDraft,
} from '../../services/custom-agent.service.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { attachStepListeners } from './handlers.js';
import { stopRecording } from './recording.js';
import { WIZARD_STEPS, type WizardOptions, wizardState } from './state.js';
import { renderMemoriesStep, renderPersonalityStep } from './steps-advanced.js';
import { renderInfoStep, renderTypeStep, renderVoiceStep } from './steps-basic.js';
import { getWizardMemoriesStyles } from './styles-memories.js';
import { getWizardShellStyles } from './styles-shell.js';
import { getWizardStepsAStyles } from './styles-steps-a.js';
import { getWizardStepsBStyles } from './styles-steps-b.js';
import { createAgent, validateCurrentStep } from './submit.js';

const log = createLogger('CustomAgentWizard');

function getWizardStyles(): string {
  return [
    getWizardShellStyles(),
    getWizardStepsAStyles(),
    getWizardStepsBStyles(),
    getWizardMemoriesStyles(),
  ].join('\n');
}

function renderStep(): void {
  const content = wizardState.wizardModal?.querySelector('#wizard-content');
  if (!content) return;

  const currentWizardStep = WIZARD_STEPS[wizardState.currentStep];
  if (!currentWizardStep) return;

  switch (currentWizardStep.id) {
    case 'type':
      content.innerHTML = renderTypeStep();
      break;
    case 'info':
      content.innerHTML = renderInfoStep();
      break;
    case 'voice':
      content.innerHTML = renderVoiceStep();
      break;
    case 'personality':
      content.innerHTML = renderPersonalityStep();
      break;
    case 'memories':
      content.innerHTML = renderMemoriesStep();
      break;
  }

  safeAnimate(
    content,
    [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: DURATION.NORMAL, easing: EASING.STANDARD }
  );

  attachStepListeners(renderStep);
}

function updateProgress(): void {
  const progressSteps = wizardState.wizardModal?.querySelectorAll('.wizard-progress-step');
  const progressBar = wizardState.wizardModal?.querySelector(
    '.progress-bar-fill'
  ) as HTMLElement | null;

  progressSteps?.forEach((step, i) => {
    step.classList.toggle('active', i === wizardState.currentStep);
    step.classList.toggle('completed', i < wizardState.currentStep);
  });

  if (progressBar) {
    const progress = (wizardState.currentStep / (WIZARD_STEPS.length - 1)) * 100;
    progressBar.style.width = `${progress}%`;
  }
}

function updateNavButtons(): void {
  const backBtn = wizardState.wizardModal?.querySelector(
    '[data-action="back"]'
  ) as HTMLButtonElement | null;
  const nextBtn = wizardState.wizardModal?.querySelector(
    '[data-action="next"]'
  ) as HTMLButtonElement | null;

  if (backBtn) {
    backBtn.disabled = wizardState.currentStep === 0;
  }

  if (nextBtn) {
    const isLastStep = wizardState.currentStep === WIZARD_STEPS.length - 1;
    nextBtn.innerHTML = isLastStep
      ? `${t('accessibility.createAgent')}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>`
      : `${t('common.continue')}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="5" y1="12" x2="19" y2="12"></line>
          <polyline points="12 5 19 12 12 19"></polyline>
        </svg>`;
  }
}

function goToPreviousStep(): void {
  if (wizardState.currentStep > 0) {
    wizardState.currentStep--;
    renderStep();
    updateProgress();
    updateNavButtons();
    soundUI.play('switch');
  }
}

async function goToNextStep(): Promise<void> {
  if (!validateCurrentStep()) return;

  wizardState.draft.step = wizardState.currentStep;
  saveAgentDraft(wizardState.draft);

  if (wizardState.currentStep < WIZARD_STEPS.length - 1) {
    wizardState.currentStep++;
    renderStep();
    updateProgress();
    updateNavButtons();
    soundUI.play('switch');
  } else {
    await createAgent(closeCustomAgentWizard);
  }
}

function handleWizardClick(e: Event): void {
  const target = e.target as HTMLElement;

  if (target.closest('[data-action="close"]')) {
    closeCustomAgentWizard();
    return;
  }
  if (target.closest('[data-action="back"]')) {
    goToPreviousStep();
    return;
  }
  if (target.closest('[data-action="next"]')) {
    void goToNextStep();
  }
}

function handleWizardKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    closeCustomAgentWizard();
  }
}

function ensureWizardExists(): HTMLElement {
  if (wizardState.wizardModal) {
    return wizardState.wizardModal;
  }

  document.querySelectorAll('.custom-agent-wizard-overlay').forEach((el) => el.remove());

  const modal = document.createElement('div');
  modal.className = 'custom-agent-wizard-overlay';
  modal.innerHTML = `
    <div class="wizard-backdrop" data-action="close"></div>
    <div class="wizard-container" role="dialog" aria-modal="true" aria-labelledby="wizard-title">
      <header class="wizard-header">
        <div class="wizard-progress">
          ${WIZARD_STEPS.map(
            (step, i) => `
            <div class="wizard-progress-step" data-step="${i}">
              <div class="progress-dot"></div>
              <span class="progress-label">${t(step.titleKey)}</span>
            </div>
          `
          ).join('')}
          <div class="wizard-progress-bar">
            <div class="progress-bar-fill"></div>
          </div>
        </div>
        <button class="wizard-close" data-action="close" aria-label="${t('accessibility.closeWizard')}">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </header>

      <main class="wizard-content" id="wizard-content">
        <!-- Step content renders here -->
      </main>

      <footer class="wizard-footer">
        <button class="wizard-btn wizard-btn--secondary" data-action="back" disabled>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="19" y1="12" x2="5" y2="12"></line>
            <polyline points="12 19 5 12 12 5"></polyline>
          </svg>
          ${t('common.back')}
        </button>
        <button class="wizard-btn wizard-btn--primary" data-action="next">
          ${t('common.continue')}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="12" x2="19" y2="12"></line>
            <polyline points="12 5 19 12 12 19"></polyline>
          </svg>
        </button>
      </footer>
    </div>
  `;

  modal.addEventListener('click', handleWizardClick);
  modal.addEventListener('keydown', handleWizardKeydown);

  if (!document.getElementById('custom-agent-wizard-styles')) {
    const styleSheet = document.createElement('style');
    styleSheet.id = 'custom-agent-wizard-styles';
    styleSheet.textContent = getWizardStyles();
    document.head.appendChild(styleSheet);
  }

  document.body.appendChild(modal);
  wizardState.wizardModal = modal;
  return modal;
}

/**
 * Opens the custom agent creation wizard
 * @param options - Configuration options or boolean for backwards compatibility
 */
export function openCustomAgentWizard(options: WizardOptions | boolean = true): void {
  const modal = ensureWizardExists();

  const opts: WizardOptions = typeof options === 'boolean' ? { resumeDraft: options } : options;
  const { resumeDraft = true, preselectedType } = opts;

  if (preselectedType) {
    clearAgentDraft();
    wizardState.draft = {
      step: 1,
      updatedAt: new Date().toISOString(),
      type: preselectedType,
    };
    wizardState.currentStep = 1;
    wizardState.createdAgentId = null;
    log.info(`Starting wizard with preselected type: ${preselectedType}`);
  } else if (resumeDraft) {
    const existingDraft = loadAgentDraft();
    if (existingDraft) {
      wizardState.draft = existingDraft;
      wizardState.currentStep = existingDraft.step;
      log.info('Resuming draft from step:', wizardState.currentStep);
    } else {
      wizardState.draft = { step: 0, updatedAt: new Date().toISOString() };
      wizardState.currentStep = 0;
    }
  } else {
    clearAgentDraft();
    wizardState.draft = { step: 0, updatedAt: new Date().toISOString() };
    wizardState.currentStep = 0;
    wizardState.createdAgentId = null;
  }

  modal.classList.add('open');
  document.body.style.overflow = 'hidden';
  soundUI.play('switch');

  renderStep();
  updateProgress();
  updateNavButtons();
}

/** Closes the wizard, saving draft */
export function closeCustomAgentWizard(): void {
  if (!wizardState.wizardModal) return;

  wizardState.draft.step = wizardState.currentStep;
  saveAgentDraft(wizardState.draft);
  stopRecording();

  wizardState.wizardModal.classList.remove('open');
  document.body.style.overflow = '';
  soundUI.play('switch');
}
