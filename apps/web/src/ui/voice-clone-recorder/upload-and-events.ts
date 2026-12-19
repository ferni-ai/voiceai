/**
 * Voice Clone Recorder Event Binding & Sample Upload
 *
 * @module voice-clone-recorder/upload-and-events
 */

import { t } from '../../i18n/index.js';
import type { CustomAgent } from '../../services/custom-agent.service.js';
import { createVoiceClone, uploadSampleToBackend } from '../../services/voice-clone-requests.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { MIN_SAMPLES_REQUIRED, RECORDING_PROMPTS, type VoiceSample } from './types.js';

const log = createLogger('VoiceCloneRecorder');

export interface RecorderListenerHandlers {
  onClose: () => void;
  onToggleRecording: () => void;
  onPrevPrompt: () => void;
  onNextPrompt: () => void;
  onSkipPrompt: () => void;
  getSamples: () => VoiceSample[];
  onDeleteSample: (index: number) => void;
  onSave: () => Promise<void>;
}

export function attachRecorderListeners(
  recorderModal: HTMLElement,
  handlers: RecorderListenerHandlers
): void {
  recorderModal.querySelectorAll('[data-action="close"]').forEach((btn) => {
    btn.addEventListener('click', handlers.onClose);
  });

  recorderModal
    .querySelector('.voice-clone-recorder-backdrop')
    ?.addEventListener('click', handlers.onClose);

  recorderModal
    .querySelector('[data-action="toggle-recording"]')
    ?.addEventListener('click', handlers.onToggleRecording);

  recorderModal
    .querySelector('[data-action="prev-prompt"]')
    ?.addEventListener('click', handlers.onPrevPrompt);

  recorderModal
    .querySelector('[data-action="next-prompt"]')
    ?.addEventListener('click', handlers.onNextPrompt);

  recorderModal
    .querySelector('[data-action="skip-prompt"]')
    ?.addEventListener('click', handlers.onSkipPrompt);

  recorderModal.querySelectorAll('[data-action="play-sample"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = parseInt((btn as HTMLElement).dataset.index ?? '0', 10);
      const sample = handlers.getSamples()[index];
      if (sample) {
        const audio = new Audio(sample.audioUrl);
        audio.play().catch((err) => log.error('Playback failed:', err));
        soundUI.play('click');
      }
    });
  });

  recorderModal.querySelectorAll('[data-action="delete-sample"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = parseInt((btn as HTMLElement).dataset.index ?? '0', 10);
      handlers.onDeleteSample(index);
      void import('../whisper.ui.js').then(({ toast }) => {
        toast.info(t('toasts.sampleDeleted'));
      });
    });
  });

  recorderModal.querySelector('[data-action="save"]')?.addEventListener('click', () => {
    void handlers.onSave();
  });

  const escHandler = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      handlers.onClose();
      document.removeEventListener('keydown', escHandler);
    }
  };
  document.addEventListener('keydown', escHandler);
}

export async function saveVoiceSamples(params: {
  recorderModal: HTMLElement | null;
  currentAgent: CustomAgent | null;
  samples: VoiceSample[];
  consentId: string | null;
  onSuccessClose: () => void;
}): Promise<void> {
  const { recorderModal, currentAgent, samples, consentId, onSuccessClose } = params;
  if (!currentAgent || samples.length < MIN_SAMPLES_REQUIRED) return;

  const { toast } = await import('../whisper.ui.js');
  const saveBtn = recorderModal?.querySelector('[data-action="save"]') as HTMLButtonElement | null;
  const originalContent = saveBtn?.innerHTML;
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = `
      <svg class="vcr-spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      ${t('voiceCloneRecorder.uploadingSamples')}
    `;
  }

  try {
    toast.info(t('toasts.uploadingVoiceSamples'));

    let lastUploadId: string | null = null;
    let uploadedCount = 0;

    for (const sample of samples) {
      const result = await uploadSampleToBackend(
        currentAgent.id,
        sample.audioBlob,
        sample.id,
        consentId
      );
      if (result) {
        lastUploadId = result.uploadId;
        uploadedCount++;
        log.debug(`Uploaded sample ${uploadedCount}/${samples.length}`);
      }
    }

    if (!lastUploadId || uploadedCount === 0) {
      throw new Error('No samples were successfully uploaded');
    }

    if (saveBtn) {
      saveBtn.innerHTML = `
        <svg class="vcr-spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
        </svg>
        ${t('voiceCloneRecorder.creatingClone')}
      `;
    }

    toast.info(t('toasts.creatingYourVoiceClone'));
    const cloneResult = await createVoiceClone(
      consentId,
      currentAgent.id,
      lastUploadId,
      currentAgent.displayName || currentAgent.name || 'User'
    );

    if (cloneResult) {
      toast.success(
        t(cloneResult.isSimulated ? 'toasts.voiceProfileCreatedDev' : 'toasts.voiceCloneCreated')
      );
      log.info('Voice clone created:', cloneResult.voiceId);
    } else {
      toast.warning(t('toasts.samplesSavedCloningFailed'));
    }

    onSuccessClose();
  } catch (err) {
    log.error('Failed to save voice samples:', err);
    toast.error(t('voiceCloneRecorder.cloneFailed'));

    if (saveBtn && originalContent) {
      saveBtn.disabled = samples.length < MIN_SAMPLES_REQUIRED;
      saveBtn.innerHTML = originalContent;
    }
  }
}

export function nextPromptIndexOnSkip(currentIndex: number): number {
  return currentIndex < RECORDING_PROMPTS.length - 1 ? currentIndex + 1 : 0;
}
