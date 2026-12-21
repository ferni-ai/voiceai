/**
 * Voice Clone Recorder Media Capture & Canvas Visualization
 *
 * @module voice-clone-recorder/audio-recorder
 */

import { t } from '../../i18n/index.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { formatDuration, getMimeType, type VcrCssTokens } from './types.js';

const log = createLogger('VoiceCloneRecorder');

export interface AudioRecorderSession {
  mediaRecorder: MediaRecorder | null;
  audioChunks: Blob[];
  audioContext: AudioContext | null;
  analyser: AnalyserNode | null;
  animationFrameId: number | null;
  currentStream: MediaStream | null;
}

export function createAudioRecorderSession(): AudioRecorderSession {
  return {
    mediaRecorder: null,
    audioChunks: [],
    audioContext: null,
    analyser: null,
    animationFrameId: null,
    currentStream: null,
  };
}

export interface StartRecordingCallbacks {
  getModal: () => HTMLElement | null;
  isRecording: () => boolean;
  setRecording: (active: boolean, startTime?: number) => void;
  getRecordingStartTime: () => number | null;
  onRecordingComplete: (audioChunks: Blob[]) => Promise<void>;
  onRecordingStarted: () => void;
  tokens: VcrCssTokens;
}

export async function startAudioRecording(
  session: AudioRecorderSession,
  callbacks: StartRecordingCallbacks
): Promise<void> {
  try {
    session.currentStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    session.audioContext = new AudioContext();
    session.analyser = session.audioContext.createAnalyser();
    session.analyser.fftSize = 256;
    const source = session.audioContext.createMediaStreamSource(session.currentStream);
    source.connect(session.analyser);

    const mimeType = getMimeType();
    session.mediaRecorder = new MediaRecorder(session.currentStream, { mimeType });
    session.audioChunks = [];

    session.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) {
        session.audioChunks.push(e.data);
      }
    };

    session.mediaRecorder.onstop = () => {
      void callbacks.onRecordingComplete(session.audioChunks);
    };

    session.mediaRecorder.start(100);
    callbacks.setRecording(true, Date.now());

    startCanvasVisualization(session, callbacks);
    callbacks.onRecordingStarted();

    soundUI.play('click');
    log.debug('Recording started');
  } catch (err) {
    log.error('Failed to start recording:', err);
    const { toast } = await import('../whisper.ui.js');
    toast.error(t('toasts.couldNotAccessMicrophone'));
  }
}

export function stopAudioRecording(
  session: AudioRecorderSession,
  isRecording: boolean,
  onStopped: () => void
): void {
  if (session.mediaRecorder && isRecording) {
    session.mediaRecorder.stop();
    onStopped();

    if (session.animationFrameId) {
      cancelAnimationFrame(session.animationFrameId);
      session.animationFrameId = null;
    }

    if (session.currentStream) {
      session.currentStream.getTracks().forEach((track) => track.stop());
      session.currentStream = null;
    }

    soundUI.play('click');
    log.debug('Recording stopped');
  }
}

function startCanvasVisualization(
  session: AudioRecorderSession,
  callbacks: StartRecordingCallbacks
): void {
  const modal = callbacks.getModal();
  const canvas = modal?.querySelector('#vcr-visualizer') as HTMLCanvasElement | null;
  if (!canvas || !session.analyser) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bufferLength = session.analyser.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);

  const draw = (): void => {
    if (!callbacks.isRecording()) return;

    session.animationFrameId = requestAnimationFrame(draw);
    session.analyser?.getByteFrequencyData(dataArray);

    const { width, height } = canvas;
    ctx.fillStyle = callbacks.tokens.c12;
    ctx.fillRect(0, 0, width, height);

    const barWidth = (width / bufferLength) * 2.5;
    let x = 0;

    for (let i = 0; i < bufferLength; i++) {
      const value = dataArray[i] ?? 0;
      const barHeight = (value / 255) * height * 0.8;
      const hue = 100 + (value / 255) * 30;
      ctx.fillStyle = callbacks.tokens.barColor(hue);
      ctx.fillRect(x, height - barHeight, barWidth, barHeight);
      x += barWidth + 1;
    }

    const startTime = callbacks.getRecordingStartTime();
    const timeEl = callbacks.getModal()?.querySelector('#vcr-time');
    if (timeEl && startTime) {
      timeEl.textContent = formatDuration((Date.now() - startTime) / 1000);
    }
  };

  draw();
}
