/**
 * Dev Panel Music Animations & Real-Time Music Player Diagnostics
 */

import { apiGet, apiPost } from '../../../utils/api.js';
import { isUnavailable, unavailableReason, type Unavailable } from '../../../utils/unavailable.js';
import { avatarFeedback } from '../../avatar-feedback.ui.js';
import { ICONS } from '../icons.js';
import { log } from '../state.js';

export interface MusicStatus {
  initialized: boolean;
  isPlaying: boolean;
  currentTrack?: { name: string; artist: string };
  volume: number;
  isDucked: boolean;
  isAmbient: boolean;
  queueLength: number;
  itunesAvailable: boolean;
  spotifyStatus?: {
    configured: boolean;
    linked: boolean;
    accessToken: boolean;
    deviceConnected: boolean;
  };
}

export function triggerMusicAction(action: string): void {
  switch (action) {
    case 'start-music':
      void (async () => {
        const { nowPlayingUI } = await import('../../now-playing.ui.js');
        const { waveformUI } = await import('../../waveform.ui.js');

        avatarFeedback.musicPresence();
        waveformUI.setMusicPlaying(true);

        nowPlayingUI.show({
          name: 'Test Track',
          artist: 'Dev Panel',
          duration: 30000,
          isAmbient: false,
          isOurSong: false,
        });

        log.info('Started music visualization with Now Playing UI');
      })();
      break;

    case 'stop-music':
      void (async () => {
        const { nowPlayingUI } = await import('../../now-playing.ui.js');
        const { waveformUI } = await import('../../waveform.ui.js');

        avatarFeedback.stopDancing();
        waveformUI.setMusicPlaying(false);
        nowPlayingUI.hide();

        log.info('Stopped music and hid Now Playing UI');
      })();
      break;

    case 'duck-music':
      avatarFeedback.ducking();
      log.info('Music ducking (simulating agent speech)');
      break;

    case 'unduck-music':
      avatarFeedback.unduck();
      log.info('Music unduck');
      break;

    case 'our-song':
      void testOurSong();
      break;
  }
}

export async function testOurSong(): Promise<void> {
  const { nowPlayingUI } = await import('../../now-playing.ui.js');
  const { waveformUI } = await import('../../waveform.ui.js');

  nowPlayingUI.show({
    name: 'Here Comes the Sun',
    artist: 'The Beatles',
    duration: 180000,
    isAmbient: false,
    isOurSong: true,
    ourSongContext: 'When you got the job offer',
  });

  avatarFeedback.musicPresence();
  waveformUI.setMusicPlaying(true);

  log.info('Testing "Our Song" feature - showing shared memory indicator');
}

/** The music status, or why it could not be read (apiGet reports a network error as status 0). */
export async function fetchMusicStatus(): Promise<MusicStatus | Unavailable> {
  const response = await apiGet<MusicStatus>('/api/music/status');
  return response.ok && response.data
    ? response.data
    : { unavailable: unavailableReason(response.status) };
}

