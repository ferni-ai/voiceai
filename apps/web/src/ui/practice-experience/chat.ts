/**
 * Practice Experience Chat & Voice Handoff
 *
 * Handles text chat turns with /api/practice/chat, auto-scroll, and
 * switching an active guided practice into live voice mode.
 *
 * @module practice-experience/chat
 */

import { t } from '../../i18n/index.js';
import { connectionService } from '../../services/connection.service.js';
import { apiPost } from '../../utils/api.js';
import { soundUI } from '../sound.ui.js';
import { practiceLog, practiceRefs, practiceState } from './state.js';

function scrollChatToBottom(): void {
  const messagesContainer = practiceRefs.container?.querySelector('#chat-messages');
  if (messagesContainer) {
    setTimeout(() => {
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }, 50);
  }
}

async function generateFerniResponse(userMessage: string): Promise<string> {
  const currentStep = practiceState.steps[practiceState.currentStepIndex];
  const practice = practiceState.currentPractice;

  const previousResponses = Array.from(practiceState.userResponses.entries())
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n');

  const result = await apiPost<{ response: string }>('/api/practice/chat', {
    userMessage,
    practiceId: practice?.id ?? 'general',
    practiceName: practice?.name ?? 'Practice',
    stepId: currentStep?.id ?? 'chat',
    stepTitle: currentStep ? t(currentStep.titleKey) : 'Chat',
    previousResponses,
    chatHistory: practiceState.chatMessages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    })),
  });

  if (result.ok && result.data?.response) {
    return result.data.response;
  }
  // No canned reply in Ferni's voice: the caller shows an honest error instead
  throw new Error(`practice chat failed (${result.status})`);
}

export async function sendChatMessage(onRender: () => void): Promise<void> {
  if (practiceState.isThinking) return;

  const chatInput = practiceRefs.container?.querySelector('#chat-input') as HTMLTextAreaElement;
  const userMessage = chatInput?.value.trim();

  if (!userMessage) return;

  practiceState.chatMessages.push({
    id: `msg-${Date.now()}`,
    role: 'user',
    content: userMessage,
    timestamp: new Date(),
  });

  chatInput.value = '';
  chatInput.style.height = 'auto';

  practiceState.isThinking = true;
  onRender();
  scrollChatToBottom();

  try {
    const response = await generateFerniResponse(userMessage);

    practiceState.chatMessages.push({
      id: `msg-${Date.now() + 1}`,
      role: 'ferni',
      content: response,
      timestamp: new Date(),
    });

    soundUI.play('click');
  } catch (error) {
    practiceLog.error('Failed to generate response:', error);
    practiceState.chatMessages.push({
      id: `msg-${Date.now() + 1}`,
      role: 'ferni',
      content: t('practiceExperience.errorMessage'),
      timestamp: new Date(),
    });
  }

  practiceState.isThinking = false;
  onRender();
  scrollChatToBottom();

  const newInput = practiceRefs.container?.querySelector('#chat-input') as HTMLTextAreaElement;
  newInput?.focus();
}

export function switchToVoice(onClose: () => void): void {
  if (!practiceState.currentPractice) return;

  const room = connectionService.getRoom();
  if (!room?.localParticipant) {
    practiceLog.warn('Cannot switch to voice - not connected');
    return;
  }

  const message = JSON.stringify({
    type: 'practice_start_request',
    commandId: practiceState.currentPractice.id,
    commandName: practiceState.currentPractice.name,
    prompt: practiceState.currentPractice.prompt ?? '',
    timestamp: Date.now(),
    userReflections: Object.fromEntries(practiceState.userResponses),
  });

  try {
    void room.localParticipant.publishData(new TextEncoder().encode(message), {
      reliable: true,
    });
    practiceLog.info('Switched to voice mode', { practice: practiceState.currentPractice.name });
    onClose();
    soundUI.play('connect');
  } catch (err) {
    practiceLog.error('Failed to switch to voice', err);
  }
}
