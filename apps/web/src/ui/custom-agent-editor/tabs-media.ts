/**
 * Custom Agent Editor Voice & Memories Tab Renderers
 *
 * Pure HTML builders for the Voice Library and Memories tabs.
 *
 * @module custom-agent-editor/tabs-media
 */

import { t } from '../../i18n/index.js';
import { type CustomAgent, getVoiceLibrary } from '../../services/custom-agent.service.js';
import { escapeHtml } from '../ferni-care/escape-html.js';
import {
  ensureVoiceLibrary,
  voiceAvatarSvg,
  voiceLibraryStatusHtml,
  voiceMetaLabel,
} from '../voice-library-picker.js';
import { renderSlider } from './tabs-render.js';

export function renderVoiceTab(agent: CustomAgent, onVoiceLibraryLoaded: () => void): string {
  const voice = agent.voice;
  const voices = getVoiceLibrary();
  ensureVoiceLibrary(onVoiceLibraryLoaded);
  return `
    <div class="editor-tab-content">
      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.currentVoice')}</h3>
        <div class="editor-voice-current">
          <div class="voice-status voice-status--${voice.status}">
            <span class="voice-status-dot"></span>
            ${
              voice.status === 'ready'
                ? 'Voice Ready'
                : voice.status === 'processing'
                  ? 'Processing...'
                  : voice.status === 'failed'
                    ? 'Failed'
                    : 'Not Set'
            }
          </div>
          <p class="voice-type">${
            voice.type === 'cloned'
              ? 'Cloned Voice'
              : voice.type === 'selected'
                ? 'Library Voice'
                : 'Default'
          }</p>
        </div>
      </div>

      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.voiceLibrary')}</h3>
        <p class="editor-hint">${t('customAgentEditor.voiceLibraryHint')}</p>
        ${
          voiceLibraryStatusHtml() ??
          `<div class="editor-voice-grid">
          ${voices
            .map(
              (v) => `
            <button 
              class="editor-voice-card ${voice.voiceId === v.id ? 'editor-voice-card--selected' : ''}"
              data-voice-id="${escapeHtml(v.id)}"
            >
              <div class="voice-avatar">${voiceAvatarSvg(20)}</div>
              <div class="voice-info">
                <span class="voice-name">${escapeHtml(v.name)}</span>
                <span class="voice-desc">${escapeHtml(voiceMetaLabel(v))} · ${escapeHtml(v.description)}</span>
              </div>
            </button>
          `
            )
            .join('')}
        </div>`
        }
      </div>

      <div class="editor-section">
        <h3 class="editor-section-title">${t('customAgentEditor.voiceSettings')}</h3>
        ${renderSlider('speed', 'Speed', (voice.settings.speed - 0.5) / 1, 'Slower', 'Faster')}
        ${renderSlider('stability', 'Stability', voice.settings.stability, 'Variable', 'Stable')}
      </div>
    </div>
  `;
}

export function renderMemoriesTab(agent: CustomAgent): string {
  const memories = agent.memories;
  const allMemories = [
    ...memories.stories.map((m) => ({ ...m, category: 'stories' as const })),
    ...memories.wisdom.map((m) => ({ ...m, category: 'wisdom' as const })),
    ...memories.sharedMoments.map((m) => ({ ...m, category: 'sharedMoments' as const })),
    ...(memories.journalEntries || []).map((m) => ({ ...m, category: 'journalEntries' as const })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return `
    <div class="editor-tab-content">
      <div class="editor-section">
        <div class="editor-section-header">
          <h3 class="editor-section-title">Memories (${allMemories.length})</h3>
          <button class="editor-add-btn" data-action="add-memory">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            ${t('customAgentEditor.addMemory')}
          </button>
        </div>

        ${
          allMemories.length === 0
            ? `
          <div class="editor-empty">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" opacity="0.4">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
            </svg>
            <p>${t('customAgentEditor.noMemoriesYet')}</p>
            <p class="editor-empty-hint">${t('customAgentEditor.noMemoriesHint')}</p>
          </div>
        `
            : `
          <div class="editor-memories-list">
            ${allMemories
              .map(
                (memory) => `
              <div class="editor-memory-item" data-memory-id="${memory.id}" data-category="${memory.category}">
                <span class="memory-type-badge memory-type-badge--${memory.category}">${memory.type}</span>
                <div class="memory-content">
                  <span class="memory-title">${memory.title || memory.phrase || memory.content.substring(0, 40)}...</span>
                  <span class="memory-date">${new Date(memory.createdAt).toLocaleDateString()}</span>
                </div>
                <button class="memory-delete-btn" data-delete-memory="${memory.id}" data-category="${memory.category}" aria-label="${t('accessibility.deleteMemory')}">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
            `
              )
              .join('')}
          </div>
        `
        }
      </div>
    </div>
  `;
}
