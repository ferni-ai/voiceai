/**
 * Now Playing UI - Compact Music Indicator
 *
 * Thin facade orchestrating the floating Now Playing pill and delegating
 * DOM templates, event bindings, waveform animation, and verbatim styles
 * to ./now-playing/.
 *
 * @module ui/now-playing
 */

import { DURATION } from '../config/animation-constants.js';
import {
  getMusicStateManager,
  type MusicStateEvent,
  type MusicTrack,
} from '../services/music-state-manager.js';
import type { MusicPlaybackState } from '../types/events.js';
import { createLogger } from '../utils/logger.js';
import {
  animateNowPlayingCollapse,
  animateNowPlayingEnter,
  animateNowPlayingExit,
  createNowPlayingContainer,
  updateNowPlayingProgressDom,
  updateNowPlayingTrackDom,
} from './now-playing/dom.js';
import {
  applyPlaybackStateClasses,
  dispatchMusicStateEvent,
  recordTrackHistory,
} from './now-playing/events.js';
import { getNowPlayingLayoutStyles } from './now-playing/styles-layout.js';
import { getNowPlayingModeStyles } from './now-playing/styles-modes.js';
import { getNowPlayingStateStyles } from './now-playing/styles-states.js';
import type {
  NowPlayingCallbacks,
  NowPlayingCssTokens,
  NowPlayingHistoryEntry,
  NowPlayingTrack,
} from './now-playing/types.js';
import { startWaveformAnimation, stopWaveformAnimation } from './now-playing/waveform.js';

export type { NowPlayingCallbacks, NowPlayingTrack };

const log = createLogger('NowPlaying');

const NOW_PLAYING_CSS_TOKENS: NowPlayingCssTokens = {
  cHeart: '#e85d75',
  cHeartBg: 'rgba(232, 93, 117, 0.08)',
  cHeartGlow: 'rgba(232, 93, 117, 0.15)',
  ds2: 'drop-shadow(0 0 2px rgba(232, 93, 117, 0.4))',
  ds3: 'drop-shadow(0 0 3px rgba(232, 93, 117, 0.5))',
  ds8: 'drop-shadow(0 0 8px rgba(232, 93, 117, 0.8))',
  ds10: 'drop-shadow(0 0 10px rgba(232, 93, 117, 0.9))',
  d015: '0.15s',
  d03: '0.3s',
  d05: '0.5s',
  d12: '1.2s',
  d18: '1.8s',
  d2: '2s',
  d3: '3s',
  fs10: '10px',
  fs11: '11px',
  fs14: '14px',
  imp: '!important',
};

const AUTO_COLLAPSE_DELAY_MS = 4000;

class NowPlayingUI {
  private container: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private isCollapsed = false;
  private currentTrack: NowPlayingTrack | null = null;
  private _currentState: MusicPlaybackState = 'idle';
  private progressInterval: ReturnType<typeof setInterval> | null = null;
  private startTime: number | null = null;
  private _callbacks: NowPlayingCallbacks = {};
  private waveformBars: HTMLElement[] = [];
  private autoCollapseTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private trackHistory: NowPlayingHistoryEntry[] = [];
  private unsubscribeStateManager: (() => void) | null = null;

  initialize(): void {
    if (this.container) return;
    document.querySelectorAll('.now-playing').forEach((el) => el.remove());
    document.querySelectorAll('#now-playing-styles').forEach((el) => el.remove());

    this.injectStyles();
    const created = createNowPlayingContainer({
      isCollapsed: () => this.isCollapsed,
      isVisible: () => this.isVisible,
      getCurrentTrack: () => this.currentTrack,
      getCallbacks: () => this._callbacks,
      expand: () => this.expand(),
      hide: () => this.hide(),
      startAutoCollapseTimer: () => this.startAutoCollapseTimer(),
      clearAutoCollapseTimer: () => this.clearAutoCollapseTimer(),
    });
    this.container = created.container;
    this.waveformBars = created.waveformBars;

    const stateManager = getMusicStateManager();
    stateManager.initialize();
    this.unsubscribeStateManager = stateManager.subscribe((e: MusicStateEvent) =>
      dispatchMusicStateEvent(e, this._currentState, {
        updateState: (s) => this.updateState(s),
        show: (track) => this.show(track),
        hide: () => this.hide(),
      })
    );
    log.debug('Now Playing UI initialized');
  }

  setCallbacks(callbacks: NowPlayingCallbacks): void {
    this._callbacks = callbacks;
  }

  getCallbacks(): NowPlayingCallbacks {
    return this._callbacks;
  }

  getState(): MusicPlaybackState {
    return this._currentState;
  }

  isShowing(): boolean {
    return this.isVisible;
  }

  getCurrentTrack(): NowPlayingTrack | null {
    return this.currentTrack;
  }

  getHistory(): NowPlayingHistoryEntry[] {
    return [...this.trackHistory];
  }

  clearHistory(): void {
    this.trackHistory = [];
  }

