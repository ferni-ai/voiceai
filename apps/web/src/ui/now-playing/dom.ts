/**
 * Now Playing DOM Template, Track Info & Animation Helpers
 *
 * @module ui/now-playing/dom
 */

import { DURATION, EASING, prefersReducedMotion } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { bindNowPlayingEvents } from './events.js';
import { NOW_PLAYING_ICONS as ICONS } from './icons.js';
import type { NowPlayingEventHandlers, NowPlayingTrack } from './types.js';

export function createNowPlayingContainer(handlers: NowPlayingEventHandlers): {
  container: HTMLElement;
  waveformBars: HTMLElement[];
} {
  const container = document.createElement('div');
  container.className = 'now-playing';
  container.setAttribute('role', 'status');
  container.setAttribute('aria-live', 'polite');
  container.setAttribute('aria-label', t('nowPlaying.nowPlaying', 'Now playing'));
  container.innerHTML = buildNowPlayingHtml();
  const waveformBars = Array.from(container.querySelectorAll<HTMLElement>('.now-playing__bar'));
  bindNowPlayingEvents(container, handlers);
  document.body.appendChild(container);
  return { container, waveformBars };
}

export function formatTrackTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function buildNowPlayingHtml(): string {
  return `
      <button class="now-playing__dismiss" aria-label="${t('accessibility.dismiss')}" title="${t('accessibility.dismiss')}">
        ${ICONS.close}
      </button>
      <div class="now-playing__album-art" aria-hidden="true">
        <img class="now-playing__album-art-img" src="" alt="${t('nowPlaying.albumArt', 'Album art')}" />
        <div class="now-playing__album-art-fallback">
          ${ICONS.music}
        </div>
      </div>
      <div class="now-playing__icon now-playing__icon--music">
        ${ICONS.music}
      </div>
      <div class="now-playing__icon now-playing__icon--pause" role="button" tabindex="0" aria-label="${t('accessibility.pause')}" title="${t('nowPlaying.pauseMusic', 'Pause music')}">
        ${ICONS.pause}
      </div>
      <div class="now-playing__icon now-playing__icon--play" role="button" tabindex="0" aria-label="${t('accessibility.play')}" title="${t('nowPlaying.resumePlayback', 'Resume playback')}">
        ${ICONS.play}
      </div>
      <div class="now-playing__info" tabindex="0" role="button" aria-label="${t('nowPlaying.trackInfo', 'Track info')}">
        <p class="now-playing__track">${t('common.loading')}</p>
        <p class="now-playing__artist"></p>
        <div class="now-playing__time">
          <span class="now-playing__time-current">0:00</span>
          <span class="now-playing__time-separator">/</span>
          <span class="now-playing__time-total">0:00</span>
        </div>
        <div class="now-playing__info-tooltip">
          <p class="now-playing__info-tooltip-track"></p>
          <p class="now-playing__info-tooltip-artist"></p>
        </div>
      </div>
      <div class="now-playing__controls">
        <button class="now-playing__btn now-playing__btn--favorite" aria-label="${t('nowPlaying.addToFavorites', 'Add to favorites')}" title="${t('nowPlaying.addToFavorites', 'Add to favorites')}">
          ${ICONS.heartOutline}
        </button>
        <button class="now-playing__btn now-playing__btn--skip" aria-label="${t('nowPlaying.skipTrack', 'Skip track')}" title="${t('nowPlaying.skipToNextTrack', 'Skip to next track')}">
          ${ICONS.skipForward}
        </button>
        <div class="now-playing__volume-control">
          <button class="now-playing__btn now-playing__btn--volume" aria-label="${t('nowPlaying.volume', 'Volume')}" title="${t('nowPlaying.adjustVolume', 'Adjust volume')}">
            ${ICONS.volume}
          </button>
          <input type="range" class="now-playing__volume-slider" min="0" max="100" value="100" aria-label="${t('nowPlaying.volumeSlider', 'Volume slider')}" />
        </div>
        <button class="now-playing__btn now-playing__btn--history" aria-label="${t('nowPlaying.recentlyPlayed', 'Recently played')}" title="${t('nowPlaying.viewRecentlyPlayed', 'View recently played')}">
          ${ICONS.history}
        </button>
      </div>
      <div class="now-playing__our-song" title="${t('titles.sharedSong')}" aria-label="${t('accessibility.sharedMusicalMemory')}">
        ${ICONS.ourSong}
      </div>
      <div class="now-playing__waveform">
        ${Array(4).fill(0).map(() => '<div class="now-playing__bar"></div>').join('')}
      </div>
      <div class="now-playing__progress">
        <div class="now-playing__progress-fill"></div>
      </div>
    `;
}

