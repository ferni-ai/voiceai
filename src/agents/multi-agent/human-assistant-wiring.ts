/**
 * Human-assistant live-call wiring (`LIVE_ASSISTANT_UPDATES`, `VOICEPRINT_ROOM_ATTRIBUTION`,
 * and `GROUP_CALL` gated SIP dialer port).
 *
 * Extracted from `live-call-behaviors.ts` so `installLiveCallBehaviors` stays concise and
 * L4 outreach wiring never creates an upward `tools -> services/outreach` import.
 *
 * @module agents/multi-agent/human-assistant-wiring
 */

// eslint-disable-next-line no-restricted-imports -- L4 orchestration wiring to L4 outreach delivery
import { dialGatedSipParticipant } from '../../services/outreach/delivery/index.js';
import { registerGroupCallDialer } from '../../tools/registry/index.js';
import { installIvrHoldAssistant } from './ivr-hold-assistant.js';
import { installLiveAssistantUpdates } from './live-assistant-updates.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { installMidCallWhispers } from './mid-call-whispers.js';
import { installRoomVoiceprintTracker } from './room-voiceprint-tracker.js';

let groupDialerInstalled = false;

/** Install the L4 gated SIP dialer port for `inviteParticipant` once per process. */
export function installGroupCallDialerPort(): void {
  if (groupDialerInstalled) return;
  groupDialerInstalled = true;
  registerGroupCallDialer(async (req) => dialGatedSipParticipant(req));
}

/** Attach all human-assistant behaviors (live updates, voiceprints, IVR/DTMF, calendar whispers). */
export function installHumanAssistantBehaviors(input: LiveCallBehaviorsInput): void {
  installGroupCallDialerPort();
  installLiveAssistantUpdates(input);
  installIvrHoldAssistant(input);
  installMidCallWhispers(input);
  const detachVoiceprint = installRoomVoiceprintTracker(
    input.session,
    input.sessionId,
    input.userId
  );
  if (detachVoiceprint) input.cleanupFunctions.push(detachVoiceprint);
}
