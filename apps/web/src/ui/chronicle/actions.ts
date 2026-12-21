/**
 * Chronicle Entry Saving, Voice Handoff & Past-Self Conversation Actions
 *
 * @module ui/chronicle/actions
 */

import { t } from '../../i18n/index.js';
import { connectionService } from '../../services/connection.service.js';
import { apiPost } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import type { ChronicleState } from './types.js';
import { buildChatMessagesHtml } from './views.js';

const log = createLogger('ChronicleUI');

export interface ChronicleOverlayHandlers {
  onClose: () => void;
  onClosePanel: (panel: 'capture' | 'converse') => void;
  onSaved: () => void;
}

export function bindChronicleOverlayEvents(
  overlay: HTMLElement,
  state: ChronicleState,
  handlers: ChronicleOverlayHandlers
): void {
  overlay.querySelector('.chronicle-backdrop')?.addEventListener('click', handlers.onClose);
  overlay.querySelector('.chronicle-close')?.addEventListener('click', handlers.onClose);
  overlay
    .querySelector('#capture-back')
    ?.addEventListener('click', () => handlers.onClosePanel('capture'));
  overlay
    .querySelector('#converse-back')
    ?.addEventListener('click', () => handlers.onClosePanel('converse'));
  overlay
    .querySelector('#switch-to-voice')
    ?.addEventListener('click', () => switchChronicleToVoice(state, handlers.onClose));
  overlay.querySelector('#save-entry')?.addEventListener('click', () => {
    void saveChronicleTextEntry(overlay, state, handlers.onSaved);
  });
  overlay.querySelector('#converse-send')?.addEventListener('click', () => {
    void sendChronicleConversation(overlay, state);
  });

  const textarea = overlay.querySelector<HTMLTextAreaElement>('#capture-textarea');
  textarea?.addEventListener('input', () => {
    state.textEntry = textarea.value;
    const saveBtn = overlay.querySelector<HTMLButtonElement>('#save-entry');
    if (saveBtn) saveBtn.disabled = !textarea.value.trim();
  });

  const converseInput = overlay.querySelector<HTMLTextAreaElement>('#converse-input');
  converseInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendChronicleConversation(overlay, state);
    }
  });

  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.activeSection) handlers.onClosePanel(state.activeSection);
      else handlers.onClose();
    }
  });
}

export function renderChronicleChatMessages(
  container: HTMLElement | null,
  state: ChronicleState
): void {
  const messagesContainer = container?.querySelector('#converse-messages');
  if (!messagesContainer) return;

  messagesContainer.innerHTML = buildChatMessagesHtml(state.chatMessages, state.isThinking);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

export async function saveChronicleTextEntry(
  container: HTMLElement | null,
  state: ChronicleState,
  onSaved: () => void
): Promise<void> {
  if (!state.textEntry.trim()) return;

  const saveBtn = container?.querySelector('#save-entry') as HTMLButtonElement | null;
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');
  }

  try {
    const result = await apiPost('/api/journal/chronicle/entry', {
      content: state.textEntry,
      type: 'text',
      agentId: state.agentId,
    });

    if (result.ok) {
      soundUI.play('success');
      onSaved();
      const { toast } = await import('../whisper.ui.js');
      toast.success(t('chronicle.captured'));
    } else {
      throw new Error(result.error ?? 'Failed to save');
    }
  } catch (error) {
    log.error('Failed to save entry:', error);
    const { toast } = await import('../whisper.ui.js');
    toast.error(t('toasts.couldNotSave'));

    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = t('chronicle.saveEntry');
    }
  }
}

export function switchChronicleToVoice(state: ChronicleState, closeChronicle: () => void): void {
  const isConnected = connectionService.getRoomState().isConnected;
  const targetAgentId = state.agentId ?? 'ferni';

  if (isConnected) {
    closeChronicle();
    window.dispatchEvent(
      new CustomEvent('ferni:start-journal-voice', {
        detail: { personaId: targetAgentId },
      })
    );
  } else {
    closeChronicle();
    void import('../voice-journal/index.js')
      .then(({ openVoiceJournal }) => openVoiceJournal(targetAgentId))
      .catch((error) => {
        log.warn('Could not open voice journal; starting voice call instead', error);
        window.dispatchEvent(
          new CustomEvent('ferni:start-journal-voice', {
            detail: { personaId: targetAgentId },
          })
        );
      });
  }
}

function pushReplyFailedNotice(state: ChronicleState): void {
  state.chatMessages.push({
    id: `msg-${Date.now() + 1}`,
    role: 'notice',
    content: t('chronicle.replyFailed'),
    timestamp: new Date(),
  });
}

export async function sendChronicleConversation(
  container: HTMLElement | null,
  state: ChronicleState
): Promise<void> {
  if (state.isThinking) return;

  const input = container?.querySelector('#converse-input') as HTMLTextAreaElement | null;
  const userMessage = input?.value.trim();
  if (!userMessage || !input) return;

  state.chatMessages.push({
    id: `msg-${Date.now()}`,
    role: 'user',
    content: userMessage,
    timestamp: new Date(),
  });
  input.value = '';
  state.isThinking = true;
  renderChronicleChatMessages(container, state);

  try {
    const result = await apiPost<{ response: string }>('/api/journal/twin-response', {
      userMessage,
      agentId: state.agentId,
    });

    const response = result.ok ? result.data?.response : undefined;
    if (response) {
      state.chatMessages.push({
        id: `msg-${Date.now() + 1}`,
        role: 'past-self',
        content: response,
        timestamp: new Date(),
      });
      soundUI.play('click');
    } else {
      log.warn(`Twin response failed with status ${result.status}`);
      pushReplyFailedNotice(state);
    }
  } catch (error) {
    log.error('Conversation error:', error);
    pushReplyFailedNotice(state);
  }

  state.isThinking = false;
  renderChronicleChatMessages(container, state);
  input.focus();
}
