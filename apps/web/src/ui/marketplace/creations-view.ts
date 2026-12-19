/**
 * Marketplace Creations Tab HTML Renderers
 *
 * Pure HTML templates for the "My Creations" tab and custom agent cards.
 *
 * @module marketplace/creations-view
 */

import { isLegacySharingOn } from '../../config/legacy-sharing-flag.js';
import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import type { CustomAgent } from '../../services/custom-agent.service.js';
import { renderRecordVoiceButton, voiceCopyKey } from '../voice-clone-entry.js';

const STATUS_KEYS: Record<string, string> = {
  active: 'customAgentEditor.statusActive',
  paused: 'customAgentEditor.statusPaused',
  draft: 'customAgentEditor.statusDraft',
};

const ARROW_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>`;

/** Get type-specific action buttons for a custom agent card. */
export function getAgentTypeButtons(agent: CustomAgent): string {
  const icons = {
    profile: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>`,
    journal: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
    talk: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
    stories: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
    teachings: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 3 4 8 5-5 5 15H2L8 3z"/><path d="m5 21 5-10"/></svg>`,
    character: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><line x1="16" x2="2" y1="8" y2="22"/></svg>`,
    tasks: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg>`,
  };

  switch (agent.type) {
    case 'twin':
      return `
        <button class="custom-agent-action custom-agent-action--profile" data-action="open-profile" data-agent-id="${agent.id}">
          ${icons.profile}
          ${t('marketplace.actions.profile')}
        </button>
        <button class="custom-agent-action custom-agent-action--journal" data-action="open-journal" data-agent-id="${agent.id}">
          ${icons.journal}
          ${t('marketplace.actions.journal')}
        </button>
        <button class="custom-agent-action custom-agent-action--talk" data-action="talk-to-twin" data-agent-id="${agent.id}">
          ${icons.talk}
          ${t('marketplace.actions.talk')}
        </button>
      `;

    case 'legacy':
      return `
        <button class="custom-agent-action custom-agent-action--stories" data-action="open-stories" data-agent-id="${agent.id}">
          ${icons.stories}
          ${t('marketplace.actions.stories')}
        </button>
        ${renderRecordVoiceButton(agent.id)}
        ${
          isLegacySharingOn()
            ? `<button class="custom-agent-action custom-agent-action--share" data-action="share-legacy" data-agent-id="${agent.id}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          ${t('marketplace.actions.share')}
        </button>`
            : ''
        }
        <button class="custom-agent-action custom-agent-action--talk" data-action="talk-to-legacy" data-agent-id="${agent.id}">
          ${icons.talk}
          ${t('marketplace.actions.talk')}
        </button>
      `;

    case 'mentor':
      return `
        <button class="custom-agent-action custom-agent-action--teachings" data-action="open-teachings" data-agent-id="${agent.id}">
          ${icons.teachings}
          ${t('marketplace.actions.teachings')}
        </button>
        <button class="custom-agent-action custom-agent-action--coaching" data-action="start-coaching" data-agent-id="${agent.id}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          ${t('marketplace.actions.coachMe')}
        </button>
      `;

    case 'fictional':
      return `
        <button class="custom-agent-action custom-agent-action--character" data-action="open-character" data-agent-id="${agent.id}">
          ${icons.character}
          ${t('marketplace.actions.character')}
        </button>
        <button class="custom-agent-action custom-agent-action--roleplay" data-action="start-roleplay" data-agent-id="${agent.id}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>
          ${t('marketplace.actions.roleplay')}
        </button>
      `;

    case 'professional':
      return `
        <button class="custom-agent-action custom-agent-action--tasks" data-action="open-tasks" data-agent-id="${agent.id}">
          ${icons.tasks}
          ${t('marketplace.actions.tasks')}
        </button>
        <button class="custom-agent-action custom-agent-action--work" data-action="start-task-mode" data-agent-id="${agent.id}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
          ${t('marketplace.actions.workMode')}
        </button>
      `;

    default:
      return `
        <button class="custom-agent-action custom-agent-action--talk" data-action="talk-to-agent" data-agent-id="${agent.id}">
          ${icons.talk}
          ${t('marketplace.actions.talk')}
        </button>
      `;
  }
}

