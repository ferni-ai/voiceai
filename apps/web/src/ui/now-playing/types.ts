/**
 * Now Playing UI Types
 *
 * @module ui/now-playing/types
 */

export interface NowPlayingTrack {
  name: string;
  artist: string;
  duration?: number;
  albumArt?: string;
  isAmbient?: boolean;
  isOurSong?: boolean;
  ourSongContext?: string;
}

export interface NowPlayingCallbacks {
  onSkip?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onVolumeChange?: (volume: number) => void;
  onFavorite?: (track: NowPlayingTrack) => void;
}

export type NowPlayingHistoryEntry = NowPlayingTrack & { playedAt: number };

export interface NowPlayingCssTokens {
  cHeart: string;
  cHeartBg: string;
  cHeartGlow: string;
  ds2: string;
  ds3: string;
  ds8: string;
  ds10: string;
  d015: string;
  d03: string;
  d05: string;
  d12: string;
  d18: string;
  d2: string;
  d3: string;
  fs10: string;
  fs11: string;
  fs14: string;
  imp: string;
}

export interface NowPlayingEventHandlers {
  isCollapsed: () => boolean;
  isVisible: () => boolean;
  getCurrentTrack: () => NowPlayingTrack | null;
  getCallbacks: () => NowPlayingCallbacks;
  expand: () => void;
  hide: () => void;
  startAutoCollapseTimer: () => void;
  clearAutoCollapseTimer: () => void;
}
