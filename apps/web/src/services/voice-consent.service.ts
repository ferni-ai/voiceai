/**
 * The spoken consent a voice clone needs (server: api/custom-agent/voice-consent-routes.ts).
 *
 * Start asks the server for a statement to read aloud; verify sends the recording, and
 * the server transcribes it and checks it against the statement. Plain fetch, not
 * apiPost: a refusal's body carries what to read again, and a retried verify would
 * spend one of the person's few tries.
 *
 * @module services/voice-consent.service
 */

import { getApiHeadersAsync } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('VoiceConsent');

export type ConsentStart =
  | { kind: 'started'; consentId: string; text: string; expiresAt: number }
  | { kind: 'refused'; error: string };

export type ConsentCheck =
  | { kind: 'passed' }
  | { kind: 'read_again'; readAgain: string; attemptsLeft: number }
  | { kind: 'refused'; error: string };

type Body = Record<string, unknown>;

async function post(path: string, body: Body): Promise<{ status: number; body: Body }> {
  try {
    const response = await fetch(`/api/custom-agents/${path}`, {
      method: 'POST',
      headers: await getApiHeadersAsync(true),
      body: JSON.stringify(body),
    });
    const parsed = (await response.json().catch((error: unknown) => {
      log.warn('Voice consent answer was not JSON', { path, status: response.status, error });
      return {};
    })) as Body;
    return { status: response.status, body: parsed };
  } catch (error) {
    log.error('Voice consent request failed', { path, error });
    return { status: 0, body: { error: 'network' } };
  }
}

const errorOf = (body: Body): string => (typeof body.error === 'string' ? body.error : 'unknown');

/** Asks for the statement to read: the account holder's own voice, or a named person's. */
export async function startVoiceConsent(
  agentId: string,
  forWhom: 'self' | 'other',
  subjectName?: string
): Promise<ConsentStart> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { status, body } = await post(`${encodeURIComponent(agentId)}/voice/consent`, {
    forWhom,
    subjectName,
    timeZone,
  });
  if (
    status === 200 &&
    typeof body.consentId === 'string' &&
    typeof body.text === 'string' &&
    typeof body.expiresAt === 'number'
  ) {
    return {
      kind: 'started',
      consentId: body.consentId,
      text: body.text,
      expiresAt: body.expiresAt,
    };
  }
  return { kind: 'refused', error: errorOf(body) };
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // Chunks well under every engine's argument limit
  for (let i = 0; i < bytes.length; i += 0x2000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  }
  return btoa(binary);
}

/** Sends the reading; the server says whether it heard the statement. */
export async function verifyVoiceConsent(
  agentId: string,
  consentId: string,
  recording: Blob
): Promise<ConsentCheck> {
  const audio = toBase64(new Uint8Array(await recording.arrayBuffer()));
  const path = `${encodeURIComponent(agentId)}/voice/consent/${encodeURIComponent(consentId)}/verify`;
  const { status, body } = await post(path, {
    audio,
    mimeType: recording.type || 'audio/webm',
  });
  if (status === 200 && body.verified === true) return { kind: 'passed' };
  if (status === 422 && typeof body.readAgain === 'string') {
    const attemptsLeft = typeof body.attemptsLeft === 'number' ? body.attemptsLeft : 0;
    return { kind: 'read_again', readAgain: body.readAgain, attemptsLeft };
  }
  return { kind: 'refused', error: errorOf(body) };
}