/** Render a single custom agent card. */
export function renderCustomAgentCard(agent: CustomAgent): string {
  const statusClass =
    agent.status === 'active'
      ? 'status--active'
      : agent.status === 'paused'
        ? 'status--paused'
        : 'status--draft';
  const typeLabel = t(`agent.type.${agent.type}`, t('marketplace.creations.custom'));
  const statusLabel = t(STATUS_KEYS[agent.status] ?? STATUS_KEYS.draft!);

  const initials = (agent.displayName || agent.name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const primaryColor = agent.colors?.primary || 'var(--persona-primary)';
  const gradient =
    agent.colors?.gradient || `linear-gradient(135deg, ${primaryColor}, ${primaryColor})`;

  return `
    <article class="custom-agent-card" data-agent-id="${agent.id}">
      <div class="custom-agent-header">
        <div class="custom-agent-avatar" style="background: ${gradient};">
          ${agent.icon || initials}
        </div>
        <div class="custom-agent-meta">
          <h3 class="custom-agent-name">${agent.displayName || agent.name}</h3>
          <span class="custom-agent-type">${typeLabel}</span>
        </div>
        <span class="custom-agent-status ${statusClass}">${statusLabel}</span>
      </div>
      <p class="custom-agent-description">${agent.description}</p>
      <div class="custom-agent-stats">
        <span class="custom-agent-stat">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
            <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
          </svg>
          ${t(agent.voice?.status === 'ready' ? 'marketplace.customAgent.voiceReady' : agent.voice?.type === 'cloned' ? 'marketplace.customAgent.voicePending' : 'marketplace.customAgent.noVoice')}
        </span>
        <span class="custom-agent-stat">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
          </svg>
          ${tp('marketplace.customAgent.memories', (agent.memories?.stories?.length || 0) + (agent.memories?.wisdom?.length || 0))}
        </span>
      </div>
      <footer class="custom-agent-footer">
        ${getAgentTypeButtons(agent)}
        <button class="custom-agent-action custom-agent-action--edit" data-agent-id="${agent.id}">
          ${t('marketplace.actions.edit')}
        </button>
        <button class="custom-agent-action custom-agent-action--delete" data-action="delete-agent" data-agent-id="${agent.id}" aria-label="${t('marketplace.customAgent.deleteAria', { name: agent.name })}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
      </footer>
    </article>
  `;
}

function buildCreationsEmptyHtml(): string {
  return `
    <div class="creations-empty">
      <div class="creations-empty-illustration">
        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" opacity="0.4">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M8 12h8"></path>
          <path d="M12 8v8"></path>
        </svg>
      </div>
      <h4 class="creations-empty-title">${t('marketplace.creations.empty')}</h4>
      <p class="creations-empty-hint">${t(voiceCopyKey('marketplace.creations.emptyHint'))}</p>
      <button class="creations-empty-btn" data-action="create-agent">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="12" y1="5" x2="12" y2="19"></line>
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
        ${t('marketplace.creations.createFirst')}
      </button>
    </div>

    <div class="creations-types-preview">
      <h4 class="creations-types-title">${t('marketplace.creations.whatYouCan')}</h4>
      <div class="creations-types-grid">
        <button type="button" class="creation-type-card" data-action="create-type" data-type="legacy" aria-label="${t('marketplace.creations.createLegacyAria')}">
          <span class="creation-type-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2c.5 3.5 2 5.5 3.5 7 1.5 1.5 3.5 2.5 5.5 3-2 .5-4 1.5-5.5 3-1.5 1.5-3 3.5-3.5 7-.5-3.5-2-5.5-3.5-7-1.5-1.5-3.5-2.5-5.5-3 2-.5 4-1.5 5.5-3 1.5-1.5 3-3.5 3.5-7z"/>
            </svg>
          </span>
          <h5 class="creation-type-name">${t('marketplace.creations.legacy')}</h5>
          <p class="creation-type-desc">${t(voiceCopyKey('marketplace.creations.legacyDesc'))}</p>
          <span class="creation-type-cta">${t('marketplace.creations.startCreating')} ${ARROW_ICON}</span>
        </button>
        <button type="button" class="creation-type-card" data-action="create-type" data-type="mentor" aria-label="${t('marketplace.creations.createMentorAria')}">
          <span class="creation-type-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 22c4-3 8-6 8-11a8 8 0 0 0-16 0c0 5 4 8 8 11z"/>
              <circle cx="12" cy="11" r="3"/>
            </svg>
          </span>
          <h5 class="creation-type-name">${t('marketplace.creations.mentor')}</h5>
          <p class="creation-type-desc">${t('marketplace.creations.mentorDesc')}</p>
          <span class="creation-type-cta">${t('marketplace.creations.startCreating')} ${ARROW_ICON}</span>
        </button>
        <button type="button" class="creation-type-card" data-action="create-type" data-type="twin" aria-label="${t('marketplace.creations.createTwinAria')}">
          <span class="creation-type-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <circle cx="12" cy="10" r="3"/>
              <path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662"/>
            </svg>
          </span>
          <h5 class="creation-type-name">${t('marketplace.creations.twin')}</h5>
          <p class="creation-type-desc">${t('marketplace.creations.twinDesc')}</p>
          <span class="creation-type-cta">${t('marketplace.creations.startCreating')} ${ARROW_ICON}</span>
        </button>
        <button type="button" class="creation-type-card" data-action="create-type" data-type="fictional" aria-label="${t('marketplace.creations.createCustomAria')}">
          <span class="creation-type-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>
            </svg>
          </span>
          <h5 class="creation-type-name">${t('marketplace.creations.custom')}</h5>
          <p class="creation-type-desc">${t('marketplace.creations.customDesc')}</p>
          <span class="creation-type-cta">${t('marketplace.creations.startCreating')} ${ARROW_ICON}</span>
        </button>
      </div>
    </div>
  `;
}

/** Build the complete HTML for the Creations tab. */
export function buildCreationsHtml(customAgents: CustomAgent[]): string {
  return `
    <section class="creations-section">
      <div class="creations-header">
        <div class="creations-header-content">
          <h3 class="creations-title">${t('marketplace.creations.title')}</h3>
          <p class="creations-subtitle">${t('marketplace.creations.subtitle')}</p>
        </div>
        <button class="creations-create-btn" data-action="create-agent">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          ${t('marketplace.creations.create')}
        </button>
      </div>

      ${
        customAgents.length === 0
          ? buildCreationsEmptyHtml()
          : `
        <div class="creations-grid">
          ${customAgents.map((agent) => renderCustomAgentCard(agent)).join('')}
        </div>
      `
      }
    </section>
  `;
}
