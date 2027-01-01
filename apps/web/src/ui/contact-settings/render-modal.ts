/**
 * Modal HTML builder and DOM event binding for Contact Settings UI.
 *
 * @module ui/contact-settings/render-modal
 */

import { t } from '../../i18n/index.js';
import { bindGmailSendActions, gmailSendHtml } from '../contact-settings-gmail.js';
import {
  bindPhoneActions,
  bindPhoneInput,
  escapeAttr,
  field,
  phoneActionsHtml,
  phoneStatus,
} from '../contact-settings-phone.js';
import { bindReachSwitch, reachSwitchHtml } from '../contact-settings-reach.js';
import type { ContactSettingsState } from '../contact-settings-types.js';
import { escapeHtml } from '../engagement-components.js';
import { CONTACT_SETTINGS_ICONS as ICONS } from './icons.js';
import { formatTimezone, generateTimeOptions } from './time-helpers.js';

export function buildContactModalHtml(state: ContactSettingsState): string {
  const quietOff = state.quiet === 'loaded' ? '' : 'disabled'; // never edit a window we couldn't read

  return `
    <button class="contact-settings-close" aria-label="${t('common.close')}">
      ${ICONS.close}
    </button>
    
    <div class="contact-settings-header">
      <div class="contact-settings-icon">
        ${ICONS.heart}
      </div>
      <p class="contact-settings-eyebrow">${t('contactSettings.eyebrow', 'Stay Connected')}</p>
      <h2 class="contact-settings-title" id="contact-settings-title">${t('contactSettings.title', 'How can I reach you?')}</h2>
      <p class="contact-settings-subtitle">
        ${t('contactSettings.subtitle', "Share your contact info so I can check in, celebrate wins, and be there when you need me.")}
      </p>
    </div>
    <div class="contact-settings-content">
      ${state.error ? `<div class="contact-settings-error">${state.error}</div>` : ''}
      ${state.success ? `<div class="contact-settings-success">${ICONS.check} ${state.success}</div>` : ''}
      <form class="contact-settings-form" id="contact-form">
        <div class="contact-settings-field">
          <label class="contact-settings-label">
            ${ICONS.phone}
            ${t('contactSettings.phoneLabel', 'Text or call me')}
          </label>
          <div class="contact-settings-input-wrapper">
            <input 
              type="tel" 
              class="contact-settings-input" 
              id="phone-input"
              placeholder="${t('placeholders.phoneExample')}"
              value="${escapeAttr(field(state, 'phone'))}"
              ${state.isVerifying ? 'disabled' : ''}
            />
            <span class="contact-settings-verified" id="phone-verified-badge" ${phoneStatus(state).verified ? '' : 'hidden'}>
              ${ICONS.check} ${t('contactSettings.verified', 'Verified')}
            </span>
          </div>
          <div id="phone-actions">${phoneActionsHtml(state)}</div>
        </div>
        <div class="contact-settings-field">
          <label class="contact-settings-label">
            ${ICONS.email}
            ${t('contactSettings.emailLabel', 'Send me updates')}
          </label>
          <div class="contact-settings-input-wrapper">
            <input 
              type="email" 
              class="contact-settings-input" 
              id="email-input"
              placeholder="${t('placeholders.emailExample')}"
              value="${escapeAttr(field(state, 'email'))}"
            />
            ${state.contactInfo.emailVerified ? `
              <span class="contact-settings-verified">
                ${ICONS.check} ${t('contactSettings.verified', 'Verified')}
              </span>
            ` : ''}
          </div>
        </div>
        <div class="contact-settings-field">
          <label class="contact-settings-label">
            ${t('contactSettings.nameLabel', 'What should I call you?')}
          </label>
          <input 
            type="text" 
            class="contact-settings-input" 
            id="name-input"
            placeholder="${t('placeholders.displayName')}"
            value="${escapeAttr(field(state, 'preferredName'))}"
          />
        </div>
        
        <div class="contact-settings-privacy">
          <span class="contact-settings-privacy-icon">${ICONS.shield}</span>
          <p class="contact-settings-privacy-text">
            ${t('contactSettings.privacyNote', "I'll only use this for check-ins. Never spam, never sold.")}
          </p>
        </div>

        ${reachSwitchHtml(state)}
        ${gmailSendHtml(state)}
        <!-- Quiet Hours Section -->
        <div class="contact-settings-section">
          <div class="contact-settings-section-header">
            <div class="contact-settings-section-title">
              ${ICONS.moon}
              ${t('contactSettings.quietHours', 'Quiet Hours')}
            </div>
            <button 
              type="button" 
              class="contact-settings-toggle ${state.contactInfo.quietHoursEnabled !== false ? 'active' : ''}"
              id="quiet-hours-toggle"
              aria-pressed="${state.contactInfo.quietHoursEnabled !== false}"
              aria-label="${t('accessibility.toggleQuietHours')}"
              ${quietOff}
            >
              <span class="contact-settings-toggle-knob"></span>
            </button>
          </div>
          
          <div class="contact-settings-time-row ${!quietOff && state.contactInfo.quietHoursEnabled !== false ? 'enabled' : ''}" ${state.quiet !== 'loaded' ? 'hidden' : ''}>
            <span class="contact-settings-time-label">${t('contactSettings.dontCall', "Don't call")}</span>
            <select class="contact-settings-time-select" id="quiet-start" ${quietOff} aria-label="${t('accessibility.quietHoursStart', 'Quiet hours start time')}">
              ${generateTimeOptions(state.contactInfo.quietHoursStart || '22:00')}
            </select>
            <span class="contact-settings-time-label">${t('contactSettings.until', 'until')}</span>
            <select class="contact-settings-time-select" id="quiet-end" ${quietOff} aria-label="${t('accessibility.quietHoursEnd', 'Quiet hours end time')}">
              ${generateTimeOptions(state.contactInfo.quietHoursEnd || '08:00')}
            </select>
          </div>
          
          <p class="contact-settings-quiet-note" id="quiet-note" ${state.quiet === 'failed' ? 'role="status"' : ''} ${state.quiet === undefined ? 'hidden' : ''}>
            ${state.quiet === 'failed'
              ? t('contactSettings.quietUnavailable', "I couldn't load your quiet hours, so I've left them just as they were. Open this again to change them.")
              : t('contactSettings.quietNote', "I'll stay quiet during these hours. If something feels urgent, I might still reach out.")}
          </p>
          
          ${state.contactInfo.timezone ? `
            <div class="contact-settings-timezone">
              ${ICONS.globe}
              <span>${t('contactSettings.detectedTimezone', 'Your timezone')}: ${escapeHtml(formatTimezone(state.contactInfo.timezone))}</span>
            </div>
          ` : ''}
        </div>
      </form>
    </div>
    
    <div class="contact-settings-actions">
      <button class="contact-settings-btn contact-settings-btn--secondary" id="cancel-btn">
        ${t('common.maybeLater', 'Later')}
      </button>
      <button class="contact-settings-btn contact-settings-btn--primary" id="save-btn" ${state.isSaving ? 'disabled' : ''}>
        ${state.isSaving ? t('common.saving') : t('common.save', 'Save')}
      </button>
    </div>
  `;
}

