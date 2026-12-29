/**
 * "Show Ferni": during a live call, a camera button beside Mute shares the
 * camera (or, on a computer, a screen or window) with Ferni. While sharing, the
 * picture takes the middle of the call (share-stage.ts), and a still frame goes to
 * Ferni about every second and a half (frame-sender.ts). Ending the call, Stop, or the
 * browser's own "stop sharing" ends it, and Ferni is told to forget the picture.
 *
 * The button appears only once Ferni says he can see on this call: the agent sends
 * `vision_ready` when LIVE_VISION_CONTEXT is on for this caller
 * (agents/multi-agent/live-vision-context.ts). So that one switch, per person or for
 * everyone, decides who gets it, and the app never offers what Ferni can't do.
 *
 * @module ui/show-ferni/show-ferni.ui
 */

import { t } from '../../i18n/index.js';
import { findAgentParticipant } from '../../services/agent-presence.js';
import { connectionService } from '../../services/connection.service.js';
import { createLogger } from '../../utils/logger.js';
import { isCrisisFaceHeld, onCrisisHoldStart } from '../face/crisis-face-hold.js';
import {
  asFrameRoom,
  captureFrame,
  sendFrame,
  sendShareEnded,
  type FrameRoom,
  type FrameSource,
} from './frame-sender.js';
import {
  CAMERA_ICON,
  closeChooser,
  closeStage,
  focusFlip,
  openChooser,
  openStage,
} from './share-stage.js';

const log = createLogger('ShowFerni');
const BUTTON_ID = 'showFerniBtn';
/** How often a still goes to Ferni while sharing. */
export const FRAME_INTERVAL_MS = 1500;

interface Share {
  video: HTMLVideoElement;
  stream: MediaStream;
  timer: ReturnType<typeof setInterval>;
}
let share: Share | null = null;
/** Ferni said he can see on this call. */
let ferniCanSee = false;
/** Set when the call flags a crisis: no sharing for the rest of that call. */
let crisisHeld = false;
/** Either crisis signal holds: the concern event, or the crisis face hold a crisis message starts. */
const sharingHeld = (): boolean => crisisHeld || isCrisisFaceHeld();

function canShareScreen(): boolean {
  return typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}

/** Which way a phone's camera points: at the caller (where a share starts) or away from them. */
type Facing = 'user' | 'environment';

function openStream(source: FrameSource, facingMode: Facing): Promise<MediaStream> {
  return source === 'screen'
    ? navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
    : navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1280 } },
        audio: false,
      });
}

/** The call's room and Ferni in it, or null: pictures only ever go to Ferni, never the room. */
function ferniInRoom(): { room: FrameRoom; identity: string } | null {
  const live = connectionService.getRoom();
  const room = asFrameRoom(live);
  const agent = live ? findAgentParticipant(live) : null;
  return room && agent ? { room, identity: agent.identity } : null;
}

/** The camera or screen off, and Ferni told to forget the picture. */
function endShare(): void {
  if (!share) return;
  clearInterval(share.timer);
  share.stream.getTracks().forEach((track) => track.stop());
  share = null;
  const ferni = ferniInRoom();
  if (!ferni) return;
  sendShareEnded(ferni.room, ferni.identity).catch((error: unknown) =>
    log.warn('Show Ferni stop not sent', { error: String(error) })
  );
}

/** Stop sharing, and give the call its usual look back. */
export function stopSharing(): void {
  endShare();
  closeStage();
  closeChooser();
  document.getElementById(BUTTON_ID)?.setAttribute('aria-pressed', 'false');
}

/** Phones have a camera on each side: show Ferni what is in front of them, or themselves. */
async function flipCamera(facing: Facing): Promise<void> {
  await startSharing('camera', facing === 'user' ? 'environment' : 'user');
  focusFlip();
}

async function sendCurrent(video: HTMLVideoElement, source: FrameSource): Promise<void> {
  const ferni = ferniInRoom();
  if (!ferni) return;
  const bytes = await captureFrame(video);
  if (share?.video !== video) return; // they pressed Stop (or flipped) while this one was being made
  if (bytes) await sendFrame(ferni.room, bytes, source, ferni.identity);
}

/** Start sharing `source`; a refusal (permission denied, picker cancelled) just leaves things as they were. */
export async function startSharing(source: FrameSource, facing: Facing = 'user'): Promise<void> {
  endShare(); // a flip keeps the last picture on the stage until the other camera is up
  if (sharingHeld()) return stopSharing();
  let stream: MediaStream;
  try {
    stream = await openStream(source, facing);
  } catch (error) {
    log.info('Show Ferni share not started', { source, error: String(error) });
    return stopSharing();
  }
  if (sharingHeld()) {
    // The crisis came while the permission prompt was open
    for (const track of stream.getTracks()) track.stop();
    return stopSharing();
  }
  const video = openStage({
    source,
    mirrored: source === 'camera' && facing === 'user',
    onStop: stopSharing,
    onFlip: source === 'camera' && !canShareScreen() ? () => void flipCamera(facing) : undefined,
  });
  video.srcObject = stream;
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
  share = { stream, video, timer: setInterval(tick, FRAME_INTERVAL_MS) };
  video.addEventListener('playing', tick, { once: true }); // first frame as soon as there is a picture
  stream.getVideoTracks()[0]?.addEventListener('ended', stopSharing); // the browser's own Stop sharing
  document.getElementById(BUTTON_ID)?.setAttribute('aria-pressed', 'true');
}

function onButton(button: HTMLButtonElement): void {
  if (share) return stopSharing();
  if (closeChooser()) return;
  // A computer can share a screen or window, so it asks which. Phones go straight to the camera.
  if (canShareScreen()) return openChooser((source) => void startSharing(source), button);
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
  button.addEventListener('click', () => onButton(button));
  controls.append(button);
}

export function initShowFerni(): void {
  if (typeof navigator.mediaDevices?.getUserMedia !== 'function') return;
  document.addEventListener('ferni:vision-ready', () => {
    ferniCanSee = true;
    addCallButton();
  });
  // Ferni may say so before the call's controls are up
  document.addEventListener('ferni:connected', () => {
    if (ferniCanSee) addCallButton();
  });
  document.addEventListener('ferni:disconnected', () => {
    stopSharing();
    crisisHeld = false;
    ferniCanSee = false;
    document.getElementById(BUTTON_ID)?.remove();
  });
  document.addEventListener('ferni:crisis-detected', holdForCrisis);
  onCrisisHoldStart(holdForCrisis); // the crisis message path, which raises no event
}

/** A crisis ends any share and keeps the button off until the call ends. */
function holdForCrisis(): void {
  crisisHeld = true;
  stopSharing();
  const button = document.getElementById(BUTTON_ID);
  if (button instanceof HTMLButtonElement) button.disabled = true;
}
