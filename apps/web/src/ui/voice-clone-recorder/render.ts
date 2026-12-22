/**
 * Voice Clone Recorder Modal Markup Renderer
 *
 * @module voice-clone-recorder/render
 */

import { t } from '../../i18n/index.js';
import {
  formatDuration,
  getCategoryIcon,
  MIN_SAMPLES_REQUIRED,
  promptCategoryLabel,
  RECORD_ICON,
  RECORDING_PROMPTS,
  STOP_ICON,
  type RecorderRenderState,
} from './types.js';

export function renderVoiceCloneRecorderModal(state: RecorderRenderState): string {
  const { currentAgent, samples, currentPromptIndex, isRecording, recordingStartTime } = state;
  const prompt = RECORDING_PROMPTS[currentPromptIndex] ?? RECORDING_PROMPTS[0];
  if (!prompt) return ''; // Safety check if RECORDING_PROMPTS is empty
  const progress = Math.min((samples.length / MIN_SAMPLES_REQUIRED) * 100, 100);
  const hasEnoughSamples = samples.length >= MIN_SAMPLES_REQUIRED;

  return `
    <div class="voice-clone-recorder-overlay">
      <div class="voice-clone-recorder-backdrop"></div>
      <div class="voice-clone-recorder-modal" role="dialog" aria-labelledby="vcr-title">
        <header class="vcr-header">
          <div class="vcr-header-content">
            <span class="vcr-eyebrow">${t('voiceCloneRecorder.eyebrow')}</span>
            <h2 class="vcr-title" id="vcr-title">${currentAgent?.displayName || currentAgent?.name || t('voiceCloneRecorder.agentFallback')}</h2>
          </div>
          <button class="vcr-close-btn" data-action="close" aria-label="${t('accessibility.close')}">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </header>

        <div class="vcr-content">
          <!-- Progress -->
          <div class="vcr-progress">
            <div class="vcr-progress-header">
              <span class="vcr-progress-label">${t('voiceCloneRecorder.voiceSamples')}</span>
              <span class="vcr-progress-count">${t('voiceCloneRecorder.progressCount', { count: samples.length, required: MIN_SAMPLES_REQUIRED })}</span>
            </div>
            <div class="vcr-progress-bar">
              <div class="vcr-progress-fill" style="width: ${progress}%"></div>
            </div>
            ${
              hasEnoughSamples
                ? `
              <div class="vcr-progress-complete">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                <span>${t('voiceCloneRecorder.readyForCloning')}</span>
              </div>
            `
                : ''
            }
          </div>

          <!-- Prompt Card -->
          <div class="vcr-prompt-card">
            <span class="vcr-prompt-category">
              ${getCategoryIcon(prompt.category)}
              ${promptCategoryLabel(prompt.category)}
            </span>
            <p class="vcr-prompt-text">${t(prompt.textKey)}</p>
            ${
              prompt.tipKey
                ? `
              <div class="vcr-prompt-tip">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/><circle cx="12" cy="12" r="10"/></svg>
                ${t(prompt.tipKey)}
              </div>
            `
                : ''
            }
          </div>

          <!-- Visualizer -->
          <div class="vcr-visualizer-container">
            <canvas class="vcr-visualizer" id="vcr-visualizer"></canvas>
            <div class="vcr-recording-time ${isRecording ? 'recording' : ''}" id="vcr-time">
              ${isRecording ? formatDuration((Date.now() - (recordingStartTime || Date.now())) / 1000) : '0:00'}
            </div>
          </div>

          <!-- Controls -->
          <div class="vcr-controls">
            <button aria-label="${t('accessibility.toggle')}" class="vcr-record-btn ${isRecording ? 'recording' : 'idle'}" id="vcr-record-btn" data-action="toggle-recording">
              ${isRecording ? STOP_ICON : RECORD_ICON}
            </button>
            <span class="vcr-controls-hint">
              ${isRecording ? t('voiceCloneRecorder.clickToStop') : t('voiceCloneRecorder.clickToStart')}
            </span>
          </div>

          <!-- Navigation -->
          <div class="vcr-nav">
            <button class="vcr-nav-btn vcr-nav-btn--secondary" data-action="prev-prompt" ${currentPromptIndex === 0 ? 'disabled' : ''}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
              ${t('accessibility.previous')}
            </button>
            <button class="vcr-nav-btn vcr-nav-btn--secondary" data-action="skip-prompt">
              ${t('accessibility.skip')}
            </button>
            <button class="vcr-nav-btn vcr-nav-btn--primary" data-action="next-prompt" ${currentPromptIndex >= RECORDING_PROMPTS.length - 1 ? 'disabled' : ''}>
              ${t('accessibility.next')}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>

          <!-- Recorded Samples -->
          ${
            samples.length > 0
              ? `
            <div class="vcr-samples">
              <div class="vcr-samples-header">
                <span class="vcr-samples-title">${t('voiceCloneRecorder.recordedSamples', { count: samples.length })}</span>
              </div>
              ${samples
                .map((sample, i) => {
                  const samplePrompt = RECORDING_PROMPTS.find((p) => p.id === sample.promptId);
                  return `
                  <div class="vcr-sample-item" data-sample-id="${sample.id}">
                    <button class="vcr-sample-play" data-action="play-sample" data-index="${i}" aria-label="Play sample ${i + 1}">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                    </button>
                    <div class="vcr-sample-info">
                      <div class="vcr-sample-prompt">${samplePrompt ? t(samplePrompt.textKey).slice(0, 50) : t('voiceCloneRecorder.sampleFallback')}...</div>
                      <div class="vcr-sample-meta">
                        <span>${formatDuration(sample.duration)}</span>
                        <span class="vcr-sample-quality ${sample.quality}">
                          ${sample.quality === 'excellent' ? '★★★' : sample.quality === 'good' ? '★★' : '★'}
                          ${{ excellent: t('accessibility.excellent'), good: t('accessibility.good'), poor: t('accessibility.poor') }[sample.quality]}
                        </span>
                      </div>
                    </div>
                    <button class="vcr-sample-delete" data-action="delete-sample" data-index="${i}" aria-label="${t('accessibility.deleteSample')}">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                  </div>
                `;
                })
                .join('')}
            </div>
          `
              : ''
          }
        </div>

        <footer class="vcr-footer">
          <button class="vcr-footer-btn vcr-footer-btn--secondary" data-action="close">
            ${t('accessibility.cancel')}
          </button>
          <button class="vcr-footer-btn vcr-footer-btn--primary" data-action="save" ${!hasEnoughSamples ? 'disabled' : ''}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
            ${t('accessibility.saveVoiceSamples')}
          </button>
        </footer>
      </div>
    </div>
  `;
}
