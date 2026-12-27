/**
 * "Show Ferni": during a live call, a camera button beside Mute shares the
 * camera (or, on a computer, a screen or window) with Ferni. While sharing, a
 * small preview with Stop sits above the controls, and a still frame goes to
 * Ferni every few seconds (frame-sender.ts). Ending the call, Stop, or the
 * browser's own "stop sharing" ends it. Off unless the show-ferni flag is on.
 *
 * @module ui/show-ferni/show-ferni.ui
 */

import { t } from '../../i18n/index.js';
import { findAgentParticipant } from '../../services/agent-presence.js';
import { connectionService } from '../../services/connection.service.js';
import { createLogger } from '../../utils/logger.js';
import { isCrisisFaceHeld, onCrisisHoldStart } from '../face/crisis-face-hold.js';
import { asFrameRoom, captureFrame, sendFrame, type FrameSource } from './frame-sender.js';
import { isShowFerniOn } from './show-ferni-flag.js';

const log = createLogger('ShowFerni');
const BUTTON_ID = 'showFerniBtn';
const PANEL_ID = 'showFerniPanel';
const CHOOSER_ID = 'showFerniChooser';
/** How often a still goes to Ferni while sharing. */
export const FRAME_INTERVAL_MS = 3000;
const CAMERA_ICON =
  '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';

interface Share {
  stream: MediaStream;
  timer: ReturnType<typeof setInterval>;
}
let share: Share | null = null;
/** Set when the call flags a crisis: no sharing for the rest of that call. */
let crisisHeld = false;
/** Either crisis signal holds: the concern event, or the crisis face hold a crisis message starts. */
const sharingHeld = (): boolean => crisisHeld || isCrisisFaceHeld();

function canShareScreen(): boolean {
  return typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}

/** The camera faces the caller, so Ferni sees them (a phone's rear camera would point away). */
const CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 1280 },
};

function openStream(source: FrameSource): Promise<MediaStream> {
  return source === 'screen'
    ? navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
    : navigator.mediaDevices.getUserMedia({ video: CAMERA_CONSTRAINTS, audio: false });
}

/** Stop sharing: tracks off, timer cleared, preview removed. */
export function stopSharing(): void {
  if (share) {
    clearInterval(share.timer);
    share.stream.getTracks().forEach((track) => track.stop());
    share = null;
  }
  document.getElementById(PANEL_ID)?.remove();
  document.getElementById(CHOOSER_ID)?.remove();
  document.getElementById(BUTTON_ID)?.setAttribute('aria-pressed', 'false');
}

function buildPanel(source: FrameSource): { panel: HTMLElement; video: HTMLVideoElement } {
  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.className = 'show-ferni-panel';
  panel.setAttribute('role', 'region');
  panel.setAttribute(
    'aria-label',
    t(source === 'screen' ? 'showFerni.sharingScreen' : 'showFerni.sharingCamera', {
      name: 'Ferni',
    })
  );
  const video = document.createElement('video');
  // The self view is mirrored like a mirror; the frames Ferni gets are not.
  if (source === 'camera') video.classList.add('show-ferni-mirror');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.className = 'btn btn-secondary show-ferni-stop';
  stop.textContent = t('showFerni.stop');
  stop.addEventListener('click', stopSharing);
  panel.append(video, stop);
  return { panel, video };
}

async function sendCurrent(video: HTMLVideoElement, source: FrameSource): Promise<void> {
  const live = connectionService.getRoom();
  const room = asFrameRoom(live);
  const agent = live ? findAgentParticipant(live) : null;
  if (!room || !agent) return; // only ever to Ferni, never to the room at large
  const bytes = await captureFrame(video);
  if (bytes) await sendFrame(room, bytes, source, agent.identity);
}

/** Start sharing `source`; a refusal (permission denied, picker cancelled) just leaves things as they were. */
export async function startSharing(source: FrameSource): Promise<void> {
  stopSharing();
  if (sharingHeld()) return;
  let stream: MediaStream;
  try {
    stream = await openStream(source);
  } catch (error) {
    log.info('Show Ferni share not started', { source, error: String(error) });
    return;
  }
  if (sharingHeld()) {
    // The crisis came while the permission prompt was open
    for (const track of stream.getTracks()) track.stop();
    return;
  }
  const { panel, video } = buildPanel(source);
  video.srcObject = stream;
  document.querySelector('.controls')?.before(panel);
  let sending = false; // one frame at a time: a slow send skips ticks instead of piling up
  const tick = (): void => {
    if (sending) return;
    sending = true;
    sendCurrent(video, source)
      .catch((error: unknown) =>
        log.warn('Show Ferni frame not sent', { source, error: String(error) })
      )
      .finally(() => {
        sending = false;
      });
  };
  share = { stream, timer: setInterval(tick, FRAME_INTERVAL_MS) };
  video.addEventListener('playing', tick, { once: true }); // first frame as soon as there is a picture
  stream.getVideoTracks()[0]?.addEventListener('ended', stopSharing); // the browser's own Stop sharing
  document.getElementById(BUTTON_ID)?.setAttribute('aria-pressed', 'true');
}

/** On a computer: a two-button row, Camera or Screen, above the controls. */
function showChooser(): void {
  const row = document.createElement('div');
  row.id = CHOOSER_ID;
  row.className = 'show-ferni-chooser';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('showFerni.choose', { name: 'Ferni' }));
  for (const source of ['camera', 'screen'] as const) {
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'btn btn-secondary';
    pick.textContent = t(source === 'camera' ? 'showFerni.camera' : 'showFerni.screen');
    pick.addEventListener('click', () => {
      row.remove();
      void startSharing(source);
    });
    row.append(pick);
  }
  document.querySelector('.controls')?.before(row);
  row.querySelector('button')?.focus();
}

function onButton(): void {
  if (share) return stopSharing();
  const open = document.getElementById(CHOOSER_ID);
  if (open) return open.remove();
  // A computer can share a screen or window, so it asks which. Phones go straight to the camera.
  if (canShareScreen()) return showChooser();
  void startSharing('camera');
}

function addCallButton(): void {
  const controls = document.querySelector('.controls');
  if (!controls || document.getElementById(BUTTON_ID)) return;
  const button = document.createElement('button');
  button.id = BUTTON_ID;
  button.type = 'button';
  button.className = 'btn btn-secondary btn-mute btn-show-ferni';
  button.setAttribute('aria-label', t('showFerni.button', { name: 'Ferni' }));
  button.setAttribute('aria-pressed', 'false');
  button.title = t('showFerni.button', { name: 'Ferni' });
  button.innerHTML = CAMERA_ICON; // a constant icon, no text from anywhere else
  button.disabled = sharingHeld();
  button.addEventListener('click', onButton);
  controls.append(button);
}

export function initShowFerni(): void {
  if (!isShowFerniOn() || typeof navigator.mediaDevices?.getUserMedia !== 'function') return;
  document.addEventListener('ferni:connected', addCallButton);
  document.addEventListener('ferni:disconnected', () => {
    stopSharing();
    crisisHeld = false;
    document.getElementById(BUTTON_ID)?.remove();
  });
  document.addEventListener('ferni:crisis-detected', holdForCrisis);
  onCrisisHoldStart(holdForCrisis); // the crisis message path, which raises no event
}

/** A crisis ends any share and keeps the button off until the call ends. */
function holdForCrisis(): void {
  crisisHeld = true;
  stopSharing();
  document.getElementById(CHOOSER_ID)?.remove();
  const button = document.getElementById(BUTTON_ID);
  if (button instanceof HTMLButtonElement) button.disabled = true;
}
