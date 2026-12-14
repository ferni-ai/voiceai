/**
 * One-tap captions switch in the call controls (captions v2).
 *
 * Captions start off on a voice call, so nothing competes with Ferni's face;
 * one tap turns them on and the choice sticks. It is the same setting as
 * "See Our Words" in Settings: anyone who already turned that on (screen-reader
 * and hard-of-hearing users, for instance) keeps captions without doing
 * anything. Only an explicit 'true' counts; the old per-device default
 * (on for desktop) does not.
 *
 * @module ui/captions/captions-toggle
 */

import { isCallRoomEnabled } from '../../config/call-room-flag.js';
import { PREFERENCE_KEYS } from '../../config/storage-keys.js';
import { onLocaleChange, t } from '../../i18n/index.js';
import { appState } from '../../state/app.state.js';
import { transcriptUI } from '../transcript.ui.js';

const ICON =
  '<svg class="engagement-trigger-btn__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-7l-4 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M7 10h6M7 13h9"/></svg>';

/** True only when someone chose captions (here or in Settings). */
export function captionsOn(): boolean {
  try {
    return localStorage.getItem(PREFERENCE_KEYS.SHOW_TRANSCRIPTION) === 'true';
  } catch {
    return false;
  }
}

/**
 * Add the switch to the call controls. When Call Room is on, `.engagement-triggers`
 * is hidden during calls, so the switch joins `.controls` as a round icon button
 * beside Mute (shown only while connected). Otherwise it joins `.engagement-triggers`,
 * which is built lazily and retried on connection-state changes.
 */
export function mountCaptionsToggle(onChange: () => void): void {
  const callRoom = isCallRoomEnabled();
  const mount = (): boolean => {
    const host = document.querySelector(callRoom ? '.controls' : '.engagement-triggers');
    if (!host) return false;
    if (host.querySelector('.ferni-captions-toggle')) return true;
    document.querySelectorAll('.ferni-captions-toggle').forEach((el) => el.remove()); // HMR
    const button = createToggle(onChange, callRoom);
    if (callRoom) {
      const syncVisibility = (): void => {
        const live = appState.get('connection') === 'connected';
        button.hidden = !live;
        button.style.display = live ? '' : 'none'; // .btn sets display, which beats [hidden]
      };
      host.append(button);
      syncVisibility();
      appState.subscribe('connection', syncVisibility);
    } else {
      host.prepend(button);
    }
    return true;
  };
  if (mount()) return;
  window.addEventListener('ferni:connection-state', () => void mount());
}

function createToggle(onChange: () => void, callRoom: boolean): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = callRoom
    ? 'btn btn-secondary btn-mute ferni-captions-toggle'
    : 'engagement-trigger-btn ferni-captions-toggle';
  const syncLabel = (): void => {
    const resolved = t('transcript.captionsToggle');
    const label = resolved === 'transcript.captionsToggle' ? 'Captions' : resolved;
    button.setAttribute('aria-label', label);
    button.title = label;
  };
  syncLabel();
  onLocaleChange(syncLabel);
  button.innerHTML = ICON;
  const sync = (): void => {
    const on = captionsOn();
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('ferni-captions-toggle--on', on);
  };
  button.addEventListener('click', () => {
    transcriptUI.setEnabled(!captionsOn());
    sync();
    onChange();
  });
  sync();
  return button;
}
