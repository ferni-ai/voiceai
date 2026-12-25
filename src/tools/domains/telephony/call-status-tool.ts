/**
 * callStatus: "did you call my dad?" answered from the owner's own records,
 * never with a new call; and that status told before callOnBehalf reads back
 * another call to someone just called (call-confirm.ts). Owner call 2026-10-26
 * 21:46 UTC: asked "Did you call my dad?", Ferni ran callOnBehalf and read back
 * a fresh call. Read-only, for the owner proven on the live call only.
 *
 * Tools (L3) may not import outreach (L4), so the live call installs the
 * records side (services/outreach/call-recall.ts). Not installed: "can't check".
 * The tool definition is in index.ts.
 *
 * @module tools/domains/telephony/call-status-tool
 */

import {
  CONFIRM_WINDOW_MS,
  ownerKnown,
  pendingFor,
} from '../communication/outreach/outreach-confirm.js';
import { getConfirmThreadPort } from '../communication/outreach/confirm-thread.js';
import { liveSessionFor } from '../../registry/live-session.js';
import { flagOn } from '../../../config/env-flag.js';

export interface CallQuery {
  /** Person words ("dad", "sam"), as call-status names them. */
  readonly words: readonly string[];
  readonly phone?: string;
  /** callStatus only: the caller's words, for a call found by its purpose (CALL_STATUS_BY_PURPOSE). */
  readonly topic?: string;
}
/** A read-back waiting on the owner's yes: who, and when. */
export interface SeenCall {
  readonly name: string;
  readonly phone?: string;
  readonly at: number;
}
export interface RecalledCall {
  readonly state: 'awaiting_yes' | 'set' | 'in_progress' | 'done' | 'unconfirmed' | 'failed' | 'which'; // prettier-ignore
  /** 'which': the places whose calls the purpose words fit, each with what it was about. */
  readonly name: string;
  readonly at: number;
  /** 'set': when it rings, their time. 'done': how it went. 'failed': why. 'unconfirmed': it rang, no word since. */
  readonly detail?: string;
  /** Screened: what they said or a summary of it; reported speech only. */
  readonly said?: string;
  /**
   * Set only for a call found by its purpose, not by the person asked about
   * (CALL_STATUS_BY_PURPOSE): what it was about. Its line is that person's "not yet" first.
   */
  readonly about?: string;
}
type Recalled = RecalledCall | undefined | 'unread';

/** The records side, installed by the live call (call-recall.ts installCallRecallPort). */
export interface CallRecallPort {
  enabled: () => boolean;
  mayRecall: (userId: string | undefined) => boolean;
  queryWords: (text: string) => string[];
  recall: (userId: string, q: CallQuery, awaiting: SeenCall[], now: number) => Promise<Recalled>;
  line: (call: Recalled, who: string, now: number) => string;
  blocksNewCall: (call: RecalledCall, now: number) => boolean;
  windowMs: number;
  /**
   * RECALL_ACTIVITY on: everything Ferni did for the owner in the window (every call, reminders,
   * emails, promises, what's still open), for the model to answer from. Undefined when off.
   */
  activity?: (userId: string, now: number) => Promise<string | undefined>;
}
let port: CallRecallPort | undefined;
export function setCallRecallPort(next: CallRecallPort | undefined): void {
  port = next;
}

const CALL_TOOLS = new Set(['callOnBehalf', 'callAndConverse']);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Read-backs of a call waiting on a yes: this session's, and kept ones at least `minAgeMs` old. */
async function awaitingFor(
  p: CallRecallPort,
  userId: string,
  session: object | undefined,
  now: number,
  minAgeMs = 0
): Promise<SeenCall[]> {
  const out: SeenCall[] = [];
  const pending = pendingFor(session);
  if (pending && pending.userId === userId && CALL_TOOLS.has(pending.toolId)) {
    const { contactQuery, phoneNumber } = pending.args;
    const at = pending.expiresAt - CONFIRM_WINDOW_MS;
    out.push({ name: text(contactQuery), phone: text(phoneNumber), at });
  }
  try {
    const live = (await getConfirmThreadPort()?.store()?.live(userId)) ?? [];
    for (const f of live) {
      const at = Date.parse(f.createdAt);
      if (f.source.store !== 'outreach_confirm' || f.action?.waitingOn !== 'you') continue;
      const age = now - at;
      if (CALL_TOOLS.has(f.action.tool) && age >= minAgeMs && age <= p.windowMs)
        out.push({ name: f.text, at });
    }
  } catch {
    // No kept read-backs readable: this session's is still counted.
  }
  return out;
}

/**
 * The person words and number for who they mean, resolved through their contacts when possible;
 * `contact`: the words name a saved contact (a person: with a number or not, or one of several).
 */
