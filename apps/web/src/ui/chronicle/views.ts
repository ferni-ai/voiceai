/**
 * Chronicle HTML Templates & View Renderers
 *
 * @module ui/chronicle/views
 */

import { t } from '../../i18n/index.js';
import * as entriesUi from '../chronicle-entries.ui.js';
import { escapeHtml } from '../engagement-components.js';
import { CHRONICLE_ICONS as ICONS } from './icons.js';
import type { ChatMessage, JournalInsight } from './types.js';

export function buildChronicleOverlayHtml(): string {
  return `
    <div class="chronicle-backdrop"></div>
    <div class="chronicle-container">
      <header class="chronicle-header">
        <div class="chronicle-header-content">
          <p class="chronicle-eyebrow">${t('chronicle.eyebrow')}</p>
          <h2 class="chronicle-title">${t('chronicle.title')}</h2>
          <p class="chronicle-subtitle">${t('chronicle.subtitle')}</p>
        </div>
        <button class="chronicle-close" aria-label="${t('common.close')}">
          ${ICONS.close}
        </button>
      </header>
      <div class="chronicle-content" id="chronicle-content" data-state="loading" aria-busy="true">
        <div class="chronicle-loading">
          <div class="chronicle-loading-spinner"></div>
          <p>${t('chronicle.loading')}</p>
        </div>
      </div>
      
      <!-- Capture Panel (slides in) -->
      <div class="chronicle-capture-panel" id="chronicle-capture-panel">
        <div class="chronicle-capture-header">
          <button class="chronicle-back-btn" id="capture-back" aria-label="${t('chronicle.backButton')}">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>
          </button>
          <h3 class="chronicle-capture-title">${t('chronicle.captureThought')}</h3>
        </div>
        <div class="chronicle-capture-content">
          <div class="chronicle-capture-prompt" id="capture-prompt">
            ${t('chronicle.capturePlaceholder')}
          </div>
          <textarea
            class="chronicle-capture-textarea"
            id="capture-textarea"
            placeholder="${t('chronicle.captureTextPlaceholder')}"
          ></textarea>
        </div>
        <div class="chronicle-capture-footer">
          <div class="chronicle-capture-options">
            <button class="chronicle-voice-btn" id="switch-to-voice">
              ${ICONS.mic}
              ${t('chronicle.switchToVoice')}
            </button>
          </div>
          <button class="chronicle-save-btn" id="save-entry" disabled>
            ${t('chronicle.saveEntry')}
          </button>
        </div>
      </div>
      
      <!-- Converse Panel (slides in) -->
      <div class="chronicle-converse-panel" id="chronicle-converse-panel">
        <div class="chronicle-converse-header">
          <button class="chronicle-back-btn" id="converse-back" aria-label="${t('chronicle.backButton')}">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>
          </button>
          <div class="chronicle-converse-identity">
            <div class="chronicle-converse-avatar">
              ${ICONS.user}
            </div>
            <div class="chronicle-converse-info">
              <h3>${t('chronicle.yourPastSelf')}</h3>
              <p>${t('chronicle.pastSelfDescription')}</p>
            </div>
          </div>
        </div>
        <div class="chronicle-converse-messages" id="converse-messages">
          <!-- Messages rendered dynamically -->
        </div>
        <div class="chronicle-converse-footer">
          <div class="chronicle-chat-input-row">
            <textarea
              class="chronicle-chat-input"
              id="converse-input"
              placeholder="${t('chronicle.conversationPlaceholder')}"
              rows="1"
            ></textarea>
            <button class="chronicle-chat-send" id="converse-send" aria-label="${t('accessibility.sendMessage')}">
              ${ICONS.send}
            </button>
          </div>
          <p class="chronicle-chat-hint">${t('chronicle.conversationHint')}</p>
        </div>
      </div>
    </div>
  `;
}

export function buildChronicleLoadErrorHtml(loadError: entriesUi.LoadError): string {
  const retry = `<button class="chronicle-action-card" id="chronicle-retry">${t('common.retry')}</button>`;
  return `<div class="chronicle-empty" role="alert">
      <p class="chronicle-empty-description">${entriesUi.loadErrorCopy(loadError)}</p>
      ${loadError === 'signedOut' ? '' : retry}</div>`;
}

