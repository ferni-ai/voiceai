/**
 * Event Binding & Persistence Actions for Edit Person Details UI
 *
 * @module ui/edit-person/actions
 */

import { createLogger } from '../../utils/logger.js';
import { toast } from '../whisper.ui.js';
import { apiFetch } from '../../utils/api-helpers.js';
import { t } from '../../i18n/index.js';
import { closeOnEscape } from '../../utils/accessibility.js';
import type {
  EditPersonCallbacks,
  EditPersonState,
  PersonData,
  RelationshipType,
} from './types.js';

const log = createLogger('EditPersonUI');

export interface EditPersonActionHandlers {
  render: () => void;
  close: () => void;
  onSave: () => Promise<void>;
  onDelete: () => Promise<void>;
  setReleaseEscape: (release: () => void) => void;
}

function bindEditPersonInputs(modalContainer: HTMLElement, state: EditPersonState): void {
  const nameInput = modalContainer.querySelector('#ep-name') as HTMLInputElement;
  const emailInput = modalContainer.querySelector('#ep-email') as HTMLInputElement;
  const phoneInput = modalContainer.querySelector('#ep-phone') as HTMLInputElement;
  const howMetInput = modalContainer.querySelector('#ep-how-met') as HTMLInputElement;
  const channelSelect = modalContainer.querySelector('#ep-channel') as HTMLSelectElement;
  const bestTimeInput = modalContainer.querySelector('#ep-best-time') as HTMLInputElement;
  const interestsInput = modalContainer.querySelector('#ep-interests') as HTMLTextAreaElement;
  const sensitiveInput = modalContainer.querySelector('#ep-sensitive') as HTMLTextAreaElement;
  const notesInput = modalContainer.querySelector('#ep-notes') as HTMLTextAreaElement;

  nameInput?.addEventListener('input', (e) => {
    state.name = (e.target as HTMLInputElement).value;
  });
  emailInput?.addEventListener('input', (e) => {
    state.email = (e.target as HTMLInputElement).value;
  });
  phoneInput?.addEventListener('input', (e) => {
    state.phone = (e.target as HTMLInputElement).value;
  });
  howMetInput?.addEventListener('input', (e) => {
    state.howWeMet = (e.target as HTMLInputElement).value;
  });
  channelSelect?.addEventListener('change', (e) => {
    state.preferredChannel = (e.target as HTMLSelectElement).value;
  });
  bestTimeInput?.addEventListener('input', (e) => {
    state.bestTimeToReach = (e.target as HTMLInputElement).value;
  });
  interestsInput?.addEventListener('input', (e) => {
    state.interests = (e.target as HTMLTextAreaElement).value;
  });
  sensitiveInput?.addEventListener('input', (e) => {
    state.sensitiveTopics = (e.target as HTMLTextAreaElement).value;
  });
  notesInput?.addEventListener('input', (e) => {
    state.notes = (e.target as HTMLTextAreaElement).value;
  });
}

export function bindEditPersonEvents(
  modalContainer: HTMLElement,
  state: EditPersonState,
  handlers: EditPersonActionHandlers
): void {
  modalContainer.querySelector('.ep-close')?.addEventListener('click', handlers.close);
  modalContainer.querySelector('.edit-person-backdrop')?.addEventListener('click', handlers.close);
  modalContainer.querySelector('#ep-cancel')?.addEventListener('click', handlers.close);

  modalContainer.querySelectorAll('.ep-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const tabId = tab.getAttribute('data-tab') as EditPersonState['activeTab'];
      if (tabId) {
        state.activeTab = tabId;
        handlers.render();
      }
    });
  });

  modalContainer.querySelectorAll('.ep-relationship').forEach((btn) => {
    btn.addEventListener('click', () => {
      const relationship = btn.getAttribute('data-relationship') as RelationshipType;
      if (relationship) {
        state.relationship = relationship;
        handlers.render();
      }
    });
  });

  bindEditPersonInputs(modalContainer, state);

  modalContainer.querySelector('#ep-delete-btn')?.addEventListener('click', () => {
    state.showDeleteConfirm = true;
    handlers.render();
  });

  modalContainer.querySelector('#ep-delete-cancel')?.addEventListener('click', () => {
    state.showDeleteConfirm = false;
    handlers.render();
  });

  modalContainer.querySelector('#ep-delete-confirm')?.addEventListener('click', () => {
    void handlers.onDelete();
  });

  modalContainer.querySelector('#ep-save')?.addEventListener('click', () => {
    void handlers.onSave();
  });

  // One Escape closes one dialog: the top one, not every dialog stacked under it
  handlers.setReleaseEscape(closeOnEscape(modalContainer, () => state.isOpen, handlers.close));
}

export async function savePersonChanges(
  state: EditPersonState,
  callbacks: EditPersonCallbacks,
  render: () => void,
  close: () => void
): Promise<void> {
  if (state.isSubmitting || !state.person) return;

  state.isSubmitting = true;
  render();

  try {
    const list = (text: string) =>
      text
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    // Every field, emptied ones too: sending a field empty is how it gets removed
    const data = {
      name: state.name.trim(),
      relationship: state.relationship,
      email: state.email.trim(),
      phone: state.phone.trim(),
      howWeMet: state.howWeMet.trim(),
      notes: state.notes.trim(),
      preferredChannel: (state.preferredChannel || null) as PersonData['preferredChannel'] | null,
      bestTimeToReach: state.bestTimeToReach.trim(),
      interests: list(state.interests),
      sensitiveTopics: list(state.sensitiveTopics),
    };

    const response = await apiFetch(`/api/contacts/${state.person.contactId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });

    if (response.ok) {
      toast.success(t('common.saved'));

      if (callbacks.onSuccess) {
        callbacks.onSuccess({ ...state.person, ...data } as PersonData);
      }

      close();
    } else {
      const error = await response.json().catch(() => ({ error: 'Unknown error' }));
      toast.error(error.error || t('editPerson.couldNotSave'));
      state.isSubmitting = false;
      render();
    }
  } catch (error) {
    log.error('Failed to save person:', error);
    toast.error(t('editPerson.couldNotSave'));
    state.isSubmitting = false;
    render();
  }
}

export async function deletePersonContact(
  state: EditPersonState,
  callbacks: EditPersonCallbacks,
  close: () => void
): Promise<void> {
  if (!state.person) return;

  try {
    const response = await apiFetch(`/api/contacts/${state.person.contactId}`, {
      method: 'DELETE',
    });

    if (response.ok) {
      toast.success(t('editPerson.removed', { name: state.name }));

      if (callbacks.onDelete) {
        callbacks.onDelete();
      }

      close();
    } else {
      toast.error(t('editPerson.couldNotRemove'));
    }
  } catch (error) {
    log.error('Failed to delete person:', error);
    toast.error(t('editPerson.couldNotRemove'));
  }
}
