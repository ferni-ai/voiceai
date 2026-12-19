/**
 * Voice Clone Recorder UI
 *
 * Thin facade orchestrating modal lifecycle, prompt navigation, and recording
 * state while delegating audio capture, sample uploads, markup rendering, and
 * verbatim styles to ./voice-clone-recorder/.
 *
 * @module voice-clone-recorder.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { getCustomAgent, type CustomAgent } from '../services/custom-agent.service.js';
import { createLogger } from '../utils/logger.js';
import { soundUI } from './sound.ui.js';
import { askVoiceConsent } from './voice-consent-step.ui.js';
import {
  createAudioRecorderSession,
  startAudioRecording,
  stopAudioRecording,
} from './voice-clone-recorder/audio-recorder.js';
import { renderVoiceCloneRecorderModal } from './voice-clone-recorder/render.js';
import { getVcrControlStyles } from './voice-clone-recorder/styles-controls.js';
import { getVcrSampleStyles } from './voice-clone-recorder/styles-samples.js';
import { getVcrShellStyles } from './voice-clone-recorder/styles-shell.js';
import {
  assessQuality,
  getMimeType,
  RECORD_ICON,
  RECORDING_PROMPTS,
  STOP_ICON,
  type VcrCssTokens,
  type VoiceSample,
} from './voice-clone-recorder/types.js';
import {
  attachRecorderListeners,
  nextPromptIndexOnSkip,
  saveVoiceSamples,
} from './voice-clone-recorder/upload-and-events.js';

const log = createLogger('VoiceCloneRecorder');

const VCR_CSS_TOKENS: VcrCssTokens = {
  c1: 'rgba(44, 37, 32, 0.75)',
  c2: 'var(--color-bg-elevated, #1a1a2e)',
  c3: 'var(--color-border-subtle, rgba(255,255,255,0.1))',
  c4: 'var(--color-accent, #4a6741)',
  c5: '#6b8f5e',
  c6: 'var(--color-semantic-error, #ef4444)',
  c7: '#3d5a35',
  c8: '#ef4444',
  c9: '#dc2626',
  c10: 'var(--color-semantic-success, #22c55e)',
  c11: 'var(--color-semantic-warning, #eab308)',
  c12: 'rgba(26, 26, 46, 0.3)',
  s1: '0 2px 8px rgba(0,0,0,0.5)',
  s2: '0 4px 20px rgba(74, 103, 65, 0.4)',
  s3: '0 6px 24px rgba(74, 103, 65, 0.5)',
  s4: '0 4px 20px rgba(239, 68, 68, 0.4)',
  s5: '0 4px 32px rgba(239, 68, 68, 0.6)',
  d1: '1.5s',
  d2: '1s',
  fs07: '0.7rem',
  fs075: '0.75rem',
  fs08: '0.8rem',
  fs085: '0.85rem',
  fs09: '0.9rem',
  fs10: '1rem',
  fs11: '1.1rem',
  fs12: '1.2rem',
  fs15: '1.5rem',
  barColor: (hue: number) => `hsl(${hue}, 60%, 50%)`,
};

let recorderModal: HTMLElement | null = null;
let currentAgent: CustomAgent | null = null;
let samples: VoiceSample[] = [];
let currentPromptIndex = 0;
let consentId: string | null = null;
let isRecording = false;
let recordingStartTime: number | null = null;
const audioSession = createAudioRecorderSession();

function buildStyles(): string {
  return `${getVcrShellStyles(VCR_CSS_TOKENS)}\n\n${getVcrControlStyles(VCR_CSS_TOKENS)}\n\n${getVcrSampleStyles(VCR_CSS_TOKENS)}`;
}

const render = (): string =>
  renderVoiceCloneRecorderModal({
    currentAgent,
    samples,
    currentPromptIndex,
    isRecording,
    recordingStartTime,
  });

async function handleRecordingComplete(audioChunks: Blob[]): Promise<void> {
  const audioBlob = new Blob(audioChunks, { type: getMimeType() });
  const audioUrl = URL.createObjectURL(audioBlob);
  const duration = recordingStartTime ? (Date.now() - recordingStartTime) / 1000 : 0;
  const quality = assessQuality(duration, 0.5);

  const currentPrompt = RECORDING_PROMPTS[currentPromptIndex];
  if (!currentPrompt) return;

  samples.push({
    id: `sample-${Date.now()}`,
    promptId: currentPrompt.id,
    audioBlob,
    audioUrl,
    duration,
    quality,
    recordedAt: new Date().toISOString(),
  });

  if (currentPromptIndex < RECORDING_PROMPTS.length - 1) {
    currentPromptIndex++;
  }

  updateUI();

  const { toast } = await import('./whisper.ui.js');
  const keys = {
    excellent: 'voiceCloneRecorder.sampleRecordedExcellent',
    good: 'voiceCloneRecorder.sampleRecordedGood',
    poor: 'voiceCloneRecorder.sampleRecordedPoor',
  } as const;
  toast.success(t(keys[quality]));
}

function updateRecordingUI(): void {
  const recordBtn = recorderModal?.querySelector('#vcr-record-btn');
  const timeEl = recorderModal?.querySelector('#vcr-time');
  if (recordBtn) {
    recordBtn.className = `vcr-record-btn ${isRecording ? 'recording' : 'idle'}`;
    recordBtn.innerHTML = isRecording ? STOP_ICON : RECORD_ICON;
  }
  if (timeEl) timeEl.className = `vcr-recording-time ${isRecording ? 'recording' : ''}`;
}

function updateUI(): void {
  if (!recorderModal) return;
  const container = recorderModal.querySelector('.voice-clone-recorder-overlay');
  if (container) {
    container.innerHTML = render()
      .replace('<div class="voice-clone-recorder-overlay">', '')
      .replace('</div>', '');
  }
  const modal = recorderModal.querySelector('.voice-clone-recorder-modal');
  if (!modal) return;
  const newModal = document.createElement('div');
  newModal.innerHTML = render();
  const newContent = newModal.querySelector('.voice-clone-recorder-modal');
  if (newContent) {
    modal.innerHTML = newContent.innerHTML;
    bindListeners();
  }
}

function bindListeners(): void {
  if (!recorderModal) return;
  attachRecorderListeners(recorderModal, {
    onClose: closeVoiceCloneRecorder,
    onToggleRecording: () => {
      if (isRecording) {
        stopAudioRecording(audioSession, isRecording, () => {
          isRecording = false;
        });
      } else {
        void startAudioRecording(audioSession, {
          getModal: () => recorderModal,
          isRecording: () => isRecording,
          setRecording: (active, startTime) => {
            isRecording = active;
            if (startTime !== undefined) recordingStartTime = startTime;
          },
          getRecordingStartTime: () => recordingStartTime,
          onRecordingComplete: handleRecordingComplete,
          onRecordingStarted: updateRecordingUI,
          tokens: VCR_CSS_TOKENS,
        });
      }
    },
    onPrevPrompt: () => {
      if (currentPromptIndex > 0) {
        currentPromptIndex--;
        updateUI();
        soundUI.play('click');
      }
    },
    onNextPrompt: () => {
      if (currentPromptIndex < RECORDING_PROMPTS.length - 1) {
        currentPromptIndex++;
        updateUI();
        soundUI.play('click');
      }
    },
    onSkipPrompt: () => {
      currentPromptIndex = nextPromptIndexOnSkip(currentPromptIndex);
      updateUI();
      soundUI.play('click');
    },
    getSamples: () => samples,
    onDeleteSample: (index) => {
      samples.splice(index, 1);
      updateUI();
    },
    onSave: () =>
      saveVoiceSamples({
        recorderModal,
        currentAgent,
        samples,
        consentId,
        onSuccessClose: closeVoiceCloneRecorder,
      }),
  });
}

export async function openVoiceCloneRecorder(agentId: string): Promise<void> {
  log.debug('Opening Voice Clone Recorder for agent:', agentId);
  closeVoiceCloneRecorder();

  currentAgent = await getCustomAgent(agentId);
  if (!currentAgent) {
    log.error('Agent not found:', agentId);
    const { toast } = await import('./whisper.ui.js');
    toast.error(t('voiceCloneRecorder.agentNotFound'));
    return;
  }

  samples = [];
  currentPromptIndex = 0;
  isRecording = false;

  if (!document.querySelector('#voice-clone-recorder-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'voice-clone-recorder-styles';
    styleEl.textContent = buildStyles();
    document.head.appendChild(styleEl);
  }

  consentId = await askVoiceConsent(agentId, currentAgent.displayName || currentAgent.name);
  if (!consentId) return void (currentAgent = null);
  recorderModal = document.createElement('div');
  recorderModal.innerHTML = render();
  document.body.appendChild(recorderModal);

  requestAnimationFrame(() => {
    recorderModal?.querySelector('.voice-clone-recorder-modal')?.classList.add('visible');
  });
  requestAnimationFrame(() => {
    const canvas = recorderModal?.querySelector('#vcr-visualizer') as HTMLCanvasElement | null;
    const rect = canvas?.parentElement?.getBoundingClientRect();
    if (canvas && rect) {
      canvas.width = rect.width;
      canvas.height = rect.height;
    }
  });

  bindListeners();
  soundUI.play('open');
}

export function closeVoiceCloneRecorder(): void {
  stopAudioRecording(audioSession, isRecording, () => {
    isRecording = false;
  });
  if (!recorderModal) return;

  recorderModal.querySelector('.voice-clone-recorder-modal')?.classList.remove('visible');
  setTimeout(() => {
    samples.forEach((s) => URL.revokeObjectURL(s.audioUrl));
    samples = [];
    recorderModal?.remove();
    recorderModal = null;
    currentAgent = null;
    consentId = null;
  }, DURATION.SLOW);

  soundUI.play('close');
}

export { openVoiceCloneRecorder as openVoiceRecorder };