export function animateNowPlayingEnter(container: HTMLElement): void {
  if (prefersReducedMotion()) return;
  container.animate(
    [
      { opacity: 0, transform: 'translateX(20px) scale(0.9)' },
      { opacity: 1, transform: 'translateX(0) scale(1)' },
    ],
    { duration: DURATION.MODERATE, easing: EASING.SPRING_GENTLE, fill: 'forwards' }
  );
}

export function animateNowPlayingExit(container: HTMLElement): void {
  if (prefersReducedMotion()) return;
  container.animate(
    [
      { opacity: 1, transform: 'translateX(0) scale(1)' },
      { opacity: 0, transform: 'translateX(20px) scale(0.9)' },
    ],
    { duration: DURATION.NORMAL, easing: EASING.STANDARD, fill: 'forwards' }
  );
}

export function animateNowPlayingCollapse(container: HTMLElement): void {
  if (prefersReducedMotion()) return;
  container.animate([{ width: container.offsetWidth + 'px' }, { width: '52px' }], {
    duration: DURATION.NORMAL,
    easing: EASING.STANDARD,
    fill: 'forwards',
  });
}

export function updateNowPlayingProgressDom(
  container: HTMLElement,
  duration: number,
  startTime: number
): void {
  const elapsed = Date.now() - startTime;
  const progress = Math.min((elapsed / duration) * 100, 100);
  const progressFill = container.querySelector<HTMLElement>('.now-playing__progress-fill');
  if (progressFill) progressFill.style.width = `${progress}%`;
  const currentTimeEl = container.querySelector('.now-playing__time-current');
  if (currentTimeEl) {
    currentTimeEl.textContent = formatTrackTime(Math.min(elapsed, duration));
  }
}

export function updateNowPlayingTrackDom(container: HTMLElement, track: NowPlayingTrack): void {
  const trackEl = container.querySelector('.now-playing__track');
  const artistEl = container.querySelector('.now-playing__artist');
  const ourSongEl = container.querySelector<HTMLElement>('.now-playing__our-song');
  const albumArtContainer = container.querySelector<HTMLElement>('.now-playing__album-art');
  const albumArtImg = container.querySelector<HTMLImageElement>('.now-playing__album-art-img');
  const albumArtFallback = container.querySelector<HTMLElement>('.now-playing__album-art-fallback');

  if (trackEl) trackEl.textContent = track.name;
  if (artistEl) artistEl.textContent = track.artist;

  if (albumArtContainer && albumArtImg && albumArtFallback) {
    if (track.albumArt) {
      albumArtImg.src = track.albumArt;
      albumArtImg.alt = `${track.name} album art`;
      albumArtImg.style.display = 'block';
      albumArtFallback.style.display = 'none';
      albumArtContainer.classList.add('now-playing__album-art--loaded');

      if (!prefersReducedMotion()) {
        albumArtImg.animate(
          [
            { opacity: 0, transform: 'scale(0.8)' },
            { opacity: 1, transform: 'scale(1)' },
          ],
          { duration: DURATION.NORMAL, easing: EASING.SPRING, fill: 'forwards' }
        );
      }
    } else {
      albumArtImg.style.display = 'none';
      albumArtFallback.style.display = 'flex';
      albumArtContainer.classList.remove('now-playing__album-art--loaded');
    }
  }

  const totalTimeEl = container.querySelector('.now-playing__time-total');
  const currentTimeEl = container.querySelector('.now-playing__time-current');
  if (totalTimeEl) {
    totalTimeEl.textContent = track.duration ? formatTrackTime(track.duration) : '0:30';
  }
  if (currentTimeEl) currentTimeEl.textContent = '0:00';

  const tooltipTrack = container.querySelector('.now-playing__info-tooltip-track');
  const tooltipArtist = container.querySelector('.now-playing__info-tooltip-artist');
  if (tooltipTrack) tooltipTrack.textContent = track.name;
  if (tooltipArtist) tooltipArtist.textContent = track.artist;

  if (ourSongEl) {
    if (track.isOurSong) {
      container.classList.add('now-playing--our-song');
      ourSongEl.title = track.ourSongContext ?? t('titles.sharedSong');

      if (!prefersReducedMotion()) {
        ourSongEl.animate(
          [
            { transform: 'scale(0)', opacity: 0 },
            { transform: 'scale(1.2)', opacity: 1 },
            { transform: 'scale(1)', opacity: 1 },
          ],
          { duration: DURATION.MODERATE, easing: EASING.SPRING, fill: 'forwards' }
        );
      }
    } else {
      container.classList.remove('now-playing--our-song');
    }
  }

  if (track.isAmbient) {
    container.classList.add('now-playing--ambient', 'now-playing--ambient-minimal');
    container.setAttribute('data-ambient-hint', t('nowPlaying.thinkingMusic'));
  } else {
    container.classList.remove('now-playing--ambient', 'now-playing--ambient-minimal');
    container.removeAttribute('data-ambient-hint');
  }
}
