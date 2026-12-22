/**
 * Custom Agent Editor Modal Shell & Header
 *
 * Builds the editor modal DOM skeleton and updates header avatar, title,
 * subtitle, and status pill.
 *
 * @module custom-agent-editor/modal-shell
 */

import { t } from '../../i18n/index.js';
import type { CustomAgent } from '../../services/custom-agent.service.js';

export function buildEditorModalHtml(): string {
  return `
    <div class="editor-backdrop" data-action="close"></div>
    <div class="editor-container" role="dialog" aria-modal="true" aria-labelledby="editor-title">
      <header class="editor-header">
        <div class="editor-header-content">
          <div class="editor-avatar" id="editor-avatar"></div>
          <div class="editor-header-text">
            <h2 class="editor-title" id="editor-title">${t('customAgentEditor.title')}</h2>
            <span class="editor-subtitle" id="editor-subtitle"></span>
          </div>
        </div>
        <div class="editor-header-actions">
          <span class="editor-status" id="editor-status"></span>
          <button class="editor-close" data-action="close" aria-label="${t('accessibility.closeEditor')}">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
      </header>

      <nav class="editor-tabs" role="tablist">
        <button class="editor-tab active" data-tab="info" role="tab" aria-selected="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="16" x2="12" y2="12"/>
            <line x1="12" y1="8" x2="12.01" y2="8"/>
          </svg>
          ${t('customAgentEditor.tabInfo')}
        </button>
        <button class="editor-tab" data-tab="personality" role="tab" aria-selected="false">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <path d="M8 14s1.5 2 4 2 4-2 4-2"/>
            <line x1="9" y1="9" x2="9.01" y2="9"/>
            <line x1="15" y1="9" x2="15.01" y2="9"/>
          </svg>
          ${t('customAgentEditor.tabPersonality')}
        </button>
        <button class="editor-tab" data-tab="voice" role="tab" aria-selected="false">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
            <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
          </svg>
          ${t('customAgentEditor.tabVoice')}
        </button>
        <button class="editor-tab" data-tab="memories" role="tab" aria-selected="false">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>
            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
          </svg>
          ${t('customAgentEditor.tabMemories')}
        </button>
      </nav>

      <main class="editor-content" id="editor-content">
        <!-- Tab content renders here -->
      </main>

      <footer class="editor-footer">
        <button class="editor-btn editor-btn--danger" data-action="delete">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 6h18"/>
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
          </svg>
          ${t('customAgentEditor.deleteAgent')}
        </button>
        <div class="editor-footer-actions">
          <button class="editor-btn editor-btn--secondary" data-action="cancel">
            ${t('customAgentEditor.cancel')}
          </button>
          <button class="editor-btn editor-btn--primary" data-action="save" id="save-btn">
            ${t('customAgentEditor.saveChanges')}
          </button>
        </div>
      </footer>
    </div>
  `;
}

export function updateEditorHeader(modal: HTMLElement | null, agent: CustomAgent | null): void {
  if (!modal || !agent) return;

  const avatar = modal.querySelector('#editor-avatar') as HTMLElement;
  const title = modal.querySelector('#editor-title') as HTMLElement;
  const subtitle = modal.querySelector('#editor-subtitle') as HTMLElement;
  const status = modal.querySelector('#editor-status') as HTMLElement;

  const initials = (agent.displayName || agent.name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const primaryColor = agent.colors?.primary || 'var(--color-accent)';

  avatar.innerHTML = agent.icon || initials;
  avatar.style.background = `linear-gradient(135deg, ${primaryColor}, ${primaryColor})`;

  title.textContent = agent.displayName || agent.name;
  subtitle.textContent = t(`agent.type.${agent.type}`, agent.type);

  const statusClass =
    agent.status === 'active'
      ? 'status--active'
      : agent.status === 'paused'
        ? 'status--paused'
        : 'status--draft';
  status.className = `editor-status ${statusClass}`;
  status.textContent = agent.status;
}