export async function updateMusicStatusDisplay(): Promise<void> {
  const statusContainer = document.getElementById('dev-music-status');
  if (!statusContainer) return;

  const status = await fetchMusicStatus();

  if (isUnavailable(status)) {
    statusContainer.innerHTML = `
      <div class="dev-music-status__grid">
        <div class="dev-music-status__item dev-music-status__item--warning">
          <span class="dev-music-status__label">Status</span>
          <span class="dev-music-status__value">Status API ${status.unavailable}</span>
        </div>
        <div class="dev-music-status__item">
          <span class="dev-music-status__label">Note</span>
          <span class="dev-music-status__value">Music player runs in voice agent</span>
        </div>
      </div>
    `;
    return;
  }

  const statusClass = status.initialized
    ? 'dev-music-status__item--success'
    : 'dev-music-status__item--error';
  const playingClass = status.isPlaying ? 'dev-music-status__item--success' : '';
  const itunesClass = status.itunesAvailable
    ? 'dev-music-status__item--success'
    : 'dev-music-status__item--error';

  let spotifyHtml = '';
  if (status.spotifyStatus) {
    const spotifyClass = status.spotifyStatus.linked
      ? 'dev-music-status__item--success'
      : 'dev-music-status__item--warning';
    spotifyHtml = `
      <div class="dev-music-status__item ${spotifyClass}">
        <span class="dev-music-status__label">Spotify</span>
        <span class="dev-music-status__value">${
          status.spotifyStatus.linked
            ? `${ICONS.check} Linked` +
              (status.spotifyStatus.deviceConnected ? ' + Device' : ' (No Device)')
            : 'Not Linked'
        }</span>
      </div>
    `;
  }

  statusContainer.innerHTML = `
    <div class="dev-music-status__grid">
      <div class="dev-music-status__item ${statusClass}">
        <span class="dev-music-status__label">Player</span>
        <span class="dev-music-status__value">${status.initialized ? `${ICONS.check} Ready` : `${ICONS.x} Not Init`}</span>
      </div>
      <div class="dev-music-status__item ${playingClass}">
        <span class="dev-music-status__label">Playing</span>
        <span class="dev-music-status__value">${status.isPlaying ? `${ICONS.play} Yes` : `${ICONS.stop} No`}</span>
      </div>
      <div class="dev-music-status__item">
        <span class="dev-music-status__label">Volume</span>
        <span class="dev-music-status__value">${Math.round(status.volume * 100)}%${status.isDucked ? ' (ducked)' : ''}</span>
      </div>
      <div class="dev-music-status__item ${itunesClass}">
        <span class="dev-music-status__label">iTunes</span>
        <span class="dev-music-status__value">${status.itunesAvailable ? `${ICONS.check} Available` : `${ICONS.x} Down`}</span>
      </div>
      ${spotifyHtml}
      ${
        status.currentTrack
          ? `
        <div class="dev-music-status__item dev-music-status__item--full">
          <span class="dev-music-status__label">Now Playing</span>
          <span class="dev-music-status__value">${status.currentTrack.name} - ${status.currentTrack.artist}</span>
        </div>
      `
          : ''
      }
    </div>
  `;
}

export async function handleMusicStatusAction(action: string): Promise<void> {
  switch (action) {
    case 'refresh-status':
      await updateMusicStatusDisplay();
      log.info('Refreshed music status');
      break;

    case 'test-itunes':
      try {
        const response = await apiPost<{
          success?: boolean;
          track?: { name: string; artist: string };
          error?: string;
        }>('/api/music/test-itunes', {});
        const result = response.ok && response.data ? response.data : { success: false };
        if (result.success) {
          log.info({ track: result.track }, 'iTunes API working');
          alert(`iTunes API working.\n\nFound: ${result.track?.name} by ${result.track?.artist}`);
        } else {
          log.warn({ error: result.error }, 'iTunes API failed');
          alert(`iTunes API failed\n\n${result.error ?? unavailableReason(response.status)}`);
        }
      } catch (e) {
        log.error({ error: e }, 'iTunes test failed');
        alert('iTunes test failed - check console');
      }
      break;

    case 'test-spotify':
      try {
        const response = await apiGet<{
          configured?: boolean;
          linked?: boolean;
          deviceConnected?: boolean;
        }>('/spotify/status');
        if (!response.ok || !response.data) {
          alert(`Spotify status ${unavailableReason(response.status)}`);
          break;
        }
        const result = response.data;
        const yesNo = (v?: boolean): string => (v ? 'yes' : 'no');
        alert(
          `Spotify Status:\n\nConfigured: ${yesNo(result.configured)}\nLinked: ${yesNo(result.linked)}\nDevice Connected: ${yesNo(result.deviceConnected)}`
        );
        log.info({ status: result }, 'Spotify status check');
      } catch (e) {
        log.error({ error: e }, 'Spotify check failed');
        alert('Spotify check failed - check console');
      }
      break;

    default:
      log.warn({ action }, 'Unknown music status action');
  }
}
