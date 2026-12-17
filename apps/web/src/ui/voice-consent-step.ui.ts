/**
 * The spoken consent before any voice sample is recorded (server:
 * api/custom-agent/voice-consent-routes.ts). The person says whose voice it is, then reads
 * a short statement aloud; the server checks the reading and hands back a consent id that
 * the samples and the clone are recorded under. Shown by the voice clone recorder, which
 * only opens while voice cloning is on (config/voice-clone-flag.ts).
 *
 * @module voice-consent-step.ui
 */

import { t } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';
import {
  startVoiceConsent,
  verifyVoiceConsent,
  type ConsentCheck,
} from '../services/voice-consent.service.js';

const log = createLogger('VoiceConsentStep');

const STYLE_ID = 'voice-consent-step-styles';
/** The statement takes under half a minute; a reading left running stops itself here. */
const MAX_READING_MS = 90_000;
const STYLES = `
  .vcs-body { display: flex; flex-direction: column; gap: var(--space-md); padding: var(--space-lg); }
  .vcs-lead { margin: 0; color: var(--color-text-secondary); }
  .vcs-statement {
    margin: 0; padding: var(--space-md); border-radius: var(--radius-lg);
    background: var(--color-bg-secondary); color: var(--color-text-primary);
    font-size: var(--text-lg); line-height: 1.6;
  }
  .vcs-choices { display: flex; flex-direction: column; gap: var(--space-sm); }
  .vcs-name { padding: var(--space-sm); border-radius: var(--radius-md); border: 1px solid var(--color-border-medium); background: var(--color-bg-primary); color: var(--color-text-primary); }
  .vcs-status { margin: 0; min-height: 1.5em; color: var(--color-text-secondary); }
  .vcs-status[data-tone="error"] { color: var(--color-semantic-error); }
  .vcs-button {
    min-height: 44px; padding: var(--space-sm) var(--space-lg); border-radius: var(--radius-full);
    border: 1px solid var(--color-border-medium); background: var(--color-bg-secondary);
    color: var(--color-text-primary); cursor: pointer;
  }
  .vcs-button:hover, .vcs-button:focus-visible { background: var(--color-bg-elevated); }
  .vcs-button:focus-visible { outline: 2px solid var(--color-accent-primary); outline-offset: 2px; }
  .vcs-button:disabled { opacity: 0.5; cursor: default; }
`;

/** Refusals the person can act on; anything else reads as "try again later". */
const REFUSAL_KEYS: Readonly<Record<string, string>> = {
  sign_in_needed: 'voiceConsent.errors.signInNeeded',
  account_name_needed: 'voiceConsent.errors.accountNameNeeded',
  name_not_speakable: 'voiceConsent.errors.nameNotSpeakable',
  expired: 'voiceConsent.errors.expired',
  too_many_tries: 'voiceConsent.errors.tooManyTries',
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function shell(title: string, body: string): string {
  return `
    <div class="voice-clone-recorder-overlay">
      <div class="voice-clone-recorder-backdrop"></div>
      <div class="voice-clone-recorder-modal visible" role="dialog" aria-modal="true" aria-labelledby="vcs-title">
        <header class="vcr-header">
          <div class="vcr-header-content">
            <span class="vcr-eyebrow">${t('voiceConsent.eyebrow')}</span>
            <h2 class="vcr-title" id="vcs-title">${escapeHtml(title)}</h2>
          </div>
          <button class="vcr-close-btn" data-action="cancel" aria-label="${t('accessibility.close')}">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </header>
        <div class="vcs-body">${body}</div>
      </div>
    </div>`;
}

function whoseVoiceBody(): string {
  return `
    <p class="vcs-lead">${t('voiceConsent.whoseVoice')}</p>
    <div class="vcs-choices">
      <button class="vcs-button" data-action="self">${t('voiceConsent.mine')}</button>
      <input class="vcs-name" data-field="name" type="text" maxlength="80" autocomplete="off"
        placeholder="${t('voiceConsent.theirNamePlaceholder')}" aria-label="${t('voiceConsent.theirNamePlaceholder')}">
      <button class="vcs-button" data-action="other">${t('voiceConsent.theirs')}</button>
    </div>
    <p class="vcs-status" role="status" aria-live="polite"></p>`;
}

function readAloudBody(statement: string): string {
  return `
    <p class="vcs-lead">${t('voiceConsent.readAloud')}</p>
    <p class="vcs-statement">${escapeHtml(statement)}</p>
    <button class="vcs-button" data-action="record">${t('voiceConsent.startReading')}</button>
    <p class="vcs-status" role="status" aria-live="polite"></p>`;
}

/** Records until stop() is called; resolves with the recording. */
async function recordUntilStopped(): Promise<{ stop: () => Promise<Blob> }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType: type });
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.start();
  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((track) => track.stop());
          resolve(new Blob(chunks, { type }));
        };
        recorder.stop();
      }),
  };
}

