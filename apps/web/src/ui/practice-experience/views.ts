/**
 * Practice Experience Step & Navigation Views
 *
 * Pure HTML builders for the overlay shell, each practice step type,
 * chat messages, and bottom navigation controls.
 *
 * @module practice-experience/views
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { connectionService } from '../../services/connection.service.js';
import { practiceState } from './state.js';
import { PRACTICE_ICONS, type PracticeStep } from './types.js';

export function buildOverlayShellHtml(): string {
  return `
    <div class="practice-experience-backdrop"></div>
    <div class="practice-experience-container">
      <header class="practice-experience-header">
        <h2 id="practice-title">${t('practiceExperience.practice')}</h2>
        <button class="practice-close-btn" aria-label="${t('common.close')}">
          ${PRACTICE_ICONS.close}
        </button>
      </header>
      <div class="practice-progress">
        <div class="practice-progress-bar" style="width: 0%"></div>
      </div>
      <div class="practice-experience-content"></div>
      <nav class="practice-navigation"></nav>
    </div>
  `;
}

function renderIntroStep(step: PracticeStep): string {
  const isVoiceConnected = connectionService.getRoomState().isConnected;
  const title = t(step.titleKey);
  const content = t(step.contentKey);
  const ferniMessage = step.ferniMessageKey && t(step.ferniMessageKey);

  return `
    <div class="practice-step" data-step-id="${step.id}">
      <h3 class="practice-step-title">${title}</h3>
      <p class="practice-step-content">${content}</p>
      ${ferniMessage ? `<div class="ferni-message">${ferniMessage}</div>` : ''}

      ${
        isVoiceConnected
          ? `
        <button class="skip-to-voice-btn" id="continue-with-voice">
          ${PRACTICE_ICONS.voice}
          ${t('practiceExperience.continueWithVoice')}
        </button>
      `
          : ''
      }
    </div>
  `;
}

function renderTextStep(step: PracticeStep): string {
  const savedValue = practiceState.userResponses.get(step.id) ?? '';
  const title = t(step.titleKey);
  const content = t(step.contentKey);
  const ferniMessage = step.ferniMessageKey && t(step.ferniMessageKey);
  const placeholder = t(step.placeholderKey ?? 'practiceExperience.shareYourThoughts');

  return `
    <div class="practice-step" data-step-id="${step.id}">
      <h3 class="practice-step-title">${title}</h3>
      <p class="practice-step-content">${content}</p>
      ${ferniMessage ? `<div class="ferni-message">${ferniMessage}</div>` : ''}
      <textarea
        class="practice-textarea"
        id="step-input"
        placeholder="${placeholder}"
        rows="4"
      >${savedValue}</textarea>
    </div>
  `;
}

function renderChatMessages(step?: PracticeStep): string {
  const messages = [...practiceState.chatMessages];
  const currentStep = step ?? practiceState.steps[practiceState.currentStepIndex];

  if (messages.length === 0 && currentStep) {
    const ferniMessage = currentStep.ferniMessageKey && t(currentStep.ferniMessageKey);
    if (ferniMessage) {
      messages.push({
        id: 'initial',
        role: 'ferni',
        content: ferniMessage,
        timestamp: new Date(),
      });
    }
  }

  let html = messages
    .map(
      (msg) => `
    <div class="practice-chat-message ${msg.role}">
      ${msg.content}
    </div>
  `
    )
    .join('');

  if (practiceState.isThinking) {
    html += `
      <div class="practice-chat-message thinking">
        <div class="thinking-dots">
          <span></span><span></span><span></span>
        </div>
      </div>
    `;
  }

  return html;
}

function renderChatStep(step: PracticeStep): string {
  const title = t(step.titleKey);
  const content = t(step.contentKey);

  return `
    <div class="practice-step" data-step-id="${step.id}">
      <h3 class="practice-step-title">${title}</h3>
      <p class="practice-step-content">${content}</p>

      <div class="practice-chat">
        <div class="practice-chat-messages" id="chat-messages">
          ${renderChatMessages(step)}
        </div>
        <div class="practice-chat-input-container">
          <textarea
            class="practice-chat-input"
            id="chat-input"
            placeholder="${t('practiceExperience.typeYourMessage')}"
            rows="1"
          ></textarea>
          <button class="practice-chat-send" id="chat-send" ${practiceState.isThinking ? 'disabled' : ''}>
            ${PRACTICE_ICONS.send}
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderBreathingStep(step: PracticeStep): string {
  const title = t(step.titleKey);
  const content = t(step.contentKey);

  return `
    <div class="practice-step" data-step-id="${step.id}">
      <h3 class="practice-step-title">${title}</h3>
      <p class="practice-step-content">${content}</p>

      <div class="practice-breathing">
        <div class="breathing-circle" id="breathing-circle">
          <span class="breathing-instruction" id="breathing-instruction">${t('practiceExperience.ready')}</span>
        </div>
        <div class="breathing-timer" id="breathing-timer">
          ${step.duration ? tp('practiceExperience.breathing.secondsLeft', step.duration) : ''}
        </div>
      </div>
    </div>
  `;
}

function renderCompletionStep(step: PracticeStep): string {
  const title = t(step.titleKey);
  const content = t(step.contentKey);
  const ferniMessage = step.ferniMessageKey && t(step.ferniMessageKey);

  return `
    <div class="practice-step" data-step-id="${step.id}">
      <div class="practice-completion">
        <div class="completion-icon">
          ${PRACTICE_ICONS.sparkles}
        </div>
        <h3 class="practice-step-title">${title}</h3>
        <p class="practice-step-content">${content}</p>
        ${ferniMessage ? `<div class="ferni-message">${ferniMessage}</div>` : ''}
      </div>
    </div>
  `;
}

export function renderStep(step: PracticeStep): string {
  switch (step.type) {
    case 'intro':
      return renderIntroStep(step);
    case 'prompt':
    case 'reflection':
    case 'gratitude':
      return renderTextStep(step);
    case 'chat':
      return renderChatStep(step);
    case 'breathing':
      return renderBreathingStep(step);
    case 'completion':
      return renderCompletionStep(step);
    default:
      return renderTextStep(step);
  }
}

export function renderNavigation(): string {
  const isFirstStep = practiceState.currentStepIndex === 0;
  const isLastStep = practiceState.currentStepIndex === practiceState.steps.length - 1;
  const currentStep = practiceState.steps[practiceState.currentStepIndex];

  const showBack = !isFirstStep && currentStep?.type !== 'completion';

  let nextLabel = t('common.continue');
  if (currentStep?.type === 'completion') {
    nextLabel = t('practiceExperience.close');
  } else if (isLastStep) {
    nextLabel = t('practiceExperience.finish');
  }

  return `
    ${
      showBack
        ? `
      <button class="practice-nav-btn secondary" id="nav-back">
        ${PRACTICE_ICONS.arrowLeft}
        ${t('common.back')}
      </button>
    `
        : '<div></div>'
    }
    <button class="practice-nav-btn primary" id="nav-next">
      ${nextLabel}
      ${currentStep?.type !== 'completion' ? PRACTICE_ICONS.arrowRight : ''}
    </button>
  `;
}
