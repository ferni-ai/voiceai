/**
 * Dev Panel Connection, Audio, Messages, Toasts & Modal Handlers
 */

import { avatarFeedback } from '../../avatar-feedback.ui.js';
import { presenceUI } from '../../presence.ui.js';
import { log, trackedTimeout } from '../state.js';

export function triggerConnectionState(state: string): void {
  switch (state) {
    case 'connecting':
      avatarFeedback.connecting();
      presenceUI.setConnected(false);
      log.info('Showing connecting state');
      break;
    case 'connected':
      avatarFeedback.stopConnecting();
      presenceUI.setConnected(true);
      avatarFeedback.success('Connected!');
      log.info('Showing connected state');
      break;
    case 'disconnected':
      avatarFeedback.stopConnecting();
      avatarFeedback.disconnected();
      presenceUI.setConnected(false);
      log.info('Showing disconnected state');
      break;
    case 'error':
      avatarFeedback.error('Connection failed');
      log.info('Showing error state');
      break;
    default:
      log.warn({ state }, 'Unknown connection state');
  }
}

export function triggerSound(sound: string): void {
  import('../../sound.ui.js')
    .then(({ soundUI }) => {
      switch (sound) {
        case 'connect':
          soundUI.playConnect();
          break;
        case 'disconnect':
        case 'error':
          soundUI.playDisconnect();
          break;
        case 'success':
          soundUI.playSuccess();
          break;
        case 'hover':
        case 'click':
          soundUI.playClick();
          break;
        default:
          log.warn({ sound }, 'Unknown sound');
      }
      log.info({ sound }, 'Played sound');
    })
    .catch(() => {
      log.warn('Sound UI not available');
    });
}

export function triggerMessage(message: string): void {
  switch (message) {
    case 'user':
      window.dispatchEvent(
        new CustomEvent('ferni:transcript', {
          detail: {
            type: 'user',
            text: 'This is a test speaker message from the dev panel!',
          },
        })
      );
      log.info('Injected user message');
      break;
    case 'agent':
      window.dispatchEvent(
        new CustomEvent('ferni:transcript', {
          detail: {
            type: 'agent',
            text: 'Hi there! This is Ferni responding from the dev panel test.',
            isFinal: true,
          },
        })
      );
      log.info('Injected agent message');
      break;
    case 'thinking':
      avatarFeedback.thinking();
      trackedTimeout(() => avatarFeedback.stopThinking(), 3000);
      log.info('Triggered thinking state for 3s');
      break;
    case 'whisper':
      avatarFeedback.whisper('Testing the whisper feature...');
      trackedTimeout(() => avatarFeedback.hideWhisper(), 3000);
      log.info('Triggered whisper');
      break;
    default:
      log.warn({ message }, 'Unknown message type');
  }
}

export function triggerToast(toastType: string): void {
  import('../../message.ui.js')
    .then(({ showMessage }) => {
      switch (toastType) {
        case 'success':
          showMessage('Great job!', 'success', 2500);
          break;
        case 'error':
          showMessage('Something went wrong.', 'error', 3500);
          break;
        case 'info':
          showMessage("Here's some info.", 'info', 2500);
          break;
        case 'warning':
          showMessage('Please check your input.', 'warning', 3000);
          break;
        default:
          log.warn({ toastType }, 'Unknown toast type');
      }
      log.info({ toastType }, 'Triggered whisper toast');
    })
    .catch(() => {
      log.warn('Message UI not available');
    });
}

export function openModal(modal: string): void {
  switch (modal) {
    case 'analytics':
      window.dispatchEvent(new CustomEvent('ferni:open-analytics'));
      log.info('Opening analytics');
      break;
    case 'history':
      window.dispatchEvent(new CustomEvent('ferni:open-history'));
      log.info('Opening conversation history');
      break;
    case 'insights':
      window.dispatchEvent(new CustomEvent('ferni:open-insights'));
      log.info('Opening insights');
      break;
    case 'predictions':
      window.dispatchEvent(new CustomEvent('ferni:open-predictions'));
      log.info('Opening predictions');
      break;
    case 'tour':
      window.dispatchEvent(new CustomEvent('ferni:start-tour'));
      log.info('Starting app tour');
      break;
    case 'daily':
      window.dispatchEvent(new CustomEvent('ferni:open-daily-practice'));
      log.info('Opening daily check-in');
      break;
    case 'marketplace':
      window.dispatchEvent(new CustomEvent('ferni:open-marketplace'));
      log.info('Opening marketplace');
      break;
    default:
      log.warn({ modal }, 'Unknown modal');
  }
}