export function buildChronicleEmptyHtml(greeting: string): string {
  return `
    <div class="chronicle-empty">
      <div class="chronicle-empty-icon">${ICONS.book}</div>
      <h3 class="chronicle-empty-title">${greeting}</h3>
      <p class="chronicle-empty-description">${t('chronicle.emptyHowItFills')}</p>
    </div>

    <!-- Action Cards -->
    <div class="chronicle-actions">
      <button class="chronicle-action-card" id="action-capture">
        <div class="chronicle-action-icon">${ICONS.pen}</div>
        <h3 class="chronicle-action-title">${t('chronicle.captureActionTitle')}</h3>
        <p class="chronicle-action-description">${t('chronicle.captureActionDescription')}</p>
      </button>
    </div>

    <!-- Tips -->
    <section class="chronicle-section">
      <div class="chronicle-section-header">
        <span class="chronicle-section-icon">${ICONS.sparkles}</span>
        <h3 class="chronicle-section-title">${t('chronicle.twoPathsOneStory')}</h3>
      </div>
      <div class="chronicle-insights-grid">
        <div class="chronicle-insight-card">
          <div class="chronicle-insight-icon">${ICONS.pen}</div>
          <h4 class="chronicle-insight-title">${t('chronicle.textCapturesReflection')}</h4>
          <p class="chronicle-insight-description">${t('chronicle.textCapturesDescription')}</p>
        </div>
        <div class="chronicle-insight-card">
          <div class="chronicle-insight-icon">${ICONS.mic}</div>
          <h4 class="chronicle-insight-title">${t('chronicle.voiceCapturesEmotion')}</h4>
          <p class="chronicle-insight-description">${t('chronicle.voiceCapturesDescription')}</p>
        </div>
      </div>
    </section>
  `;
}

export function renderInsightCard(insight: JournalInsight): string {
  const { title, text } = entriesUi.insightCopy(insight);
  return `
    <div class="chronicle-insight-card">
      <div class="chronicle-insight-icon">${ICONS[insight.icon as keyof typeof ICONS] ?? ICONS.sparkles}</div>
      <h4 class="chronicle-insight-title">${title}</h4>
      <p class="chronicle-insight-description">${text}</p>
    </div>
  `;
}

export function buildChronicleReadyHtml(insights: JournalInsight[]): string {
  return `
    <!-- Action Cards -->
    <div class="chronicle-actions">
      <button class="chronicle-action-card" id="action-capture">
        <div class="chronicle-action-icon">${ICONS.pen}</div>
        <h3 class="chronicle-action-title">${t('chronicle.captureActionTitle')}</h3>
        <p class="chronicle-action-description">${t('chronicle.captureActionDescription')}</p>
      </button>
      <button class="chronicle-action-card" id="action-converse">
        <div class="chronicle-action-icon">${ICONS.messageCircle}</div>
        <h3 class="chronicle-action-title">${t('chronicle.talkToPastSelf')}</h3>
        <p class="chronicle-action-description">${t('chronicle.talkToPastSelfDescription')}</p>
      </button>
    </div>

    <!-- Insights Section -->
    ${insights.length > 0 ? `
      <section class="chronicle-section">
        <div class="chronicle-section-header">
          <span class="chronicle-section-icon">${ICONS.sparkles}</span>
          <h3 class="chronicle-section-title">${t('chronicle.patternsINotice')}</h3>
        </div>
        <div class="chronicle-insights-grid">
          ${insights.map((insight) => renderInsightCard(insight)).join('')}
        </div>
      </section>
    ` : `<p class="chronicle-empty-description chronicle-no-patterns">${t('chronicle.noPatternsYet')}</p>`}
    <div id="chronicle-entries"></div>
  `;
}

export function buildChatMessagesHtml(messages: ChatMessage[], isThinking: boolean): string {
  let html = messages
    .map(
      (msg) => `<div class="chronicle-chat-message ${msg.role}">${escapeHtml(msg.content)}</div>`
    )
    .join('');

  if (isThinking) {
    html += `
      <div class="chronicle-chat-message thinking past-self">
        <div class="thinking-dots">
          <span></span><span></span><span></span>
        </div>
      </div>
    `;
  }
  return html;
}
