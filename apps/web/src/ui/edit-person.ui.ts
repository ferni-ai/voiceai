/**
 * Edit Person Details UI
 *
 * Thin facade orchestrating the Edit Person modal lifecycle, state, and
 * verbatim style tokens while delegating views, events, persistence, and
 * stylesheets to ./edit-person/.
 *
 * @module ui/edit-person
 */

import { createLogger } from '../utils/logger.js';
import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import {
  bindEditPersonEvents,
  deletePersonContact,
  savePersonChanges,
} from './edit-person/actions.js';
import { getEditPersonSectionStyles } from './edit-person/styles-sections.js';
import { getEditPersonShellStyles } from './edit-person/styles-shell.js';
import type {
  EditPersonCallbacks,
  EditPersonCssTokens,
  EditPersonOptions,
  EditPersonState,
  PersonData,
  RelationshipType,
} from './edit-person/types.js';
import { renderEditPersonModal } from './edit-person/views.js';

export type { EditPersonOptions, PersonData, RelationshipType };

const log = createLogger('EditPersonUI');

const EDIT_PERSON_CSS_TOKENS: EditPersonCssTokens = {
  backdropBg: `rgba(44, 37, 32, 0.75)`,
  modalBg: 'var(--color-bg-elevated, #FFFDFB)',
  modalBorder: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  modalShadow: `0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)`,
  border08: 'var(--color-border, rgba(44, 37, 32, 0.08))',
  border06: 'var(--color-border, rgba(44, 37, 32, 0.06))',
  border12: 'var(--color-border, rgba(44, 37, 32, 0.12))',
  border15: 'var(--color-border, rgba(44, 37, 32, 0.15))',
  textPrimary: 'var(--color-text-primary, #2C2520)',
  textMuted: 'var(--color-text-muted, #a89b8c)',
  textMutedHover: 'var(--color-text-muted, #352e28)',
  textSecondary: 'var(--color-text-secondary, #5a4a42)',
  bgTertiary06: 'var(--color-bg-tertiary, rgba(44, 37, 32, 0.06))',
  bgTertiary04: 'var(--color-bg-tertiary, rgba(44, 37, 32, 0.04))',
  bgElevated: 'var(--color-background-elevated, #FFFDFB)',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaSecondary: 'var(--persona-secondary, #3d5a35)',
  personaTint: 'var(--persona-tint, rgba(74, 103, 65, 0.08))',
  focusRingShadow: '0 0 0 3px var(--color-utility-focus-ring-subtle)',
  textareaFontRule: 'font-family: inherit;',
  errorColor: 'var(--color-semantic-error, #c44)',
  errorHoverBg: `#a33`,
};

let state: EditPersonState = {
  isOpen: false,
  person: null,
  name: '',
  relationship: 'friend',
  email: '',
  phone: '',
  howWeMet: '',
  notes: '',
  interests: '',
  sensitiveTopics: '',
  preferredChannel: '',
  bestTimeToReach: '',
  isSubmitting: false,
  activeTab: 'basic',
  showDeleteConfirm: false,
};

let modalContainer: HTMLElement | null = null;
let releaseEscape: (() => void) | null = null;
let callbacks: EditPersonCallbacks = {};

function injectStyles(): void {
  if (document.getElementById('edit-person-styles')) return;

  const style = document.createElement('style');
  style.id = 'edit-person-styles';
  style.textContent =
    getEditPersonShellStyles(EDIT_PERSON_CSS_TOKENS) +
    getEditPersonSectionStyles(EDIT_PERSON_CSS_TOKENS);
  document.head.appendChild(style);
}

function render(): void {
  if (!modalContainer) return;

  const modal = modalContainer.querySelector('.edit-person-modal');
  if (!modal) return;

  modal.innerHTML = renderEditPersonModal(state);

  bindEditPersonEvents(modalContainer, state, {
    render,
    close: closeEditPerson,
    onSave: () => savePersonChanges(state, callbacks, render, closeEditPerson),
    onDelete: () => deletePersonContact(state, callbacks, closeEditPerson),
    setReleaseEscape: (release) => {
      releaseEscape = release;
    },
  });
}

/**
 * Open the Edit Person modal
 */
export function openEditPerson(options: EditPersonOptions): void {
  closeEditPerson();

  injectStyles();

  const person = options.person;

  state = {
    isOpen: true,
    person,
    name: person.name || '',
    relationship: person.relationship || 'friend',
    email: person.email || '',
    phone: person.phone || '',
    howWeMet: person.howWeMet || '',
    notes: person.notes || '',
    interests: (person.interests || []).join(', '),
    sensitiveTopics: (person.sensitiveTopics || []).join(', '),
    preferredChannel: person.preferredChannel || '',
    bestTimeToReach: person.bestTimeToReach || '',
    isSubmitting: false,
    activeTab: options.initialTab ?? 'basic',
    showDeleteConfirm: false,
  };

  callbacks = {
    onSuccess: options.onSuccess,
    onClose: options.onClose,
    onDelete: options.onDelete,
  };

  modalContainer = document.createElement('div');
  modalContainer.className = 'edit-person-overlay';
  modalContainer.innerHTML = `
    <div class="edit-person-backdrop"></div>
    <div class="edit-person-modal" role="dialog" aria-modal="true" aria-label="${t('accessibility.editPerson')}">
    </div>
  `;
  document.body.appendChild(modalContainer);

  render();

  requestAnimationFrame(() => {
    modalContainer?.classList.add('open');
  });

  log.info({ contactId: person.contactId }, 'Opened Edit Person');
}

/**
 * Close the Edit Person modal
 */
export function closeEditPerson(): void {
  if (!modalContainer) return;

  releaseEscape?.();

  modalContainer.classList.remove('open');

  setTimeout(() => {
    modalContainer?.remove();
    modalContainer = null;

    if (callbacks.onClose) {
      callbacks.onClose();
    }
    callbacks = {};
  }, DURATION.NORMAL);

  state.isOpen = false;
  log.info('Closed Edit Person');
}

export const editPerson = {
  open: openEditPerson,
  close: closeEditPerson,
};

export default editPerson;
