/**
 * What findTools may reach under TOOL_CORE_STATIC: the domains a call can load
 * today (essential + topic), never NEVER_FINDABLE_DOMAINS (runBash, webhooks).
 *
 * @module tools/dynamic-loader/findable-domains
 */

import { DEFAULT_ESSENTIAL_DOMAINS } from './essential-domains.js';
import { TOPIC_TO_DOMAINS } from './topic-mappings.js';

export const NEVER_FINDABLE_DOMAINS: readonly string[] = [
  'developer',
  'developer-custom',
  'webhooks',
  'voice-enrollment',
  'settings',
  'commerce',
];

const FINDABLE = new Set<string>([
  ...DEFAULT_ESSENTIAL_DOMAINS,
  ...Object.values(TOPIC_TO_DOMAINS).flat(),
]);

export function isFindableDomain(domain: string | undefined): boolean {
  return domain !== undefined && FINDABLE.has(domain) && !NEVER_FINDABLE_DOMAINS.includes(domain);
}

/**
 * Tools that text, call, email or pass a message to someone: only the caller's
 * own words load them (topic loader), so injected web text can't. callOnBehalf
 * is core. The family tools deliver to, or start calls with, a family member;
 * the family domain stays findable for its read-only tools.
 */
export const NEVER_PIN_TOOLS: readonly string[] = [
  'approveMessage',
  'callAndConverse',
  'createCoordinatedReminder',
  'leaveMessageForSponsor',
  'multiOutreach',
  'quickCall',
  'quickEmail',
  'quickText',
  'reachOut',
  'requestFamilyCheckIn',
  'scheduleAtBestTime',
  'scheduleEmail',
  'scheduleFamilyCheckin',
  'scheduleMessage',
  'sendBatchMessages',
  'sendMessageNow',
  'shareWithFamily',
  'toggleFamilyCheckin',
];

/** A tool findTools may offer and pin: a findable domain, and not one that contacts people. */
export function isFindableTool(name: string, domain: string | undefined): boolean {
  return isFindableDomain(domain) && !NEVER_PIN_TOOLS.includes(name);
}
