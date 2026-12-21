/**
 * Practice Experience UI - Self-directed guided practices with optional chat
 *
 * Thin facade orchestrating guided practice lifecycle, navigation, and
 * verbatim styles via ./practice-experience/.
 *
 * @module practice-experience.ui
 */

import { isSanctuaryChatOn } from '../config/sanctuary-chat-flag.js';
import { t } from '../i18n/index.js';
import { connectionService } from '../services/connection.service.js';
import { startBreathingExercise, stopBreathing } from './practice-experience/breathing.js';
import { sendChatMessage, switchToVoice } from './practice-experience/chat.js';
import { practiceLog, practiceRefs, practiceState } from './practice-experience/state.js';
import { DEFAULT_STEPS, PRACTICE_STEPS } from './practice-experience/steps-data.js';
import { getPracticeChatStyles } from './practice-experience/styles-chat.js';
import { getPracticeControlStyles } from './practice-experience/styles-controls.js';
import { getPracticeShellStyles } from './practice-experience/styles-shell.js';
import type { Practice, PracticeCssTokens, PracticeStep } from './practice-experience/types.js';
import {
  buildOverlayShellHtml,
  renderNavigation,
  renderStep,
} from './practice-experience/views.js';
import { soundUI } from './sound.ui.js';

export type { Practice };

const PRACTICE_CSS_TOKENS: PracticeCssTokens = {
  backdropBg: 'background: rgba(44, 37, 32, 0.6);',
  bgElevated: 'var(--color-background-elevated, #fffdfb)',
  borderSubtleLow: 'var(--color-border-subtle, rgba(0,0,0,0.06))',
  borderSubtleMid: 'var(--color-border-subtle, rgba(0,0,0,0.08))',
  borderSubtleHigh: 'var(--color-border-subtle, rgba(0,0,0,0.1))',
  textPrimary: 'var(--color-text-primary, #2c2520)',
  textSecondary: 'var(--color-text-secondary, #5a4a42)',
  textMuted: 'var(--color-text-muted, #9a8c7f)',
  bgSubtle: 'var(--color-background-subtle, rgba(0,0,0,0.04))',
  accent: 'var(--color-accent, #3d5a45)',
  personaFerni: 'var(--persona-ferni, #4a6741)',
  whiteAlphaMid: 'background: rgba(255,255,255,0.2);',
  whiteAlphaHigh: 'background: rgba(255,255,255,0.3);',
  shadowBreath: '0 0 60px rgba(74, 103, 65, 0.4)',
  shadowPulseStart: '0 0 0 0 rgba(74, 103, 65, 0.4)',
  shadowPulseMid: '0 0 0 20px rgba(74, 103, 65, 0)',
  easingSpring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  durZero: '0s',
  durFast: '0.2s',
  durMid: '0.3s',
  durSlow: '0.4s',
  durDot: '1.4s',
  durPulse: '2s',
  durBreath: '4s',
  fsTitle: '1.25rem',
  fsStepTitle: '1.75rem',
  fsStepContent: '1.1rem',
  fsBody: '0.95rem',
  fsInput: '1rem',
  fsTimer: '0.9rem',
  fsSmall: '0.85rem',
};

function getPracticeStyles(): string {
  return (
    getPracticeShellStyles(PRACTICE_CSS_TOKENS) +
    getPracticeChatStyles(PRACTICE_CSS_TOKENS) +
    getPracticeControlStyles(PRACTICE_CSS_TOKENS)
  );
}

function injectStyles(): void {
  if (document.getElementById('practice-experience-styles')) return;

  const styleEl = document.createElement('style');
  styleEl.id = 'practice-experience-styles';
  styleEl.textContent = getPracticeStyles();
  document.head.appendChild(styleEl);
}

function createContainer(): HTMLElement {
  document.querySelectorAll('.practice-experience-overlay').forEach((el) => el.remove());

  const overlay = document.createElement('div');
  overlay.className = 'practice-experience-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', t('practiceExperience.default.title'));
  overlay.innerHTML = buildOverlayShellHtml();

  document.body.appendChild(overlay);

  const backdrop = overlay.querySelector('.practice-experience-backdrop');
  const closeBtn = overlay.querySelector('.practice-close-btn');

  backdrop?.addEventListener('click', close);
  closeBtn?.addEventListener('click', close);

  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return overlay;
}

function goBack(): void {
  if (practiceState.currentStepIndex > 0) {
    practiceState.currentStepIndex--;
    practiceState.chatMessages = [];
    stopBreathing();
    render();
    soundUI.play('click');
  }
}

