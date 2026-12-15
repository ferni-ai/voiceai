/**
 * Warm Transfer & Owner-Only Private Coaching Whisper (`WARM_TRANSFER_WHISPER`, off by default).
 *
 * When Ferni reaches a live representative on an outbound call who requires the owner's
 * direct participation (identity verification, medical consent, negotiation), Ferni:
 * 1. Bridges the owner smoothly into the live SIP room (`initiateWarmTransfer`) and switches
 *    into quiet co-pilot mode with a clean introduction cue in `ChatContext`.
 * 2. Sends private owner-only coaching whispers (`sendOwnerPrivateWhisper`) restricted
 *    strictly to `destinationIdentities: [ownerIdentity]` so the external rep never hears
 *    or sees private details (account numbers, negotiation ceilings, reminders).
 *
 * @module agents/multi-agent/warm-transfer-whisper
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { recordSessionAssistantUpdate } from './frontier-voice-runtime.js';

const log = createLogger({ module: 'WarmTransferWhisper' });

export function warmTransferWhisperOn(env: Env = process.env): boolean {
  return flagOn('WARM_TRANSFER_WHISPER', env);
}

export interface WarmTransferSessionState {
  readonly sessionId: string;
  readonly roomName: string;
  readonly ownerIdentity: string;
  readonly repIdentity: string;
  readonly repLabel: string;
  readonly bridgedAtMs: number;
}

export interface PrivateWhisperSender {
  readonly sendData: (
    roomName: string,
    payload: Uint8Array,
    options: { readonly destinationIdentities: readonly string[] }
  ) => Promise<void>;
}

const activeTransfers = new Map<string, WarmTransferSessionState>();

/**
 * Bridge the account owner into an active rep call and switch Ferni into co-pilot mode.
 */
export async function initiateWarmTransfer(params: {
  readonly sessionId: string;
  readonly roomName: string;
  readonly ownerIdentity: string;
  readonly ownerName: string;
  readonly repIdentity: string;
  readonly repLabel: string;
  readonly contextSummary: string;
  readonly bridgeOwner: () => Promise<{ readonly bridged: boolean; readonly reason?: string }>;
  readonly env?: Env;
}): Promise<{
  readonly transferred: boolean;
  readonly introLine?: string;
  readonly reason?: string;
}> {
  const env = params.env ?? process.env;
  if (!warmTransferWhisperOn(env)) return { transferred: false, reason: 'flag_off' };
  if (!params.ownerIdentity || params.ownerIdentity === params.repIdentity) {
    return { transferred: false, reason: 'invalid_identities' };
  }

  const res = await params.bridgeOwner();
  if (!res.bridged) {
    return { transferred: false, reason: res.reason ?? 'bridge_failed' };
  }

  const state: WarmTransferSessionState = {
    sessionId: params.sessionId,
    roomName: params.roomName,
    ownerIdentity: params.ownerIdentity,
    repIdentity: params.repIdentity,
    repLabel: params.repLabel,
    bridgedAtMs: Date.now(),
  };
  activeTransfers.set(params.sessionId, state);

  const introLine = `I have ${params.ownerName} on the line now — ${params.ownerName}, this is ${params.repLabel}. ${params.contextSummary}`;
  recordSessionAssistantUpdate(
    params.sessionId,
    `Warm transfer active with ${params.repLabel}: introduce ${params.ownerName} briefly ("${introLine}"), then stay in quiet co-pilot mode capturing confirmation details.`
  );
  log.info({ sessionId: params.sessionId, repLabel: params.repLabel }, 'WARM_TRANSFER_BRIDGED');
  return { transferred: true, introLine };
}

/**
 * Deliver a private coaching whisper strictly to the account owner's LiveKit identity
 * (`destinationIdentities: [ownerIdentity]`), guaranteed never to target the external rep.
 */
export async function sendOwnerPrivateWhisper(params: {
  readonly sessionId: string;
  readonly whisperText: string;
  readonly sender: PrivateWhisperSender;
  readonly env?: Env;
}): Promise<{
  readonly delivered: boolean;
  readonly recipients: readonly string[];
  readonly reason?: string;
}> {
  const env = params.env ?? process.env;
  if (!warmTransferWhisperOn(env)) {
    return { delivered: false, recipients: [], reason: 'flag_off' };
  }
  const state = activeTransfers.get(params.sessionId);
  if (!state) return { delivered: false, recipients: [], reason: 'no_active_transfer' };
  const clean = params.whisperText.trim().slice(0, 240);
  if (!clean) return { delivered: false, recipients: [], reason: 'empty_whisper' };

  const recipients = [state.ownerIdentity];
  const payload = new TextEncoder().encode(
    JSON.stringify({
      type: 'owner_private_whisper',
      text: clean,
      repLabel: state.repLabel,
      timestamp: Date.now(),
    })
  );
  await params.sender.sendData(state.roomName, payload, { destinationIdentities: recipients });
  log.info({ sessionId: params.sessionId }, 'OWNER_PRIVATE_WHISPER_SENT');
  return { delivered: true, recipients };
}

export function getActiveWarmTransfer(sessionId: string): WarmTransferSessionState | null {
  return activeTransfers.get(sessionId) ?? null;
}

export function clearWarmTransfer(sessionId: string): void {
  activeTransfers.delete(sessionId);
}
