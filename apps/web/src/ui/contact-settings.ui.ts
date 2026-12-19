/**
 * Contact Settings UI
 *
 * Thin facade orchestrating modal lifecycle and state for proactive outreach
 * contact preferences, delegating rendering, API flows, icons, time helpers,
 * and verbatim styles to ./contact-settings/.
 *
 * @module ui/contact-settings
 */

import { DURATION } from '../config/animation-constants.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import type { ContactSettingsState } from './contact-settings-types.js';
import { loadContactSettingsInfo, saveContactSettings } from './contact-settings/api-handlers.js';
import { bindContactModalEvents, buildContactModalHtml } from './contact-settings/render-modal.js';
import { getContactSettingsBaseStyles } from './contact-settings/styles-base.js';
import { getContactSettingsControlsStyles } from './contact-settings/styles-controls.js';
import type { ContactSettingsCssTokens } from './contact-settings/types.js';

export type { ContactSettingsState } from './contact-settings-types.js';

const log = createLogger('ContactSettingsUI');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const CONTACT_SETTINGS_CSS_TOKENS: ContactSettingsCssTokens = {
  backdrop: 'var(--color-utility-backdrop, rgba(44, 37, 32, 0.75))',
  bgElevated: 'var(--color-bg-elevated, #FFFDFB)',
  borderSubtle: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  shadowXl: 'var(--shadow-xl, 0 16px 48px rgba(44, 37, 32, 0.2))',
  ferni: 'var(--color-ferni, #4a6741)',
  ferniDark: 'var(--color-ferni-dark, #3d5a35)',
  textMuted: 'var(--color-text-muted, #9B8B7F)',
  textPrimary: 'var(--color-text-primary, #2C2520)',
  focusRingShadow: '0 0 0 3px rgba(74, 103, 65, 0.2)',
  fernTint10: 'rgba(74, 103, 65, 0.1)',
  fernFocusOutline: '3px solid rgba(74, 103, 65, 0.5)',
  fernTint05: 'rgba(74, 103, 65, 0.05)',
  fernBorder15: 'rgba(74, 103, 65, 0.15)',
  errorBg: 'rgba(180, 60, 60, 0.1)',
  errorColor: 'var(--color-error, #b43c3c)',
  knobShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
  dur200: '0.2s',
  easeSpring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  fontInherit: 'font-family: inherit;',
  fs075: '0.75rem',
  fs0875: '0.875rem',
  fs1: '1rem',
  fs125: '1.25rem',
};

const freshState = (): ContactSettingsState => ({
  isOpen: false,
  isLoading: false,
  isSaving: false,
  isVerifying: false,
  verificationCode: '',
  pendingPhone: '',
  contactInfo: {},
  drafts: {},
  phoneInvalid: false,
  channels: [],
});

let state: ContactSettingsState = freshState();
let modalContainer: HTMLElement | null = null;

function injectStyles(): void {
  if (document.getElementById('contact-settings-styles')) return;

  const style = document.createElement('style');
  style.id = 'contact-settings-styles';
  style.textContent =
    getContactSettingsBaseStyles(CONTACT_SETTINGS_CSS_TOKENS) +
    getContactSettingsControlsStyles(CONTACT_SETTINGS_CSS_TOKENS);
  document.head.appendChild(style);
}

function handleEscape(e: KeyboardEvent): void {
  if (e.key === 'Escape' && state.isOpen) {
    close();
  }
}

function handleSave(): Promise<void> {
  return saveContactSettings(() => state, render);
}

function render(): void {
  if (!modalContainer) return;

  const modal = modalContainer.querySelector('.contact-settings-modal');
  if (!modal) return;
  const focusedId = modal.contains(document.activeElement) ? document.activeElement?.id : undefined;

  modal.innerHTML = buildContactModalHtml(state);

  bindContactModalEvents(modalContainer, state, {
    render,
    onClose: close,
    onSave: handleSave,
    onEscape: handleEscape,
  });

  if (focusedId) modal.querySelector<HTMLElement>(`#${focusedId}`)?.focus({ preventScroll: true }); // re-render replaced it
}

/**
 * Open the contact settings modal
 */
export async function openContactSettings(): Promise<void> {
  if (state.isOpen) return;

  injectStyles();

  // Create modal container
  modalContainer = document.createElement('div');
  modalContainer.className = 'contact-settings-overlay';
  modalContainer.innerHTML = `
    <div class="contact-settings-backdrop"></div>
    <div class="contact-settings-modal" role="dialog" aria-modal="true" aria-labelledby="contact-settings-title">
    </div>
  `;

  document.body.appendChild(modalContainer);
  state.isOpen = true;
  render(); // usable right away; the load fills in only what the user hasn't typed
  // Start on the first field with a mouse and keyboard; on touch that would throw up the keyboard
  if (window.matchMedia?.('(pointer: fine)').matches) {
    modalContainer.querySelector<HTMLElement>('#phone-input:not([disabled])')?.focus();
  }

  // Animate in
  requestAnimationFrame(() => {
    modalContainer?.classList.add('open');
  });

  await loadContactSettingsInfo(() => state, render);
  log.info('Opened contact settings');
}

/**
 * Close the contact settings modal
 */
export function close(): void {
  if (!state.isOpen || !modalContainer) return;

  modalContainer.classList.remove('open');
  document.removeEventListener('keydown', handleEscape);

  trackedTimeout(() => {
    modalContainer?.remove();
    modalContainer = null;
  }, DURATION.NORMAL);

  // Reset state
  state = freshState();

  log.info('Closed contact settings');
}

/**
 * Check if contact info is complete
 */
export function hasContactInfo(): boolean {
  return !!(state.contactInfo.phone || state.contactInfo.email);
}

// Export for settings menu
export const contactSettings = {
  open: openContactSettings,
  close,
  hasContactInfo,
};