export function bindContactModalEvents(
  modalContainer: HTMLElement,
  state: ContactSettingsState,
  handlers: {
    render: () => void;
    onClose: () => void;
    onSave: () => Promise<void>;
    onEscape: (e: KeyboardEvent) => void;
  }
): void {
  // Close button
  modalContainer.querySelector('.contact-settings-close')?.addEventListener('click', handlers.onClose);
  modalContainer.querySelector('#cancel-btn')?.addEventListener('click', handlers.onClose);

  // Backdrop close
  modalContainer.querySelector('.contact-settings-backdrop')?.addEventListener('click', handlers.onClose);

  // Save button
  modalContainer.querySelector('#save-btn')?.addEventListener('click', handlers.onSave);

  // Typed values live in state, so a re-render (load finishing, an error) never wipes them.
  bindPhoneInput(modalContainer, state, handlers.render);
  bindPhoneActions(modalContainer, state, handlers.render);
  bindReachSwitch(modalContainer, state);
  bindGmailSendActions(modalContainer, state, handlers.render);
  const email = modalContainer.querySelector<HTMLInputElement>('#email-input');
  email?.addEventListener('input', () => (state.drafts.email = email.value));
  const name = modalContainer.querySelector<HTMLInputElement>('#name-input');
  name?.addEventListener('input', () => (state.drafts.preferredName = name.value));

  // Quiet hours toggle
  const quietToggle = modalContainer.querySelector('#quiet-hours-toggle');
  quietToggle?.addEventListener('click', () => {
    const isEnabled = state.contactInfo.quietHoursEnabled !== false;
    state.contactInfo.quietHoursEnabled = !isEnabled;
    // Update toggle appearance
    quietToggle.classList.toggle('active', !isEnabled);
    quietToggle.setAttribute('aria-pressed', String(!isEnabled));
    // Update time row enabled state
    const timeRow = modalContainer.querySelector('.contact-settings-time-row');
    timeRow?.classList.toggle('enabled', !isEnabled);
  });

  // Quiet hours time selects
  const quietStart = modalContainer.querySelector('#quiet-start') as HTMLSelectElement;
  const quietEnd = modalContainer.querySelector('#quiet-end') as HTMLSelectElement;
  quietStart?.addEventListener('change', (e) => {
    state.contactInfo.quietHoursStart = (e.target as HTMLSelectElement).value;
    state.quietEdited = true;
  });
  quietEnd?.addEventListener('change', (e) => {
    state.contactInfo.quietHoursEnd = (e.target as HTMLSelectElement).value;
    state.quietEdited = true;
  });

  // Escape key
  document.addEventListener('keydown', handlers.onEscape);
}
