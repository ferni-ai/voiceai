/**
 * Voice Enrollment UI - Beautiful, Human-Centered Voice Registration
 *
 * Thin facade orchestrating the voice enrollment modal lifecycle and delegating
 * views, enrollment flow orchestration, and verbatim styles to
 * ./voice-enrollment/.
 *
 * @module VoiceEnrollmentUI
 */

import { DURATION } from '../config/animation-constants.js';
import {
  getVoiceAuthService,
  type EnrollmentProgress,
  type VoiceProfile,
} from '../services/voice-auth.service.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { openDialog, type DialogHandle } from './overlay/dialog.js';
import { isOverlayHostEnabled } from './overlay/overlay-flag.js';
import type { EnrollmentState } from './voice-enrollment-content.js';
import { runDeleteProfile, runEnrollmentFlow, runStatusCheck } from './voice-enrollment/flow.js';
import { getVoiceEnrollmentShellStyles } from './voice-enrollment/styles-shell.js';
import { getVoiceEnrollmentStatesStyles } from './voice-enrollment/styles-states.js';
import type {
  EnrollmentFlowDeps,
  VoiceEnrollmentCssTokens,
  VoiceEnrollmentOptions,
} from './voice-enrollment/types.js';
import {
  buildEnrollmentModalShellHtml,
  renderAlreadyEnrolledState,
  renderCheckingState,
  renderCompleteState,
  renderErrorState,
  renderNotAvailableState,
  renderProcessingState,
  renderReadyState,
  renderRecordingState,
} from './voice-enrollment/views.js';

export type { VoiceEnrollmentOptions };

const log = createLogger('VoiceEnrollmentUI');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const VOICE_ENROLLMENT_CSS_TOKENS: VoiceEnrollmentCssTokens = {
  backdropBg: 'rgba(44, 37, 32, 0.75)',
  cardBg: 'var(--color-bg-elevated, #FFFDFB)',
  borderSubtleWarm: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  borderSubtle08: 'var(--color-border-subtle, rgba(0,0,0,0.08))',
  textPrimary: 'var(--color-text-primary, #2C2520)',
  bgSubtle05: 'var(--color-background-subtle, rgba(0,0,0,0.05))',
  bgSubtle10: 'var(--color-background-subtle, rgba(0,0,0,0.1))',
  bgHover10: 'var(--color-background-hover, rgba(0,0,0,0.1))',
  textSecondary: 'var(--color-text-secondary, #5a5a5a)',
  textMuted: 'var(--color-text-muted, #8a8a8a)',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaSecondary: 'var(--persona-secondary, #3d5a35)',
  destructive: 'var(--color-destructive, #a65a52)',
  dangerHoverBg: 'rgba(166, 90, 82, 0.1)',
  warning: 'var(--color-warning, #b8956a)',
  cardShadow: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  recordingRingShadow: '0 0 0 8px var(--color-utility-focus-ring-subtle)',
  micPulseAnimation: 'mic-pulse 1.5s infinite',
  dotPulseAnimation: 'dot-pulse 1s infinite',
  fs11: '11px',
  fs12: '12px',
  fs13: '13px',
  fs14: '14px',
  fs15: '15px',
  fs20: '20px',
  fs22: '22px',
  fs24: '24px',
  fs32: '32px',
};

let modal: HTMLElement | null = null;
let enrollmentDialog: DialogHandle | null = null;
let styleElement: HTMLStyleElement | null = null;
let currentState: EnrollmentState = 'idle';
let progress: EnrollmentProgress | null = null;
let audioLevel = 0;
let animationFrame: number | null = null;
let options: VoiceEnrollmentOptions = {};

const flowDeps: EnrollmentFlowDeps = {
  getModal: () => modal,
  getOptions: () => options,
  getProgress: () => progress,
  setProgress: (next) => {
    progress = next;
  },
  setAudioLevel: (level) => {
    audioLevel = level;
  },
  setState,
  log,
};

export function getEnrollmentDebugState(): {
  currentState: EnrollmentState;
  audioLevel: number;
  progress: EnrollmentProgress | null;
} {
  return { currentState, audioLevel, progress };
}

export function initVoiceEnrollmentUI(): void {
  cleanupOrphanedElements();
  document.querySelectorAll('#voice-enrollment-styles').forEach((el) => el.remove());
  injectStyles();
  log.debug('VoiceEnrollmentUI initialized');
}

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.voice-enrollment-modal').forEach((el) => el.remove());
}