function checkMessage(check: Exclude<ConsentCheck, { kind: 'passed' }>): string {
  if (check.kind === 'read_again') {
    return t('voiceConsent.readAgain', { part: check.readAgain, left: check.attemptsLeft });
  }
  return t(REFUSAL_KEYS[check.error] ?? 'voiceConsent.errors.generic');
}

/** Refusals after which this statement can't be read again: the person starts over. */
const FINAL_REFUSALS = new Set(['expired', 'too_many_tries', 'not_found', 'already_verified']);

/**
 * Walks the person through the consent. Resolves with the consent id once the reading
 * passes, or null if they close it or the server refuses.
 */
export function askVoiceConsent(agentId: string, agentName: string): Promise<string | null> {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLES;
    document.head.appendChild(style);
  }
  document.querySelectorAll('.voice-consent-step').forEach((el) => el.remove());
  const root = document.createElement('div');
  root.className = 'voice-consent-step';
  document.body.appendChild(root);
  const status = (message: string, tone: 'info' | 'error' = 'info'): void => {
    const el = root.querySelector<HTMLElement>('.vcs-status');
    if (!el) return;
    el.textContent = message;
    el.dataset.tone = tone;
  };

  let recording: { stop: () => Promise<Blob> } | null = null;
  let closed = false;
  return new Promise<string | null>((resolve) => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') finish(null);
    };
    const finish = (consentId: string | null): void => {
      if (closed) return;
      closed = true;
      void recording?.stop(); // a closed step leaves no microphone open
      recording = null;
      document.removeEventListener('keydown', onKey);
      root.remove();
      resolve(consentId);
    };
    document.addEventListener('keydown', onKey);
    const show = (body: string): void => {
      root.innerHTML = shell(agentName, body);
      root.querySelector('[data-action="cancel"]')?.addEventListener('click', () => finish(null));
      root.querySelector<HTMLElement>('.vcs-body button')?.focus();
    };

    const begin = async (forWhom: 'self' | 'other', name?: string): Promise<void> => {
      const choices = root.querySelectorAll<HTMLButtonElement>('.vcs-choices button');
      choices.forEach((b) => (b.disabled = true));
      status(t('voiceConsent.preparing'));
      const started = await startVoiceConsent(agentId, forWhom, name);
      choices.forEach((b) => (b.disabled = false));
      if (closed) return;
      if (started.kind === 'refused') {
        status(t(REFUSAL_KEYS[started.error] ?? 'voiceConsent.errors.generic'), 'error');
        return;
      }
      show(readAloudBody(started.text));
      const button = root.querySelector<HTMLButtonElement>('[data-action="record"]');
      if (!button) return;
      const onRecordClick = async (): Promise<void> => {
        if (!recording) {
          button.disabled = true; // one microphone at a time, even while its prompt is up
          let take: { stop: () => Promise<Blob> };
          try {
            take = await recordUntilStopped();
          } catch (error) {
            log.warn('Microphone unavailable for voice consent', { error });
            status(t('toasts.couldNotAccessMicrophone'), 'error');
            button.disabled = false;
            return;
          }
          if (closed) {
            void take.stop(); // closed while the microphone prompt was up
            return;
          }
          button.disabled = false;
          recording = take;
          setTimeout(() => {
            if (recording === take) void onRecordClick();
          }, MAX_READING_MS);
          button.textContent = t('voiceConsent.doneReading');
          status(t('voiceConsent.listening'));
          return;
        }
        const audio = await recording.stop();
        recording = null;
        button.disabled = true;
        status(t('voiceConsent.checking'));
        const check = await verifyVoiceConsent(agentId, started.consentId, audio);
        if (closed) return;
        if (check.kind === 'passed') {
          finish(started.consentId);
          return;
        }
        status(checkMessage(check), 'error');
        const canRetry =
          check.kind === 'read_again' ? check.attemptsLeft > 0 : !FINAL_REFUSALS.has(check.error);
        button.disabled = !canRetry;
        button.textContent = t('voiceConsent.startReading');
      };
      button.addEventListener('click', () => void onRecordClick());
    };

    show(whoseVoiceBody());
    root.querySelector('[data-action="self"]')?.addEventListener('click', () => void begin('self'));
    root.querySelector('[data-action="other"]')?.addEventListener('click', () => {
      const name = root.querySelector<HTMLInputElement>('[data-field="name"]')?.value.trim() ?? '';
      if (!name) {
        status(t('voiceConsent.nameNeeded'), 'error');
        return;
      }
      void begin('other', name);
    });
  });
}
