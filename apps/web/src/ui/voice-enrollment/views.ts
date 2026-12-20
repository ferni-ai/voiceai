/**
 * HTML view builders for all Voice Enrollment UI states.
 *
 * @module ui/voice-enrollment/views
 */

import { t } from '../../i18n/index.js';
import type { VoiceProfile } from '../../services/voice-auth.service.js';
import { ENROLLMENT_PROMPTS, ICONS } from '../voice-enrollment-content.js';

export function buildEnrollmentModalShellHtml(): string {
  return `
    <div class="voice-enrollment-backdrop"></div>
    <div class="voice-enrollment-card">
      <div class="voice-enrollment-header">
        <p class="voice-enrollment-eyebrow">${t('voiceEnrollment.eyebrow')}</p>
        <h2 class="voice-enrollment-title" id="voice-enrollment-title">${t('voiceEnrollment.title')}</h2>
        <button class="voice-enrollment-close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </div>
      <div class="voice-enrollment-content" id="voice-enrollment-content">
        ${renderCheckingState()}
      </div>
    </div>
  `;
}

export function renderCheckingState(): string {
  return `
    <div class="voice-enrollment-status">
      <div class="voice-enrollment-status-icon voice-enrollment-status-icon--info">
        ${ICONS.speaker}
      </div>
      <h3 class="voice-enrollment-status-title">${t('voiceEnrollment.checking.title')}</h3>
      <p class="voice-enrollment-status-message">${t('voiceEnrollment.checking.message')}</p>
    </div>
  `;
}

export function renderNotAvailableState(): string {
  return `
    <div class="voice-enrollment-status">
      <div class="voice-enrollment-status-icon voice-enrollment-status-icon--error">
        ${ICONS.alert}
      </div>
      <h3 class="voice-enrollment-status-title">${t('voiceEnrollment.unavailable.title')}</h3>
      <p class="voice-enrollment-status-message">
        ${t('voiceEnrollment.unavailable.message')}
      </p>
      <div class="voice-enrollment-actions" role="button" tabindex="0">
        <button class="voice-enrollment-btn voice-enrollment-btn--secondary" id="btn-close">
          ${t('voiceEnrollment.unavailable.button')}
        </button>
      </div>
    </div>
  `;
}

export function renderAlreadyEnrolledState(profile: VoiceProfile): string {
  const enrolledDate = profile.enrolledAt
    ? new Date(profile.enrolledAt).toLocaleDateString()
    : 'Unknown';
  const quality = Math.round((profile.qualityScore ?? 0) * 100);

  return `
    <div class="voice-enrollment-enrolled">
      <div class="voice-enrollment-status-icon voice-enrollment-status-icon--success">
        ${ICONS.check}
      </div>
      <h3 class="voice-enrollment-status-title">${t('voiceEnrollment.enrolled.title')}</h3>
      <p class="voice-enrollment-status-message">
        ${t('voiceEnrollment.enrolled.messagePrefix')} ${enrolledDate}. ${t('voiceEnrollment.enrolled.messageQuality')} ${quality}${t('voiceEnrollment.enrolled.messageSuffix')}
      </p>

      <div class="voice-enrollment-enrolled-stats">
        <div class="voice-enrollment-stat">
          <div class="voice-enrollment-stat-value">${profile.sampleCount ?? 0}</div>
          <div class="voice-enrollment-stat-label">${t('voiceEnrollment.enrolled.sampleLabel')}</div>
        </div>
        <div class="voice-enrollment-stat">
          <div class="voice-enrollment-stat-value">${profile.verificationCount ?? 0}</div>
          <div class="voice-enrollment-stat-label">${t('voiceEnrollment.enrolled.verificationLabel')}</div>
        </div>
      </div>

      <div class="voice-enrollment-actions" role="button" tabindex="0">
        <button class="voice-enrollment-btn voice-enrollment-btn--danger" id="btn-delete">
          ${ICONS.trash} ${t('voiceEnrollment.enrolled.deleteButton')}
        </button>
        <button class="voice-enrollment-btn voice-enrollment-btn--secondary" id="btn-close">
          ${t('voiceEnrollment.enrolled.doneButton')}
        </button>
      </div>
    </div>
  `;
}

