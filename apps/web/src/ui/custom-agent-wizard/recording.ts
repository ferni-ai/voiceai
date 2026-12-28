/**
 * Custom Agent Wizard Voice Sample Recording & Upload
 *
 * @module custom-agent-wizard/recording
 */

import { t } from '../../i18n/index.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { wizardState } from './state.js';

const log = createLogger('CustomAgentWizard');

export async function toggleRecording(onRenderStep: () => void): Promise<void> {
  if (wizardState.isRecording) {
    stopRecording();
  } else {
    await startRecording(onRenderStep);
  }
}

export async function startRecording(onRenderStep: () => void): Promise<void> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    wizardState.mediaRecorder = recorder;
    wizardState.audioChunks = [];

    recorder.ondataavailable = (e) => {
      wizardState.audioChunks.push(e.data);
    };

    recorder.onstop = () => {
      wizardState.recordedAudioBlob = new Blob(wizardState.audioChunks, { type: 'audio/webm' });
      onRenderStep();
    };

    recorder.start();
    wizardState.isRecording = true;

    const recordBtn = wizardState.wizardModal?.querySelector('#record-btn');
    if (recordBtn) {
      recordBtn.textContent = t('ui.customagentwizard.stopRecording');
      recordBtn.classList.add('recording-btn--stop');
    }
    const circle = wizardState.wizardModal?.querySelector('.recording-circle');
    circle?.classList.add('recording');

    soundUI.play('click');
  } catch (error) {
    log.error('Failed to start recording:', error);
    const { toast } = await import('../whisper.ui.js');
    toast.error(t('toasts.couldNotAccessMicrophone'));
  }
}

export function stopRecording(): void {
  const { mediaRecorder } = wizardState;
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
    mediaRecorder.stream.getTracks().forEach((track) => track.stop());
  }
  wizardState.isRecording = false;
}

export function clearRecording(onRenderStep: () => void): void {
  wizardState.recordedAudioBlob = null;
  wizardState.audioChunks = [];
  onRenderStep();
}

export function handleAudioUpload(e: Event, onRenderStep: () => void): void {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];

  if (file) {
    wizardState.recordedAudioBlob = file;
    onRenderStep();
    soundUI.play('success');
  }
}
