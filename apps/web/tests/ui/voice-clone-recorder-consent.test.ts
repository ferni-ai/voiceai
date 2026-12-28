/**
 * The voice clone recorder opens only after a passed spoken consent
 * (ui/voice-consent-step.ui.ts): closing the consent step leaves no recorder behind.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve() })) as never;

const consent = vi.hoisted(() => ({ ask: vi.fn(async () => null as string | null) }));
vi.mock('../../src/ui/voice-consent-step.ui.js', () => ({ askVoiceConsent: consent.ask }));
vi.mock('../../src/services/custom-agent.service.js', async (real) => ({
  ...(await real<object>()),
  getCustomAgent: async (id: string) => ({ id, name: 'Grandpa', displayName: 'Grandpa' }),
}));

const { openVoiceCloneRecorder } = await import('../../src/ui/voice-clone-recorder.ui.js');

afterEach(() => {
  document.body.innerHTML = '';
});

describe('voice clone recorder and consent', () => {
  it('asks for the consent first and opens nothing without one', async () => {
    consent.ask.mockResolvedValueOnce(null);
    await openVoiceCloneRecorder('agent-1');
    expect(consent.ask).toHaveBeenCalledWith('agent-1', 'Grandpa');
    expect(document.querySelector('.voice-clone-recorder-modal')).toBeNull();
  });

  it('opens the recorder once the consent passed', async () => {
    consent.ask.mockResolvedValueOnce('consent-1');
    await openVoiceCloneRecorder('agent-1');
    expect(document.querySelector('.voice-clone-recorder-modal')).not.toBeNull();
  });
});
