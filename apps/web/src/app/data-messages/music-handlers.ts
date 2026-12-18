/**
 * Music Event Handlers
 *
 * Coordinates MusicStateManager, audio ducking, Now Playing UI, and avatar music reactions.
 */

import { delightService } from '../../services/delight.service.js';
import { connectionService } from '../../services/index.js';
import { getMusicAudioController } from '../../services/music-audio.controller.js';
import { getMusicStateManager } from '../../services/music-state-manager.js';
import type { MusicEvent } from '../../types/events.js';
import { avatarFeedback } from '../../ui/avatar-feedback.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { nowPlayingUI } from '../../ui/now-playing.ui.js';
import { waveformUI } from '../../ui/waveform.ui.js';
import { createLogger } from '../../utils/logger.js';

const log = createLogger('DataMessageHandlers');

function sendMusicControl(
  action: 'pause' | 'resume' | 'skip',
  label: string,
  haptic: 'light' | 'medium'
): void {
  log.info(`🎵 Music ${label} button clicked`);
  const room = connectionService.getRoom();
  if (room?.localParticipant) {
    const message = JSON.stringify({ type: 'music_control', action });
    void room.localParticipant.publishData(new TextEncoder().encode(message), {
      reliable: true,
    });
    delightService.haptic(haptic);
  } else {
    log.warn(`🎵 Cannot ${action} - no LiveKit room connection`);
  }
}

function createMusicCallbacks() {
  return {
    onVolumeChange: (volume: number) => getMusicAudioController().setListenerVolume(volume),
    onPause: () => sendMusicControl('pause', 'pause', 'light'),
    onResume: () => sendMusicControl('resume', 'play', 'light'),
    onSkip: () => sendMusicControl('skip', 'skip', 'medium'),
  };
}

function handleMusicPlaying(event: MusicEvent): void {
  avatarFeedback.musicPresence();
  waveformUI.setMusicPlaying(true);
  delightService.haptic('light');

  if (event.isAmbient) {
    ferniExpressions.setExpression('empathetic', 300, 3000);
  } else {
    ferniExpressions.delight();
    setTimeout(() => {
      ferniExpressions.happy(5000);
    }, 1000);
  }

  if (event.trackName) {
    nowPlayingUI.show({
      name: event.trackName,
      artist: event.artistName ? event.artistName : 'Unknown Artist',
      duration: event.duration,
      albumArt: event.albumArt,
      isAmbient: event.isAmbient,
      isOurSong: event.isOurSong,
      ourSongContext: event.ourSongContext,
    });
    nowPlayingUI.setCallbacks(createMusicCallbacks());
  }

  log.info('🎧 Music playing:', { track: event.trackName, isAmbient: event.isAmbient });
}

function handleMusicNonPlayingState(event: MusicEvent): void {
  if (event.state === 'changing') {
    avatarFeedback.fading();
    nowPlayingUI.updateState('changing');
    ferniExpressions.curious();
    delightService.haptic('light');
    log.info('🎧 Music changing - DJ crossfade in progress');
  } else if (event.state === 'ducking') {
    const controller = getMusicAudioController();
    const diagnostics = controller.getDuckingDiagnostics();
    log.info('🎚️ Ducking requested - diagnostics:', diagnostics);

    const duckingSuccess = controller.duckFromBackend();
    if (!duckingSuccess) {
      log.warn('🎚️ ⚠️ DUCKING FAILED - no track attached! Audio will NOT be ducked.');
    }

    avatarFeedback.ducking();
    nowPlayingUI.updateState('ducking');
    log.debug('🎧 Music ducking (agent speaking)');
  } else if (event.state === 'fading') {
    avatarFeedback.fading();
    nowPlayingUI.updateState('fading');
    ferniExpressions.setExpression('happy', 400, 3000);
    log.info('🎧 Music fading out - DJ outro starting');
  } else if (event.state === 'paused') {
    avatarFeedback.stopDancing();
    nowPlayingUI.updateState('paused');
    ferniExpressions.curious();
    log.info('🎧 Music paused');
  } else if (event.state === 'stopped' || event.state === 'idle') {
    log.info('🎧 Music stopped/idle - hiding Now Playing UI', {
      state: event.state,
      wasAmbient: event.isAmbient,
    });

    avatarFeedback.stopDancing();
    waveformUI.setMusicPlaying(false);

    if (!event.isAmbient) {
      ferniExpressions.setExpression('empathetic', 300, 2000);
    }

    nowPlayingUI.hide();
    log.info('🎧 Now Playing UI hidden');
  } else {
    log.warn('🎧 Unknown music state received:', { state: event.state });
    nowPlayingUI.updateState(event.state);
  }
}

/**
 * Handle music events from the agent.
 */
export function handleMusic(event: MusicEvent): void {
  log.info('🎧 Music event received:', { state: event.state, track: event.trackName });

  const musicStateManager = getMusicStateManager();
  musicStateManager.initialize();
  musicStateManager.handleStateChange(event);

  if (event.state === 'playing') {
    connectionService.expectMusicTrack();
    getMusicAudioController().unduckFromBackend();
    log.info('🎚️ Music playing - requesting track re-attachment for ducking');
    connectionService.reattachMusicTrackForDucking();
  }

  document.dispatchEvent(
    new CustomEvent('ferni:music-state', {
      detail: { state: event.state, isAmbient: event.isAmbient, trackName: event.trackName },
    })
  );

  if (event.state === 'playing') {
    handleMusicPlaying(event);
  } else {
    handleMusicNonPlayingState(event);
  }
}