async function queryFor(
  p: CallRecallPort,
  userId: string,
  who: string
): Promise<{ q: CallQuery; contact: boolean }> {
  const words = p.queryWords(who);
  try {
    const { findContact } = await import('./call-on-behalf.js');
    const found = await findContact(who, userId);
    if (found && !('ask' in found)) {
      const more = p.queryWords(`${found.name ?? ''} ${found.relationship ?? ''}`);
      return { q: { words: [...new Set([...words, ...more])], phone: found.phone }, contact: true };
    }
    if (found) return { q: { words }, contact: true };
    if (!flagOn('CALL_STATUS_BY_PURPOSE')) return { q: { words }, contact: false }; // as before
    const store = await import('../../../services/contacts/index.js');
    return { q: { words }, contact: (await store.searchContacts(userId, who)).length > 0 };
  } catch {
    // Unresolved: the words alone, and not known to be a contact.
  }
  return { q: { words }, contact: false };
}

/** The records side, when it may be read: installed, on, a verified uid, the owner proven on the call. */
function portFor(userId: string | undefined, session: object | undefined): CallRecallPort | null {
  const p = port;
  if (!p?.enabled() || !p.mayRecall(userId) || !ownerKnown(session)) return null;
  return p;
}

const NOT_THE_OWNER =
  'Nothing to report: only the account owner can ask about calls Ferni made for them.';

/**
 * What callStatus answers. `session` is the live call's AgentSession, or its id
 * (the executor path): no session, or a speaker not proven the owner, is a no.
 * Never throws, never calls anyone.
 */
export async function callStatusReply(
  userId: string | undefined,
  who: string,
  session?: object | string,
  now = Date.now()
): Promise<string> {
  if (!port?.enabled()) return "I can't check on calls from here right now.";
  const live = typeof session === 'string' ? liveSessionFor(session) : session;
  const p = portFor(userId, live);
  if (!p || !userId) return NOT_THE_OWNER;
  const person = who.trim();
  const activity = p.activity !== undefined ? p.activity(userId, now) : Promise.resolve(undefined);
  if (!person) return (await activity) ?? 'Ask the caller who they mean.';
  const call = await recalledFor(p, userId, person, live, now);
  const all = await activity;
  return all ? `${p.line(call, person, now)}\n\n${all}` : p.line(call, person, now);
}

/** The records' call to this person, as callStatusReply reads it. */
async function recalledFor(
  p: CallRecallPort,
  userId: string,
  person: string,
  live: object | undefined,
  now: number
): Promise<Recalled> {
  const { q: found, contact } = await queryFor(p, userId, person);
  // A contact they named is a person, not a purpose: no call to them is "not yet".
  const q = contact ? found : { ...found, topic: person };
  return p.recall(userId, q, await awaitingFor(p, userId, live, now), now);
}

/**
 * Whether the owner's records hold a call Ferni made or was asked to make to this
 * person, found by who it was to (a call found only by its purpose doesn't count).
 * False when not installed, not the owner, unread, failed to read or none. Never throws.
 */
export async function callOnRecord(
  userId: string | undefined,
  who: string,
  session?: object,
  now = Date.now()
): Promise<boolean> {
  const person = who.trim();
  const p = portFor(userId, session);
  if (!p || !userId || !person) return false;
  try {
    const call = await recalledFor(p, userId, person, session, now);
    return typeof call === 'object' && call.state !== 'which' && call.about === undefined;
  } catch {
    return false; // unread: the question is left to memory, as with no call on record
  }
}

const TOLD_MS = 10 * 60 * 1000;
const told = new Map<string, number>();

/**
 * Before callOnBehalf reads back a call: the status of one to this person in the
 * last two days (read back on an earlier call with no yes, under way, or done), told
 * once; a request within 10 minutes after reads back as usual. Undefined: read
 * back as before. A read-back on this call is the confirm gate's own.
 */
export async function statusBeforeReadBack(
  userId: string,
  phone: string,
  name: string,
  session: object | undefined,
  now = Date.now()
): Promise<string | undefined> {
  const p = portFor(userId, session);
  if (!p) return undefined;
  const key = `${userId}|${phone}`;
  if ((told.get(key) ?? 0) > now) {
    told.delete(key);
    return undefined;
  }
  const kept = await awaitingFor(p, userId, undefined, now, CONFIRM_WINDOW_MS);
  const call = await p.recall(userId, { words: p.queryWords(name), phone }, kept, now);
  if (!call || call === 'unread' || !p.blocksNewCall(call, now)) return undefined;
  told.set(key, now + TOLD_MS);
  if (told.size > 500) told.delete(told.keys().next().value as string);
  return (
    `Nothing new was read back. ${p.line(call, name, now)}\n` +
    `If the caller was asking for another call (not asking whether you called), call callOnBehalf ` +
    `again now and read back what it returns.`
  );
}
