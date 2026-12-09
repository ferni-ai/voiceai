/**
 * ON_BEHALF_PRIOR_CALLS (#4469): the last one or two calls Ferni made to this number for the
 * same user, as the outbound prompt gives them. The agent job sets them from the signed
 * dispatch only (agents/voice-agent-entry/on-behalf-signed-context.ts); the prompt reads only
 * what it set, never the flag. Owner decision 2026-11-29: how each call ended and what the
 * user asked Ferni to pass on or ask, never anything the person called said.
 *
 * Seth's rule: Ferni does the most human thing. A friend making the call would say "I tried
 * you Tuesday too", once, never read out a call log.
 *
 * @module intelligence/context-builders/external/prior-call-lines
 */

import type { LastCall } from '../../../services/outreach/on-behalf-dispatch.js';
import { isValidTimezone } from '../../../services/outreach/call-hours-guard.js';

/** Set by the agent job only when the signed dispatch carried at least one earlier call. */
export interface PriorCallsContext {
  lastCalls: readonly LastCall[];
  /** The user's zone, for "yesterday" and "Tuesday"; UTC when unknown. */
  lastCallsZone?: string;
}

interface PriorCallsView extends Partial<PriorCallsContext> {
  userName: string;
  purpose: string;
}

const DAY_MS = 86_400_000;

/** The calendar day `t` falls on in `timeZone`, as a whole day number. */
function dayNumber(t: number, timeZone: string): number {
  const date = { year: 'numeric', month: 'numeric', day: 'numeric' } as const;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, ...date }).formatToParts(t);
  const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS;
}

/** "earlier today", "yesterday", "Tuesday", "last week", "a few weeks ago", where the user is. */
function dayOfCall(at: number, zone: string | undefined, now: number): string {
  const timeZone = isValidTimezone(zone) ? zone : 'UTC';
  const days = Math.round(dayNumber(now, timeZone) - dayNumber(at, timeZone));
  if (days <= 0) return 'earlier today';
  if (days === 1) return 'yesterday';
  if (days < 7) return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(at);
  return days < 14 ? 'last week' : 'a few weeks ago';
}

/** How one call ended, from Ferni's side. Nothing anyone said on it. */
function howItEnded(call: LastCall, name: string): string {
  if (call.status === 'answered') return `you spoke with ${name}`;
  if (call.status === 'no_answer') return 'you called and nobody picked up';
  return call.voicemailLeft
    ? `you got ${name}'s voicemail and left a message`
    : `you got ${name}'s voicemail and didn't leave a message`;
}

/** The words a person would use about the latest call. */
function naturalMention(call: LastCall, day: string): string {
  if (call.status === 'answered') return `"we spoke ${day}"`;
  return call.voicemailLeft ? `"I left you a message ${day}"` : `"I tried you ${day} too"`;
}

const plain = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** What the user wanted that call for: said once, never a second copy of this call's purpose. */
function askedThen(call: LastCall, context: PriorCallsView): string {
  const who = context.userName;
  const asked = call.ownerPurpose;
  if (!asked) return '';
  if (plain(asked) === plain(context.purpose)) return ` ${who} wanted the same thing then.`;
  return ` What ${who} asked you to pass on or ask then, in ${who}'s words: "${asked}"`;
}

/** The earlier calls, for Ferni to know and use lightly; undefined when there are none. */
export function priorCallLines(
  context: PriorCallsView,
  calledAs: string,
  now: number
): string | undefined {
  const calls = context.lastCalls ?? [];
  const [latest] = calls;
  if (!latest) return undefined;
  const dayOf = (call: LastCall): string => dayOfCall(call.at, context.lastCallsZone, now);
  const each = calls.map((call) => {
    const day = dayOf(call);
    const when = day.charAt(0).toUpperCase() + day.slice(1);
    return `- ${when}: ${howItEnded(call, calledAs)}.${askedThen(call, context)}`;
  });
  return [
    `Earlier calls you made to ${calledAs} for ${context.userName} (for you to know, not to read out):`,
    ...each,
    `Use this the way a friend making the call would: if it helps, mention it once, lightly (${naturalMention(latest, dayOf(latest))}). Never list calls, days or how each one ended.`,
  ].join('\n');
}

/** Stands in for GROUNDED_CLAIMS' "don't have it in front of you" line when there was a call. */
export function priorCallRule(userName: string): string {
  return `- Of those earlier calls you know only what's above. If they bring up something said on one,
  say you don't have that in front of you and offer to pass it on to ${userName} now. Never say
  you forgot, or that you passed on anything more than what's above.
`;
}