  show(track: NowPlayingTrack | MusicTrack): void {
    this.initialize();
    if (!this.container) return;

    this.currentTrack = track;
    this.startTime = Date.now();
    this.trackHistory = recordTrackHistory(this.trackHistory, track);
    updateNowPlayingTrackDom(this.container, track);
    startWaveformAnimation(this.waveformBars);
    this.startProgressTracking();
    this.expand();
    this.startAutoCollapseTimer();

    if (!this.isVisible) {
      this.container.classList.add('now-playing--visible');
      this.isVisible = true;
      animateNowPlayingEnter(this.container);
      log.debug('Now Playing shown', { track: track.name, artist: track.artist });
    } else {
      log.debug('Now Playing updated', { track: track.name, artist: track.artist });
    }
  }

  hide(): void {
    if (!this.container || !this.isVisible) return;

    log.info('Now Playing hiding', { track: this.currentTrack?.name });
    this.clearAutoCollapseTimer();
    stopWaveformAnimation(this.waveformBars);
    this.stopProgressTracking();
    animateNowPlayingExit(this.container);

    setTimeout(() => {
      this.container?.classList.remove('now-playing--visible', 'now-playing--collapsed');
      this.isVisible = false;
      this.isCollapsed = false;
      this.currentTrack = null;
      this.startTime = null;
      this._currentState = 'idle';
    }, DURATION.NORMAL);
  }

  updateState(state: MusicPlaybackState): void {
    const previousState = this._currentState;
    this._currentState = state;
    log.debug('Music state update', { from: previousState, to: state });
    if (!this.container) return;
    applyPlaybackStateClasses(this.container, this.waveformBars, state, () => this.hide());
  }

  private collapse(): void {
    if (!this.container || this.isCollapsed) return;
    this.isCollapsed = true;
    this.container.classList.add('now-playing--collapsed');
    animateNowPlayingCollapse(this.container);
    log.debug('Now Playing collapsed');
  }

  private expand(): void {
    if (!this.container) return;
    if (this.isCollapsed) log.debug('Now Playing expanded');
    this.isCollapsed = false;
    this.container.classList.remove('now-playing--collapsed');
  }

  private startAutoCollapseTimer(): void {
    this.clearAutoCollapseTimer();
    this.autoCollapseTimeoutId = setTimeout(() => {
      if (this.isVisible && !this.isCollapsed) this.collapse();
    }, AUTO_COLLAPSE_DELAY_MS);
  }

  private clearAutoCollapseTimer(): void {
    if (!this.autoCollapseTimeoutId) return;
    clearTimeout(this.autoCollapseTimeoutId);
    this.autoCollapseTimeoutId = null;
  }

  markAsOurSong(context?: string): void {
    if (!this.currentTrack || !this.container) return;
    this.currentTrack.isOurSong = true;
    this.currentTrack.ourSongContext = context;
    updateNowPlayingTrackDom(this.container, this.currentTrack);
    log.debug('Track marked as "our song"', { track: this.currentTrack.name, context });
  }

  private injectStyles(): void {
    if (document.getElementById('now-playing-styles')) return;
    const styles = document.createElement('style');
    styles.id = 'now-playing-styles';
    styles.textContent = `${getNowPlayingLayoutStyles(NOW_PLAYING_CSS_TOKENS)}\n${getNowPlayingStateStyles(NOW_PLAYING_CSS_TOKENS)}\n${getNowPlayingModeStyles(NOW_PLAYING_CSS_TOKENS)}`;
    document.head.appendChild(styles);
    this.styleElement = styles;
  }

  private startProgressTracking(): void {
    if (!this.currentTrack?.duration) return;
    this.progressInterval = setInterval(() => {
      if (this.container && this.currentTrack?.duration && this.startTime) {
        updateNowPlayingProgressDom(this.container, this.currentTrack.duration, this.startTime);
      }
    }, 500);
  }

  private stopProgressTracking(): void {
    if (!this.progressInterval) return;
    clearInterval(this.progressInterval);
    this.progressInterval = null;
  }

  destroy(): void {
    log.debug('Now Playing UI destroying');
    stopWaveformAnimation(this.waveformBars);
    this.stopProgressTracking();
    this.clearAutoCollapseTimer();
    this.unsubscribeStateManager?.();
    this.unsubscribeStateManager = null;
    this.container?.remove();
    this.styleElement?.remove();
    this.container = this.styleElement = null;
    this.isVisible = this.isCollapsed = false;
    this._currentState = 'idle';
  }
}

let instance: NowPlayingUI | null = null;

export function getNowPlayingUI(): NowPlayingUI {
  instance ??= new NowPlayingUI();
  return instance;
}

export function resetNowPlayingUI(): void {
  instance?.destroy();
  instance = null;
}

export const nowPlayingUI = {
  get: getNowPlayingUI,
  reset: resetNowPlayingUI,
  show: (track: NowPlayingTrack) => getNowPlayingUI().show(track),
  hide: () => getNowPlayingUI().hide(),
  updateState: (state: MusicPlaybackState) => getNowPlayingUI().updateState(state),
  setCallbacks: (callbacks: NowPlayingCallbacks) => getNowPlayingUI().setCallbacks(callbacks),
  getHistory: () => getNowPlayingUI().getHistory(),
  clearHistory: () => getNowPlayingUI().clearHistory(),
};

export default nowPlayingUI;