function goNext(): void {
  const currentStep = practiceState.steps[practiceState.currentStepIndex];

  if (currentStep?.type === 'completion') {
    close();
    return;
  }

  if (practiceState.currentStepIndex < practiceState.steps.length - 1) {
    practiceState.currentStepIndex++;
    practiceState.chatMessages = [];
    stopBreathing();
    render();
    soundUI.play('click');
  } else {
    close();
  }
}

function setupStepListeners(step: PracticeStep): void {
  const container = practiceRefs.container;
  container?.querySelector('#nav-back')?.addEventListener('click', goBack);
  container?.querySelector('#nav-next')?.addEventListener('click', goNext);

  container
    ?.querySelector('#continue-with-voice')
    ?.addEventListener('click', () => switchToVoice(close));

  const textInput = container?.querySelector('#step-input') as HTMLTextAreaElement;
  if (textInput) {
    textInput.addEventListener('input', () => {
      practiceState.userResponses.set(step.id, textInput.value);
    });
    setTimeout(() => textInput.focus(), 100);
  }

  const chatInput = container?.querySelector('#chat-input') as HTMLTextAreaElement;
  const chatSend = container?.querySelector('#chat-send');

  if (chatInput && chatSend) {
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void sendChatMessage(render);
      }
    });

    chatSend.addEventListener('click', () => void sendChatMessage(render));

    chatInput.addEventListener('input', () => {
      chatInput.style.height = 'auto';
      chatInput.style.height = `${Math.min(chatInput.scrollHeight, 120)}px`;
    });

    setTimeout(() => chatInput.focus(), 100);
  }

  if (step.type === 'breathing' && !practiceState.isBreathing) {
    startBreathingExercise(step.duration ?? 30);
  }
}

function render(): void {
  const container = practiceRefs.container;
  if (!container) return;

  const content = container.querySelector('.practice-experience-content');
  const nav = container.querySelector('.practice-navigation');
  const header = container.querySelector('.practice-experience-header h2') as HTMLElement;
  const progressBar = container.querySelector('.practice-progress-bar') as HTMLElement;

  if (!content || !nav || !header || !progressBar) return;

  const currentStep = practiceState.steps[practiceState.currentStepIndex];
  if (!currentStep) return;

  header.textContent = practiceState.currentPractice?.name || t('practiceExperience.practice');

  const progress = ((practiceState.currentStepIndex + 1) / practiceState.steps.length) * 100;
  progressBar.style.width = `${progress}%`;

  content.innerHTML = renderStep(currentStep);
  nav.innerHTML = renderNavigation();

  setupStepListeners(currentStep);
}

export function startPractice(practice: Practice): void {
  practiceLog.info('Starting practice', { id: practice.id, name: practice.name });

  injectStyles();
  practiceRefs.container = createContainer();

  const roomState = connectionService.getRoomState();
  if (roomState.isConnected) {
    practiceLog.info('Voice connected, offering hybrid mode');
  }

  // Get steps for this practice; the chat step only with VITE_SANCTUARY_CHAT (sanctuary-chat-flag.ts)
  const practiceId = practice.id.toLowerCase().replace(/\s+/g, '-');
  const steps = (PRACTICE_STEPS[practiceId] ?? DEFAULT_STEPS).filter(
    (s) => s.type !== 'chat' || isSanctuaryChatOn()
  );

  practiceState.currentPractice = practice;
  practiceState.currentStepIndex = 0;
  practiceState.steps = steps;
  practiceState.userResponses = new Map();
  practiceState.chatMessages = [];
  practiceState.isThinking = false;
  practiceState.isBreathing = false;

  render();

  requestAnimationFrame(() => {
    practiceRefs.container?.classList.add('open');
  });

  practiceState.isOpen = true;
  soundUI.play('click');
}

export function close(): void {
  if (!practiceState.isOpen) return;

  stopBreathing();
  practiceRefs.container?.classList.remove('open');

  setTimeout(() => {
    practiceRefs.container?.remove();
    practiceRefs.container = null;
    practiceState.isOpen = false;
    practiceState.currentPractice = null;
    practiceState.steps = [];
    practiceState.userResponses.clear();
    practiceState.chatMessages = [];
  }, 400);

  practiceLog.info('Practice closed');
}

export function isOpen(): boolean {
  return practiceState.isOpen;
}

export const practiceExperienceUI = {
  startPractice,
  close,
  isOpen,
};