function injectStyles(): void {
  if (document.getElementById('voice-enrollment-styles')) return;

  styleElement = document.createElement('style');
  styleElement.id = 'voice-enrollment-styles';
  styleElement.textContent =
    getVoiceEnrollmentShellStyles(VOICE_ENROLLMENT_CSS_TOKENS) +
    getVoiceEnrollmentStatesStyles(VOICE_ENROLLMENT_CSS_TOKENS);
  document.head.appendChild(styleElement);
}

export async function showVoiceEnrollmentModal(opts: VoiceEnrollmentOptions = {}): Promise<void> {
  options = opts;
  cleanupOrphanedElements();

  currentState = 'checking';
  modal = createModal();
  if (isOverlayHostEnabled()) {
    injectStyles();
    const body = document.createElement('div');
    const card = modal.querySelector('.voice-enrollment-card');
    if (card) body.appendChild(card);
    modal = body;
    enrollmentDialog = openDialog(body, {
      size: 'md',
      detent: 'large',
      labelledBy: 'voice-enrollment-title',
      className: 'voice-enrollment-dialog',
      onClose: () => {
        if (enrollmentDialog) handleCancel();
      },
    });
    await runStatusCheck(flowDeps);
    return;
  }
  document.body.appendChild(modal);

  requestAnimationFrame(() => {
    modal?.classList.add('voice-enrollment-modal--visible');
  });

  await runStatusCheck(flowDeps);
}

export function hideVoiceEnrollmentModal(): void {
  if (!modal) return;

  void getVoiceAuthService().cancelEnrollment();

  if (animationFrame) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }

  if (enrollmentDialog) {
    const dialog = enrollmentDialog;
    enrollmentDialog = null;
    dialog.close();
    modal = null;
    currentState = 'idle';
    progress = null;
    return;
  }

  modal.classList.remove('voice-enrollment-modal--visible');

  trackedTimeout(() => {
    modal?.remove();
    modal = null;
    currentState = 'idle';
    progress = null;
  }, DURATION.SLOW);
}

export async function isEnrolled(): Promise<boolean> {
  const profile = await getVoiceAuthService().getProfile();
  return profile.enrolled;
}

function createModal(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'voice-enrollment-modal';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-modal', 'true');
  container.setAttribute('aria-labelledby', 'voice-enrollment-title');
  container.innerHTML = buildEnrollmentModalShellHtml();

  container.querySelector('.voice-enrollment-backdrop')?.addEventListener('click', handleCancel);
  container.querySelector('.voice-enrollment-close')?.addEventListener('click', handleCancel);

  return container;
}

function setState(state: EnrollmentState, data?: unknown): void {
  currentState = state;
  const content = modal?.querySelector('#voice-enrollment-content');
  if (!content) return;

  switch (state) {
    case 'checking':
      content.innerHTML = renderCheckingState();
      break;
    case 'not_available':
      content.innerHTML = renderNotAvailableState();
      attachButtonListeners();
      break;
    case 'already_enrolled':
      content.innerHTML = renderAlreadyEnrolledState(data as VoiceProfile);
      attachButtonListeners();
      break;
    case 'ready':
      content.innerHTML = renderReadyState(data === true);
      attachButtonListeners();
      break;
    case 'recording': {
      const { sampleIndex, total } = data as { sampleIndex: number; total: number };
      content.innerHTML = renderRecordingState(sampleIndex, total, progress?.quality);
      break;
    }
    case 'processing':
      content.innerHTML = renderProcessingState();
      break;
    case 'complete':
      content.innerHTML = renderCompleteState();
      attachButtonListeners();
      break;
    case 'error':
      content.innerHTML = renderErrorState(data as string);
      attachButtonListeners();
      break;
  }
}

function attachButtonListeners(): void {
  modal?.querySelector('#btn-start')?.addEventListener('click', () => {
    void runEnrollmentFlow(flowDeps);
  });
  modal?.querySelector('#btn-cancel')?.addEventListener('click', handleCancel);
  modal?.querySelector('#btn-close')?.addEventListener('click', handleCancel);
  modal?.querySelector('#btn-done')?.addEventListener('click', hideVoiceEnrollmentModal);
  modal?.querySelector('#btn-retry')?.addEventListener('click', () => {
    void runStatusCheck(flowDeps);
  });
  modal?.querySelector('#btn-delete')?.addEventListener('click', () => {
    void runDeleteProfile(flowDeps);
  });
}

function handleCancel(): void {
  options.onCancel?.();
  hideVoiceEnrollmentModal();
}

export const voiceEnrollment = {
  show: showVoiceEnrollmentModal,
  hide: hideVoiceEnrollmentModal,
  isEnrolled,
  init: initVoiceEnrollmentUI,
};

if (typeof window !== 'undefined') {
  (window as unknown as { ferniVoiceEnrollment: typeof voiceEnrollment }).ferniVoiceEnrollment =
    voiceEnrollment;
}
