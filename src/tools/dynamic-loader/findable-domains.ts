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

/**
 * FINDABLE_PERSONA_DOMAINS: the only domains a persona's manifest can add to what
 * findTools reaches, and only for a persona whose manifest lists them. An
 * allowlist on purpose: manifests also list domains that call, text, post or
 * share for the caller (proactive, marketing, family), and the vibe tools in home
 * set the thermostat as any session id. Like NEVER_PIN_TOOLS, only the caller's
 * own words should load those, and a new one must never leak in by default.
 */
export const PERSONA_FINDABLE_DOMAINS: readonly string[] = ['decisions', 'life-thesis'];

const NONE: ReadonlySet<string> = new Set();

/**
 * A tool findTools may offer and pin: a findable domain, or a domain of `persona`
 * (the persona's manifest domains) on PERSONA_FINDABLE_DOMAINS, and not one that
 * contacts people.
 */
export function isFindableTool(
  name: string,
  domain: string | undefined,
  persona: ReadonlySet<string> = NONE
): boolean {
  if (NEVER_PIN_TOOLS.includes(name) || domain === undefined) return false;
  return (
    isFindableDomain(domain) || (persona.has(domain) && PERSONA_FINDABLE_DOMAINS.includes(domain))
  );
}