export function renderReadyState(reenroll = false): string {
  return `
    <p class="voice-enrollment-description">
      ${reenroll ? `<strong>${t('voiceId.reenrollTitle')}</strong> ${t('voiceId.reenrollBody')}` : `I'll learn to recognize your voice so I can greet you personally and
      remember our conversations better. Just speak naturally for a few seconds when prompted.`}
    </p>
    
    <div class="voice-enrollment-visualizer">
      <div class="voice-enrollment-mic-container">
        <div class="voice-enrollment-mic-pulse"></div>
        <div class="voice-enrollment-mic-circle">
          ${ICONS.mic}
        </div>
        <div class="voice-enrollment-level"></div>
      </div>
    </div>
    
    <div class="voice-enrollment-progress" id="progress-dots">
      ${renderProgressDots(0, 5)}
    </div>
    
    <div class="voice-enrollment-actions" role="button" tabindex="0">
      <button class="voice-enrollment-btn voice-enrollment-btn--secondary" id="btn-cancel">
        ${t('voiceEnrollment.ready.cancelButton')}
      </button>
      <button class="voice-enrollment-btn voice-enrollment-btn--primary" id="btn-start">
        ${t('voiceEnrollment.ready.startButton')}
      </button>
    </div>
  `;
}

export function renderRecordingState(
  sampleIndex: number,
  total: number,
  quality?: number
): string {
  const prompt = ENROLLMENT_PROMPTS[sampleIndex % ENROLLMENT_PROMPTS.length];

  return `
    <div class="voice-enrollment-prompt">
      <em>${prompt}</em>
    </div>
    
    <div class="voice-enrollment-visualizer">
      <div class="voice-enrollment-mic-container">
        <div class="voice-enrollment-mic-pulse voice-enrollment-mic-pulse--active"></div>
        <div class="voice-enrollment-mic-circle voice-enrollment-mic-circle--recording">
          ${ICONS.mic}
        </div>
        <div class="voice-enrollment-level voice-enrollment-level--active" id="audio-level"></div>
      </div>
    </div>
    
    <div class="voice-enrollment-timer voice-enrollment-timer--visible" id="timer">
      3.0s
    </div>
    
    <div class="voice-enrollment-progress" id="progress-dots">
      ${renderProgressDots(sampleIndex, total)}
    </div>
    
    <div class="voice-enrollment-quality">
      <span>Quality:</span>
      <div class="voice-enrollment-quality-bar">
        <div class="voice-enrollment-quality-fill" id="quality-fill" style="width: ${(quality ?? 0) * 100}%"></div>
      </div>
    </div>
    
    <p class="voice-enrollment-description" style="text-align: center; margin-top: 16px;">
      Recording sample ${sampleIndex + 1} of ${total}...
    </p>
  `;
}

export function renderProcessingState(): string {
  return `
    <div class="voice-enrollment-status">
      <div class="voice-enrollment-status-icon voice-enrollment-status-icon--info">
        ${ICONS.speaker}
      </div>
      <h3 class="voice-enrollment-status-title">${t('voiceEnrollment.processing.title')}</h3>
      <p class="voice-enrollment-status-message">
        ${t('voiceEnrollment.processing.message')}
      </p>
    </div>
  `;
}

export function renderCompleteState(): string {
  return `
    <div class="voice-enrollment-status">
      <div class="voice-enrollment-status-icon voice-enrollment-status-icon--success">
        ${ICONS.sparkles}
      </div>
      <h3 class="voice-enrollment-status-title">${t('voiceEnrollment.complete.title')}</h3>
      <p class="voice-enrollment-status-message">
        ${t('voiceEnrollment.complete.message')}
      </p>
      <div class="voice-enrollment-actions" role="button" tabindex="0">
        <button class="voice-enrollment-btn voice-enrollment-btn--primary" id="btn-done">
          ${t('voiceEnrollment.complete.button')}
        </button>
      </div>
    </div>
  `;
}

export function renderErrorState(message: string): string {
  return `
    <div class="voice-enrollment-status">
      <div class="voice-enrollment-status-icon voice-enrollment-status-icon--error">
        ${ICONS.alert}
      </div>
      <h3 class="voice-enrollment-status-title">${t('voiceEnrollment.error.title')}</h3>
      <p class="voice-enrollment-status-message">${message}</p>
      <div class="voice-enrollment-actions" role="button" tabindex="0">
        <button class="voice-enrollment-btn voice-enrollment-btn--secondary" id="btn-retry">
          ${t('voiceEnrollment.error.tryAgain')}
        </button>
        <button class="voice-enrollment-btn voice-enrollment-btn--secondary" id="btn-close">
          ${t('voiceEnrollment.error.close')}
        </button>
      </div>
    </div>
  `;
}

export function renderProgressDots(current: number, total: number): string {
  let html = '';
  for (let i = 0; i < total; i++) {
    let className = 'voice-enrollment-progress-dot';
    if (i < current) {
      className += ' voice-enrollment-progress-dot--complete';
    } else if (i === current) {
      className += ' voice-enrollment-progress-dot--current';
    }
    html += `<div class="${className}"></div>`;
  }
  return html;
}
