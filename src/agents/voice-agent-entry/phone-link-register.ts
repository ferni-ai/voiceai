/**
 * Gives the phone link tools (tools/domains/settings/phone-link-tools.ts) the
 * shared send and confirm step, so a member can link their phone from a call
 * with the same limits as Contact Settings (PHONE_LINK_BY_VOICE). Until this
 * loads, the tools say they can't send a code. Imported for its side effect
 * by gce/job-executor.ts.
 *
 * @module agents/voice-agent-entry/phone-link-register
 */
import { confirmPhoneCode, sendPhoneCode } from '../../services/outreach/verify-phone-code.js';
import { registerPhoneLinkPorts } from '../../tools/domains/settings/index.js';

registerPhoneLinkPorts({
  send: (userId, phone) => sendPhoneCode(userId, phone),
  confirm: confirmPhoneCode,
});
