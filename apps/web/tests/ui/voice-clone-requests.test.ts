/**
 * The recorder's upload and clone calls carry the spoken consent (TWIN_VOICE_CONSENT
 * refuses either without it), and a clone reads the voice id where the server puts it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('../../src/utils/api.js', async (real) => ({
  ...(await real<object>()),
  apiPost: api.post,
}));

const { createVoiceClone, uploadSampleToBackend } =
  await import('../../src/services/voice-clone-requests.js');

beforeEach(() => api.post.mockReset());

describe('voice clone requests', () => {
  it('uploads a sample under the consent', async () => {
    api.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { uploadId: 'u-1', quality: 'good' },
    });
    const audio = new Blob(['sample'], { type: 'audio/webm' });
    expect(await uploadSampleToBackend('agent-1', audio, 's-1', 'consent-1')).toEqual({
      uploadId: 'u-1',
      quality: 'good',
    });
    expect(api.post).toHaveBeenCalledWith('/api/custom-agents/agent-1/voice/upload', {
      audio: btoa('sample'),
      mimeType: 'audio/webm',
      filename: 'voice-sample-s-1.webm',
      consentId: 'consent-1',
    });
  });

  it('clones under the consent and reads the voice id from the answer', async () => {
    api.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { message: 'Voice clone created', voice: { voiceId: 'voice-9' }, isSimulated: false },
    });
    expect(await createVoiceClone('consent-1', 'agent-1', 'u-1', 'Dana')).toEqual({
      voiceId: 'voice-9',
      isSimulated: false,
    });
    expect(api.post).toHaveBeenCalledWith('/api/custom-agents/agent-1/voice/clone', {
      uploadId: 'u-1',
      userName: 'Dana',
      consentId: 'consent-1',
    });
  });

  it('reports a refused clone as failed', async () => {
    api.post.mockResolvedValueOnce({ ok: false, status: 403, error: 'consent_used' });
    expect(await createVoiceClone('consent-1', 'agent-1', 'u-1', 'Dana')).toBeNull();
  });
});
