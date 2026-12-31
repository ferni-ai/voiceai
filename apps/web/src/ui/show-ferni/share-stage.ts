/**
 * What the call looks like while you show Ferni something: the picture takes the middle of the
 * screen, Ferni leans over its top edge to look at it with you, and the two things you may want
 * (flip the camera, stop) sit on the picture itself. Styles: styles/show-ferni.css.
 *
 * @module ui/show-ferni/share-stage
 */

import { t } from '../../i18n/index.js';
import type { FrameSource } from './frame-sender.js';

const STAGE_ID = 'showFerniPanel';
const CHOOSER_ID = 'showFerniChooser';
/** On <body> while the picture has the stage: the avatar shrinks and moves above it. */
const SHARING_CLASS = 'sharing-with-ferni';

const icon = (paths: string): string =>
  `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const CAMERA_ICON = icon(
  '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>'
);
const SCREEN_ICON = icon(
  '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'
);
const FLIP_ICON = icon(
  '<path d="M20 11a8 8 0 0 0-14.9-3M4 13a8 8 0 0 0 14.9 3"/><path d="M5 3v5h5M19 21v-5h-5"/>'
);
const CLOSE_ICON = icon('<path d="M18 6 6 18M6 6l12 12"/>');

function iconButton(svg: string, label: string, className: string, onClick: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.innerHTML = svg; // a constant icon, no text from anywhere else
  button.addEventListener('click', onClick);
  return button;
}

export interface StageOptions {
  readonly source: FrameSource;
  /** The self view is mirrored, like a mirror; the frames Ferni gets are not. */
  readonly mirrored: boolean;
  readonly onStop: () => void;
  /** Given where there is a camera on each side to switch between. */
  readonly onFlip?: () => void;
}

/** Give the picture the stage (in place of the one before it), and return its video. */
export function openStage({ source, mirrored, onStop, onFlip }: StageOptions): HTMLVideoElement {
  const label = t(source === 'screen' ? 'showFerni.sharingScreen' : 'showFerni.sharingCamera', {
    name: 'Ferni',
  });
  const stage = document.createElement('div');
  stage.id = STAGE_ID;
  stage.className = 'show-ferni-stage';
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-label', label);

  const video = document.createElement('video');
  if (mirrored) video.classList.add('show-ferni-mirror');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  // The stage takes the picture's own shape, so what you see is all of what Ferni sees
  const fit = (): void => {
    if (video.videoWidth && video.videoHeight)
      stage.style.setProperty('--picture-shape', String(video.videoWidth / video.videoHeight));
  };
  video.addEventListener('loadedmetadata', fit);
  video.addEventListener('resize', fit); // the phone turned, or the shared window changed size

  const caption = document.createElement('p');
  caption.className = 'show-ferni-caption';
  caption.textContent = label;
  const stop = iconButton(
    CLOSE_ICON,
    t('showFerni.stop'),
    'show-ferni-glass show-ferni-stop',
    onStop
  );
  stage.append(video, stop, caption);
  if (onFlip) {
    stage.append(
      iconButton(FLIP_ICON, t('showFerni.flip'), 'show-ferni-glass show-ferni-flip', onFlip)
    );
  }

  document.getElementById(STAGE_ID)?.remove();
  document.querySelector('.main')?.prepend(stage);
  document.body.classList.add(SHARING_CLASS);
  return video;
}

export function closeStage(): void {
  document.getElementById(STAGE_ID)?.remove();
  document.body.classList.remove(SHARING_CLASS);
}

export function focusFlip(): void {
  document.querySelector<HTMLButtonElement>(`#${STAGE_ID} .show-ferni-flip`)?.focus();
}

/** On a computer: a small menu over the camera button, Camera or My screen. */
export function openChooser(onPick: (source: FrameSource) => void, returnFocus: HTMLElement): void {
  const menu = document.createElement('div');
  menu.id = CHOOSER_ID;
  menu.className = 'show-ferni-chooser';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', t('showFerni.choose', { name: 'Ferni' }));
  for (const source of ['camera', 'screen'] as const) {
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'show-ferni-choice';
    pick.innerHTML = source === 'camera' ? CAMERA_ICON : SCREEN_ICON;
    pick.append(t(source === 'camera' ? 'showFerni.camera' : 'showFerni.screen'));
    pick.addEventListener('click', () => {
      closeChooser();
      onPick(source);
    });
    menu.append(pick);
  }
  menu.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    closeChooser();
    returnFocus.focus();
  });
  document.querySelector('.controls')?.append(menu);
  menu.querySelector('button')?.focus();
}

/** True when there was one to close. */
export function closeChooser(): boolean {
  const menu = document.getElementById(CHOOSER_ID);
  menu?.remove();
  return menu !== null;
}
