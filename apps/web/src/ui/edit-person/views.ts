/**
 * View templates for Edit Person Details UI
 *
 * @module ui/edit-person/views
 */

import { t } from '../../i18n/index.js';
import { getRelationshipTypes, ICONS } from './icons.js';
import type { EditPersonState } from './types.js';

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderBasicTab(state: EditPersonState): string {
  const relationshipTypes = getRelationshipTypes();

  return `
    <!-- Name -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.nameLabel')}</label>
      <input type="text" class="ep-input" id="ep-name" value="${escapeHtml(state.name)}" />
    </div>
    
    <!-- Relationship Type -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.relationshipLabel')}</label>
      <div class="ep-relationships">
        ${relationshipTypes.map(rel => `
          <button class="ep-relationship ${state.relationship === rel.id ? 'selected' : ''}" data-relationship="${rel.id}">
            <span class="ep-relationship-icon">${rel.icon}</span>
            <span class="ep-relationship-label">${rel.label}</span>
          </button>
        `).join('')}
      </div>
    </div>
    
    <!-- Contact Info -->
    <div class="ep-section">
      <div class="ep-row">
        <div class="ep-field">
          <label class="ep-label">${t('editPerson.emailLabel')}</label>
          <input type="email" class="ep-input" id="ep-email" placeholder="${t('placeholders.emailExample')}" value="${escapeHtml(state.email)}" />
        </div>
        <div class="ep-field">
          <label class="ep-label">${t('editPerson.phoneLabel')}</label>
          <input type="tel" class="ep-input" id="ep-phone" placeholder="${t('placeholders.phoneExample')}" value="${escapeHtml(state.phone)}" />
        </div>
      </div>
    </div>
    
    <!-- How We Met -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.howMetLabel')}</label>
      <input type="text" class="ep-input" id="ep-how-met" placeholder="${t('editPerson.howMetPlaceholder')}" value="${escapeHtml(state.howWeMet)}" />
    </div>
    
    <!-- Danger Zone -->
    <div class="ep-danger-zone">
      <button class="ep-danger-btn" id="ep-delete-btn">
        ${ICONS.trash} ${t('editPerson.removeFromPeople')}
      </button>
      ${state.showDeleteConfirm ? `
        <div class="ep-delete-confirm">
          <div class="ep-delete-confirm-title">${ICONS.alertTriangle} ${t('editPerson.areYouSure')}</div>
          <p class="ep-delete-confirm-text">${t('editPerson.deleteConfirmText', { name: escapeHtml(state.name) })}</p>
          <div class="ep-delete-confirm-actions" role="button" tabindex="0">
            <button aria-label="${t('common.cancel')}" class="ep-delete-confirm-btn ep-delete-confirm-cancel" id="ep-delete-cancel">${t('common.cancel')}</button>
            <button aria-label="${t('editPerson.remove')}" class="ep-delete-confirm-btn ep-delete-confirm-delete" id="ep-delete-confirm">${t('editPerson.remove')}</button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function renderPreferencesTab(state: EditPersonState): string {
  return `
    <!-- Preferred Channel -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.preferredChannelLabel')}</label>
      <select class="ep-select" id="ep-channel">
        <option value="" ${!state.preferredChannel ? 'selected' : ''}>${t('editPerson.noPreference')}</option>
        <option value="call" ${state.preferredChannel === 'call' ? 'selected' : ''}>${t('editPerson.phoneCall')}</option>
        <option value="text" ${state.preferredChannel === 'text' ? 'selected' : ''}>${t('editPerson.textMessage')}</option>
        <option value="email" ${state.preferredChannel === 'email' ? 'selected' : ''}>${t('editPerson.email')}</option>
        <option value="in_person" ${state.preferredChannel === 'in_person' ? 'selected' : ''}>${t('editPerson.inPerson')}</option>
      </select>
    </div>
    
    <!-- Best Time to Reach -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.bestTimeLabel')}</label>
      <input type="text" class="ep-input" id="ep-best-time" placeholder="${t('editPerson.bestTimePlaceholder')}" value="${escapeHtml(state.bestTimeToReach)}" />
      <p class="ep-hint">${t('editPerson.bestTimeHint')}</p>
    </div>
  `;
}

function renderContextTab(state: EditPersonState): string {
  return `
    <!-- Interests -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.interestsLabel')}</label>
      <textarea class="ep-textarea" id="ep-interests" placeholder="${t('editPerson.interestsPlaceholder')}">${escapeHtml(state.interests)}</textarea>
      <p class="ep-hint">${t('editPerson.interestsHint')}</p>
    </div>
    
    <!-- Sensitive Topics -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.sensitiveLabel')}</label>
      <textarea class="ep-textarea" id="ep-sensitive" placeholder="${t('editPerson.sensitivePlaceholder')}">${escapeHtml(state.sensitiveTopics)}</textarea>
      <p class="ep-hint">${t('editPerson.sensitiveHint')}</p>
    </div>
    
    <!-- Notes -->
    <div class="ep-section">
      <label class="ep-label">${t('editPerson.notesLabel')}</label>
      <textarea class="ep-textarea" id="ep-notes" placeholder="${t('editPerson.notesPlaceholder')}">${escapeHtml(state.notes)}</textarea>
    </div>
  `;
}

function renderTabContent(state: EditPersonState): string {
  switch (state.activeTab) {
    case 'basic':
      return renderBasicTab(state);
    case 'preferences':
      return renderPreferencesTab(state);
    case 'context':
      return renderContextTab(state);
    default:
      return renderBasicTab(state);
  }
}

export function renderEditPersonModal(state: EditPersonState): string {
  return `
    <div class="ep-header">
      <div class="ep-header-row">
        <div>
          <div class="ep-eyebrow">${t('editPerson.eyebrow')}</div>
          <h2 class="ep-title">${escapeHtml(state.name || t('editPerson.defaultName'))}</h2>
        </div>
        <button class="ep-close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </div>
    </div>
    
    <div class="ep-tabs">
      <button aria-label="${t('editPerson.tabs.basic')}" class="ep-tab ${state.activeTab === 'basic' ? 'active' : ''}" data-tab="basic">
        ${ICONS.user} ${t('editPerson.tabs.basic')}
      </button>
      <button aria-label="${t('editPerson.tabs.preferences')}" class="ep-tab ${state.activeTab === 'preferences' ? 'active' : ''}" data-tab="preferences">
        ${ICONS.settings} ${t('editPerson.tabs.preferences')}
      </button>
      <button aria-label="${t('editPerson.tabs.context')}" class="ep-tab ${state.activeTab === 'context' ? 'active' : ''}" data-tab="context">
        ${ICONS.brain} ${t('editPerson.tabs.context')}
      </button>
    </div>
    
    <div class="ep-content">
      ${renderTabContent(state)}
    </div>
    
    <div class="ep-footer">
      <button aria-label="${t('common.cancel')}" class="ep-btn ep-btn-secondary" id="ep-cancel">${t('common.cancel')}</button>
      <button class="ep-btn ep-btn-primary" id="ep-save" ${state.isSubmitting ? 'disabled' : ''}>
        ${state.isSubmitting ? t('editPerson.saving') : t('editPerson.saveChanges')}
      </button>
    </div>
  `;
}
