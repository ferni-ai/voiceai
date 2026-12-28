/**
 * The spoken consent before a voice is cloned: the person says whose voice it is, reads
 * the server's statement aloud, and only a passed reading lets the recorder open. The
 * recorder then records the samples and the clone under that consent.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const trackStop = vi.fn();

vi.mock('../../src/utils/api.js', async (real) => ({
  ...(await real<object>()),
  getApiHeadersAsync: async () => ({ 'Content-Type': 'application/json' }),
}));

class FakeMediaRecorder {
  static isTypeSupported = (): boolean => true;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start(): void {
    this.ondataavailable?.({ data: new Blob(['reading'], { type: 'audio/webm' }) });
  }
  stop(): void {
    this.onstop?.();
  }
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const STARTED = {
  ok: true,
  consentId: 'consent-1',
  text: 'My name is Dana <b>Reyes</b>. I agree.',
  expiresAt: 1,
};

const { askVoiceConsent } = await import('../../src/ui/voice-consent-step.ui.js');
const { initI18n, t } = await import('../../src/i18n/index.js');

const click = async (selector: string): Promise<void> => {
  document.querySelector<HTMLElement>(selector)?.click();
  await vi.waitFor(() => undefined);
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const statusText = (): string => document.querySelector('.vcs-status')?.textContent ?? '';
const calls = (): string[] => fetchMock.mock.calls.map(([url]) => url);

beforeEach(async () => {
  await initI18n();
  fetchMock.mockReset();
  trackStop.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: trackStop }] }) },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('voice consent step', () => {
  it('passes a reading of the statement and resolves with the consent id', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, STARTED))
      .mockResolvedValueOnce(json(200, { ok: true, verified: true, consentId: 'consent-1' }));
    const consent = askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    // The statement is shown as text, never as markup
    expect(document.querySelector('.vcs-statement')?.textContent).toBe(STARTED.text);
    expect(document.querySelector('.vcs-statement b')).toBeNull();

    await click('[data-action="record"]');
    await settle();
    await click('[data-action="record"]');
    expect(await consent).toBe('consent-1');

    expect(calls()).toEqual([
      '/api/custom-agents/agent-1/voice/consent',
      '/api/custom-agents/agent-1/voice/consent/consent-1/verify',
    ]);
    const start = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(start).toMatchObject({ forWhom: 'self' });
    const verify = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(verify).toEqual({ audio: btoa('reading'), mimeType: 'audio/webm' });
    expect(trackStop).toHaveBeenCalled();
    expect(document.querySelector('.voice-consent-step')).toBeNull();
  });

  it('asks for another read when a part was misheard, and sends each reading once', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, STARTED))
      .mockResolvedValueOnce(
        json(422, { ok: true, verified: false, readAgain: 'Reyes', attemptsLeft: 3 })
      );
    void askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    expect(statusText()).toBe(t('voiceConsent.readAgain', { part: 'Reyes', left: 3 }));
    expect(document.querySelector<HTMLButtonElement>('[data-action="record"]')?.disabled).toBe(
      false
    );
    expect(calls().filter((url) => url.endsWith('/verify'))).toHaveLength(1);
  });

  it('stops offering a retry once the tries are spent', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, STARTED))
      .mockResolvedValueOnce(
        json(422, { ok: true, verified: false, readAgain: 'Reyes', attemptsLeft: 0 })
      );
    void askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    expect(document.querySelector<HTMLButtonElement>('[data-action="record"]')?.disabled).toBe(
      true
    );
  });

  it('names the other person, and needs their name before asking', async () => {
    fetchMock.mockResolvedValueOnce(json(200, STARTED));
    void askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="other"]');
    expect(statusText()).toBe(t('voiceConsent.nameNeeded'));
    expect(fetchMock).not.toHaveBeenCalled();

    const input = document.querySelector<HTMLInputElement>('[data-field="name"]');
    if (input) input.value = 'Dana Reyes';
    await click('[data-action="other"]');
    await settle();
    const start = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(start).toMatchObject({ forWhom: 'other', subjectName: 'Dana Reyes' });
  });

  it('says why when the server refuses to start', async () => {
    fetchMock.mockResolvedValueOnce(json(403, { error: 'sign_in_needed' }));
    void askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    expect(statusText()).toBe(t('voiceConsent.errors.signInNeeded'));
    expect(document.querySelector('.vcs-statement')).toBeNull();
  });

  it('stops and checks a reading left running for 90 seconds', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, STARTED))
      .mockResolvedValueOnce(json(200, { ok: true, verified: true, consentId: 'consent-1' }));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const consent = askVoiceConsent('agent-1', 'Grandpa');
      await click('[data-action="self"]');
      await vi.advanceTimersByTimeAsync(0);
      await click('[data-action="record"]');
      await vi.advanceTimersByTimeAsync(89_000);
      expect(calls().filter((url) => url.endsWith('/verify'))).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await consent).toBe('consent-1');
      expect(trackStop).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a reading be tried again after a check that failed on our side', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, STARTED))
      .mockResolvedValueOnce(json(502, { error: 'transcription_failed' }));
    void askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    expect(statusText()).toBe(t('voiceConsent.errors.generic'));
    expect(document.querySelector<HTMLButtonElement>('[data-action="record"]')?.disabled).toBe(
      false
    );
  });

  it.each(['expired', 'too_many_tries', 'not_found', 'already_verified'])(
    'offers no retry after a final refusal (%s)',
    async (error) => {
      fetchMock
        .mockResolvedValueOnce(json(200, STARTED))
        .mockResolvedValueOnce(json(409, { error }));
      void askVoiceConsent('agent-1', 'Grandpa');
      await click('[data-action="self"]');
      await settle();
      await click('[data-action="record"]');
      await settle();
      await click('[data-action="record"]');
      await settle();
      expect(document.querySelector<HTMLButtonElement>('[data-action="record"]')?.disabled).toBe(
        true
      );
    }
  );

  it('releases the microphone when recording cannot start', async () => {
    fetchMock.mockResolvedValueOnce(json(200, STARTED));
    vi.stubGlobal(
      'MediaRecorder',
      class extends FakeMediaRecorder {
        constructor() {
          super();
          throw new Error('NotSupportedError');
        }
      }
    );
    void askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    expect(trackStop).toHaveBeenCalled();
    expect(calls().filter((url) => url.includes('/verify'))).toEqual([]);
  });

  it('releases a microphone that arrives after the step was closed', async () => {
    fetchMock.mockResolvedValueOnce(json(200, STARTED));
    let grant: (stream: unknown) => void = () => undefined;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => new Promise((resolve) => (grant = resolve)) },
    });
    const consent = askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    await click('[data-action="record"]'); // the permission prompt is up
    expect(document.querySelector<HTMLButtonElement>('[data-action="record"]')?.disabled).toBe(
      true
    );
    await click('[data-action="cancel"]');
    expect(await consent).toBeNull();
    grant({ getTracks: () => [{ stop: trackStop }] });
    await settle();
    expect(trackStop).toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    const consent = askVoiceConsent('agent-1', 'Grandpa');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await consent).toBeNull();
    expect(document.querySelector('.voice-consent-step')).toBeNull();
  });

  it('resolves null when closed, with the microphone released', async () => {
    fetchMock.mockResolvedValueOnce(json(200, STARTED));
    const consent = askVoiceConsent('agent-1', 'Grandpa');
    await click('[data-action="self"]');
    await settle();
    await click('[data-action="record"]');
    await settle();
    await click('[data-action="cancel"]');
    expect(await consent).toBeNull();
    expect(trackStop).toHaveBeenCalled();
    expect(calls().filter((url) => url.endsWith('/verify'))).toHaveLength(0);
  });
});
