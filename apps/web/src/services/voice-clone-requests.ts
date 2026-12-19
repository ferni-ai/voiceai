/**
 * The voice clone recorder's two server calls (api/custom-agent/voice-routes.ts): each
 * sample upload and the clone itself, both sent under the spoken consent the person gave
 * first (ui/voice-consent-step.ui.ts). With TWIN_VOICE_CONSENT on, the server refuses
 * either one without it.
 *
 * @module services/voice-clone-requests
 */

import { apiPost } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { toBase64 } from './voice-consent.service.js';

const log = createLogger('VoiceCloneRequests');

/** Uploads one recorded sample; null when the server refused it. */
export async function uploadSampleToBackend(
  agentId: string,
  audio: Blob,
  sampleId: string,
  consentId: string | null
): Promise<{ uploadId: string; quality: string } | null> {
  try {
    const response = await apiPost<{ uploadId: string; quality: string }>(
      `/api/custom-agents/${encodeURIComponent(agentId)}/voice/upload`,
      {
        audio: toBase64(new Uint8Array(await audio.arrayBuffer())),
        mimeType: audio.type || 'audio/webm',
        filename: `voice-sample-${sampleId}.webm`,
        consentId,
      }
    );
    if (!response.ok || !response.data) {
      log.error('Upload failed:', response.error);
      return null;
    }
    return { uploadId: response.data.uploadId, quality: response.data.quality };
  } catch (err) {
    log.error('Failed to upload sample:', err);
    return null;
  }
}

/** Clones the voice from the uploaded samples; null when the server refused. */
export async function createVoiceClone(
  consentId: string | null,
  agentId: string,
  uploadId: string,
  userName: string
): Promise<{ voiceId: string; isSimulated: boolean } | null> {
  try {
    // The server answers { message, voice: { voiceId, ... }, isSimulated }
    const response = await apiPost<{ voice?: { voiceId?: string }; isSimulated?: boolean }>(
      `/api/custom-agents/${encodeURIComponent(agentId)}/voice/clone`,
      { uploadId, userName, consentId }
    );
    const voiceId = response.data?.voice?.voiceId;
    if (!response.ok || !voiceId) {
      log.error('Clone failed:', response.error);
      return null;
    }
    return { voiceId, isSimulated: response.data?.isSimulated ?? false };
  } catch (err) {
    log.error('Failed to create voice clone:', err);
    return null;
  }
}
