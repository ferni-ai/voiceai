/**
 * Now Playing Event Binding, State Transitions & History Helpers
 *
 * @module ui/now-playing/events
 */

import { t } from '../../i18n/index.js';
import type { MusicStateEvent, MusicTrack } from '../../services/music-state-manager.js';
import type { MusicPlaybackState } from '../../types/events.js';
import { createLogger } from '../../utils/logger.js';
import { NOW_PLAYING_ICONS as ICONS } from './icons.js';
import type {
  NowPlayingEventHandlers,
  NowPlayingHistoryEntry,
  NowPlayingTrack,
} from './types.js';
import {
  crossfadeWaveform,
  fadeWaveform,
  pauseWaveform,
  slowWaveform,
  startWaveformAnimation,
} from './waveform.js';

const log = createLogger('NowPlaying');
const MAX_HISTORY_SIZE = 20;

function bindPlaybackButtons(container: HTMLElement, handlers: NowPlayingEventHandlers): void {
  const pauseBtn = container.querySelector('.now-playing__icon--pause');
  pauseBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    handlers.getCallbacks().onPause?.();
  });
  pauseBtn?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      handlers.getCallbacks().onPause?.();
    }
  });

  const playBtn = container.querySelector('.now-playing__icon--play');
  playBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    handlers.getCallbacks().onResume?.();
  });
  playBtn?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      handlers.getCallbacks().onResume?.();
    }
  });

  container.querySelector('.now-playing__btn--skip')?.addEventListener('click', (e) => {
    e.stopPropagation();
    handlers.getCallbacks().onSkip?.();
  });

  const favoriteBtn = container.querySelector('.now-playing__btn--favorite');
  favoriteBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isFavorite = favoriteBtn.classList.toggle('is-favorite');
    const track = handlers.getCurrentTrack();
    const callbacks = handlers.getCallbacks();
    if (callbacks.onFavorite && track) callbacks.onFavorite(track);
    const label = isFavorite
      ? t('nowPlaying.removeFromFavorites', 'Remove from favorites')
      : t('nowPlaying.addToFavorites', 'Add to favorites');
    favoriteBtn.setAttribute('aria-label', label);
    favoriteBtn.setAttribute('title', label);
  });
}

function bindVolumeAndHistory(container: HTMLElement, handlers: NowPlayingEventHandlers): void {
  const volumeSlider = container.querySelector<HTMLInputElement>('.now-playing__volume-slider');
  const volumeBtn = container.querySelector('.now-playing__btn--volume');
  if (volumeSlider) {
    volumeSlider.addEventListener('input', (e) => {
      e.stopPropagation();
      const volume = parseInt((e.target as HTMLInputElement).value, 10);
      handlers.getCallbacks().onVolumeChange?.(volume);
      if (volumeBtn) volumeBtn.innerHTML = volume === 0 ? ICONS.volumeMuted : ICONS.volume;
    });
  }

  if (volumeBtn && volumeSlider) {
    let lastVolume = 100;
    volumeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const currentVolume = parseInt(volumeSlider.value, 10);
      if (currentVolume > 0) {
        lastVolume = currentVolume;
        volumeSlider.value = '0';
        volumeBtn.innerHTML = ICONS.volumeMuted;
        handlers.getCallbacks().onVolumeChange?.(0);
      } else {
        volumeSlider.value = String(lastVolume);
        volumeBtn.innerHTML = ICONS.volume;
        handlers.getCallbacks().onVolumeChange?.(lastVolume);
      }
    });
  }

  container.querySelector('.now-playing__btn--history')?.addEventListener('click', (e) => {
    e.stopPropagation();
    void import('../music-history.ui.js').then(({ musicHistoryUI }) => {
      musicHistoryUI.toggle();
    });
  });
}

export function bindNowPlayingEvents(
  container: HTMLElement,
  handlers: NowPlayingEventHandlers
): void {
  container.addEventListener('mouseenter', () => {
    if (handlers.isCollapsed()) {
      handlers.expand();
      handlers.clearAutoCollapseTimer();
    }
  });

  container.addEventListener('mouseleave', () => {
    if (!handlers.isCollapsed() && handlers.isVisible()) {
      handlers.startAutoCollapseTimer();
    }
  });

  container.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('.now-playing__dismiss')) return;
    if (handlers.isCollapsed()) {
      handlers.expand();
      handlers.startAutoCollapseTimer();
    }
  });

  container.querySelector('.now-playing__dismiss')?.addEventListener('click', (e) => {
    e.stopPropagation();
    log.debug('Now Playing dismissed by user');
    handlers.hide();
  });

  bindPlaybackButtons(container, handlers);
  bindVolumeAndHistory(container, handlers);
}

export function applyPlaybackStateClasses(
  container: HTMLElement,
  waveformBars: HTMLElement[],
  state: MusicPlaybackState,
  onHide: () => void
): void {
  container.classList.remove(
    'now-playing--ducking',
    'now-playing--fading',
    'now-playing--paused',
    'now-playing--changing'
  );

  switch (state) {
    case 'ducking':
      container.classList.add('now-playing--ducking');
      slowWaveform(waveformBars);
      break;
    case 'fading':
      container.classList.add('now-playing--fading');
      fadeWaveform(waveformBars);
      break;
    case 'changing':
      container.classList.add('now-playing--changing');
      crossfadeWaveform(waveformBars);
      break;
    case 'paused':
      container.classList.add('now-playing--paused');
      pauseWaveform(waveformBars);
      break;
    case 'playing':
      startWaveformAnimation(waveformBars);
      break;
    case 'stopped':
    case 'idle':
      onHide();
      break;
  }
}

export function dispatchMusicStateEvent(
  event: MusicStateEvent,
  currentState: MusicPlaybackState,
  actions: {
    updateState: (state: MusicPlaybackState) => void;
    show: (track: MusicTrack) => void;
    hide: () => void;
  }
): void {
  if (event.type === 'state_changed') actions.updateState(event.state.state);
  else if (event.type === 'track_started') actions.show(event.track);
  else if (event.type === 'track_ended') actions.hide();
  else if (event.type === 'ducking_started') actions.updateState('ducking');
  else if (event.type === 'ducking_ended' && currentState === 'ducking') {
    actions.updateState('playing');
  }
}

export function recordTrackHistory(
  history: NowPlayingHistoryEntry[],
  track: NowPlayingTrack | MusicTrack
): NowPlayingHistoryEntry[] {
  const lastTrack = history[0];
  if (
    lastTrack?.name === track.name &&
    lastTrack.artist === track.artist &&
    Date.now() - lastTrack.playedAt < 60000
  ) {
    return history;
  }
  const next = [{ ...track, playedAt: Date.now() }, ...history];
  return next.length > MAX_HISTORY_SIZE ? next.slice(0, MAX_HISTORY_SIZE) : next;
}
