/**
 * "Did you call my dad?": where the calls Ferni was asked to make to someone
 * stand, from the owner's own records over the last 30 days. Interim until the
 * recall ledger (lane 5 of docs/plans/2026-10-27-recall-ledger.md).
 *
 * Owner calls 2026-10-25 15:54 and 10-26 18:46, 21:46 UTC: Ferni denied a call
 * his mom had answered, and met "Did you call my dad?" with a fresh read-back.
 *
 * Sources: deferred_calls and on_behalf_calls under bogle_users/{uid}, whatever
 * `delivered` says, and read-backs waiting on the owner's yes. A callee's words
 * come back only as screened reported speech (caller-text.ts). Logs: ids, counts.
 *
 * @module services/outreach/call-recall
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isMemberIdentity } from '../identity/member-identity.js';
import { isUnverifiedUserId } from '../identity/unverified-user-id.js';
import {
  CALLER_TEXT_GUARD,
  callerText,
  reportedFromCall,
  screenedCallerText,
} from './caller-text.js';
import { about, firestoreCallRecords, personWord, type CallRecords } from './call-status.js';
import { aboutPurpose, callStatusByPurposeOn, purposeWords } from './call-purpose.js';
import { spokenWhen } from './held-call-clocks.js';
import { isCallResultExpired } from './call-result-expiry.js';
import {
  setCallRecallPort,
  type CallQuery,
  type CallRecallPort,
  type RecalledCall,
  type SeenCall,
} from '../../tools/domains/telephony/index.js';

const log = createLogger({ module: 'CallRecall' });

const RECALL_WINDOW_MS = 30 * 86_400_000;
/** A call this recent (read back, placed, or answered) is told before a new one is read back. */
const RECENT_CALL_MS = 2 * 86_400_000;
/** A held call this late is dropped, not placed (deferred-calls.ts). */
const LATE_AFTER_MS = 12 * 60 * 60 * 1000;

function callStatusRecallOn(env: Env = process.env): boolean {
  return flagOn('CALL_STATUS_RECALL', env);
}

function strongestMatchOn(env: Env = process.env): boolean {
  return flagOn('CALL_STATUS_STRONGEST_MATCH', env);
}

/** Only a verified member's own records: never an onbehalf:, anon:, phone: or device: id. */
export function mayRecall(userId: string | undefined): userId is string {
  return isMemberIdentity(userId) && !isUnverifiedUserId(userId);
}

type Doc = Record<string, unknown>;
const STOP = new Set('my our your his their dear old dr mr mrs ms call'.split(' '));
const lastTen = (v: unknown): string =>
  String(v ?? '')
    .replace(/\D/g, '')
    .slice(-10);
const time = (v: unknown): number => new Date(String(v ?? '')).getTime() || 0;

/** "my Dad Sam" → ["dad", "sam"]. */
export function queryWords(text: string): string[] {
  // "Lee's", "how's", "don't": the suffix goes, so a lone "s" or "t" never matches every name
  // with one ("how's the dentist thing" answered with "Dr. Lee's office", #3159 verify r2)
  const plain = text.toLowerCase().replace(/['’][a-z]{1,2}\b/g, '');
  const words = (plain.match(/[a-z]+/g) ?? []).filter((w) => w.length > 1);
  return [...new Set(words.flatMap((w) => (STOP.has(w) ? [] : [personWord(w) ?? []].flat())))];
}

function samePhone(phone: string | undefined, ...stored: unknown[]): boolean {
  const want = lastTen(phone);
  return want.length >= 7 && stored.some((p) => lastTen(p) === want);
}

const phonesOf = (doc: Doc): unknown[] => {
  const r = (doc.request ?? {}) as Doc;
  return [((r.resolvedContact ?? {}) as Doc).phone, r.contactPhone];
};
const phoneOf = (doc: Doc): string => phonesOf(doc).map(lastTen).find(Boolean) ?? '';

function matches(doc: Doc, q: CallQuery): boolean {
  const r = (doc.request ?? {}) as Doc;
  const c = (r.resolvedContact ?? {}) as Doc;
  return samePhone(q.phone, c.phone, r.contactPhone) || q.words.some((w) => about(doc, w));
}

type Match = { match: (d: Doc) => boolean; seen: (c: SeenCall) => RecalledCall[] };

/**
 * CALL_STATUS_STRONGEST_MATCH (#3163): the strongest evidence of who the words mean. A
 * contact's number, when any call has it, beats a shared word ("my dad" is Sam: never Sam's
 * Club). Words alone that fit calls to two different people or places ask which one.
 */
function strongest(q: CallQuery, input: Records, now: number): Match | RecalledCall {
  const calls = [...input.deferred.filter((d) => d.kind === 'on_behalf'), ...input.results];
  const byPhone = (d: Doc): boolean => samePhone(q.phone, ...phonesOf(d));
  if (calls.some(byPhone) || (input.awaiting ?? []).some((c) => samePhone(q.phone, c.phone))) {
    // A newer record of that contact saved without a number is still theirs (#4807): the whole
    // name it is to, compared as the callee join below does, is one a numbered record has. A
    // shared word never joins, nor does a record with any other number.
    const names = new Set(calls.filter(byPhone).map(contactNameOf).filter(Boolean));
    const sameContact = (d: Doc): boolean =>
      byPhone(d) || (phoneOf(d) === '' && names.has(contactNameOf(d)));
    return { match: sameContact, seen: awaitingAs({ words: [], phone: q.phone }) };
  }
  const byWords = (d: Doc): boolean => q.words.some((w) => about(d, w));
  // One callee per number or name: a record that shares either with an earlier one joins it.
  const [people, calleeOf] = [new Map<string, string>(), new Map<string, string>()];
  for (const d of calls.filter(byWords)) {
    const [name, phone] = [nameOf(d), phoneOf(d)];
    const lower = name.toLowerCase();
    const key = calleeOf.get(phone) ?? calleeOf.get(lower) ?? (phone || lower);
    if (phone) calleeOf.set(phone, key);
    calleeOf.set(lower, key);
    people.set(key, people.get(key) ?? name);
  }
  if (people.size > 1) return { state: 'which', name: [...new Set(people.values())].join(' or '), at: now }; // prettier-ignore
  return { match: byWords, seen: awaitingAs({ words: q.words }) };
}

/** Who a record is to, as nameOf reads it, lower-cased; '' when it names no one ("them"). */
const contactNameOf = (doc: Doc): string => {
  const r = (doc.request ?? {}) as Doc;
  const c = (r.resolvedContact ?? {}) as Doc;
  const named = [c.name, r.contactName, r.contactQuery].find(
    (n) => typeof n === 'string' && n.trim() !== ''
  );
  return typeof named === 'string' ? named.trim().toLowerCase() : '';
};

const nameOf = (doc: Doc): string => {
  const r = (doc.request ?? {}) as Doc;
  const c = (r.resolvedContact ?? {}) as Doc;
  return callerText(String(c.name || r.contactName || r.contactQuery || 'them'), 40);
};

const DEFERRED_FAILED: Readonly<Record<string, string>> = {
  failed: "the call couldn't be placed",
  missed: 'it was too late to place it once calling hours came round',
  'quiet-all-day': 'their quiet hours covered the whole day',
};
const HOW: Readonly<Record<string, string>> = {
  completed: 'they answered',
  voicemail: 'it went to voicemail',
  no_answer: 'nobody answered',
  busy: 'the line was busy',
};

function fromResult(doc: Doc): RecalledCall {
  const o = (doc.outcome ?? {}) as Doc;
  const [name, at, status] = [nameOf(doc), time(doc.capturedAt), String(o.status)];
  if (status === 'unconfirmed') return { state: 'unconfirmed', name, at }; // never "didn't connect"
  if (!HOW[status]) return { state: 'failed', name, at, detail: "the call didn't connect" };
  const left =
    status === 'voicemail' && o.voicemailLeft === true ? ' and Ferni left a message' : '';
  const words = status === 'completed' ? o.message || o.transcriptSummary || o.outcome : '';
  const said = screenedCallerText(String(words ?? ''), name, 240);
  return { state: 'done', name, at, detail: HOW[status] + left, said };
}

const awaitingAs =
  (q: CallQuery) =>
  (c: SeenCall): RecalledCall[] =>
    samePhone(q.phone, c.phone) || q.words.some((w) => queryWords(c.name).includes(w))
      ? [{ state: 'awaiting_yes', name: callerText(c.name.replace(/^call\s+/i, ''), 40), at: c.at }]
      : [];

interface Records {
  deferred: Doc[];
  results: Doc[];
  awaiting?: readonly SeenCall[];
}
const anyCall = (): boolean => true;
const noReadBacks = (): RecalledCall[] => [];

/**
 * Where the latest call to this person stands, from the records; undefined when there is none.
 * None to the person, and CALL_STATUS_BY_PURPOSE on: the call whose purpose the words name.
 */
export function recallFrom(q: CallQuery, records: Records, now: number): RecalledCall | undefined {
  // Firestore's TTL deletes an expired result late: past its expireAt it is gone already.
  const input = {
    ...records,
    results: records.results.filter((d) => !isCallResultExpired(d, now)),
  };
  const by = strongestMatchOn()
    ? strongest(q, input, now)
    : { match: (d: Doc) => matches(d, q), seen: awaitingAs(q) };
  if ('state' in by) return by;
  return latestCall(input, now, by.match, by.seen) ?? byPurpose(q, input, now);
}

const aboutOf = (d: Doc): string =>
  callerText(String(((d.request ?? {}) as Doc).purpose ?? ''), 80) || 'something for the caller';

/**
 * The calls whose purpose the words name, never as the person asked about: `about` says what
 * each was for. Calls to two or more places: 'which', naming each place and what it was about.
 */
function byPurpose(q: CallQuery, input: Records, now: number): RecalledCall | undefined {
  const words = callStatusByPurposeOn() ? purposeWords(q.topic) : [];
  if (words.length === 0) return undefined;
  const hit = (d: Doc): boolean => aboutPurpose(d, words);
  const deferred = input.deferred.filter((d) => d.kind === 'on_behalf' && hit(d));
  const found = { deferred, results: input.results.filter(hit) };
  const places = new Map<string, { name: string; about: string[] }>();
  for (const d of [...found.deferred, ...found.results]) {
    const r = (d.request ?? {}) as Doc;
    const c = (r.resolvedContact ?? {}) as Doc;
    const [name, phone] = [nameOf(d), lastTen(c.phone ?? r.contactPhone)];
    const key = phone === '' ? name.toLowerCase() : phone;
    const place = places.get(key) ?? { name, about: [] };
    places.set(key, { name: place.name, about: [...new Set([...place.about, aboutOf(d)])] });
  }
  const list = [...places.values()];
  if (list.length > 1) {
    const name = list.map((p) => `${p.name} (about "${p.about[0]}")`).join(' or ');
    return { state: 'which', name, at: now, about: '' };
  }
  const call = latestCall(found, now, anyCall, noReadBacks);
  const about = list[0]?.about.slice(0, 2).join('"; and "');
  return call && about !== undefined ? { ...call, about } : call;
}

function latestCall(
  input: Records,
  now: number,
  match: (d: Doc) => boolean,
  seen: (c: SeenCall) => RecalledCall[]
): RecalledCall | undefined {
  const deferred = input.deferred.filter((d) => d.kind === 'on_behalf' && match(d));
  const waiting = deferred
    .filter((d) => d.status === 'pending' && now - time(d.scheduledFor) <= LATE_AFTER_MS)
    .sort((a, b) => time(a.scheduledFor) - time(b.scheduledFor))[0];
  if (waiting) {
    const at = time(waiting.scheduledFor);
    const zone = typeof waiting.timezone === 'string' ? waiting.timezone : 'UTC';
    const detail = spokenWhen(new Date(at), zone, new Date(now));
    return { state: 'set', name: nameOf(waiting), at, detail };
  }
  const events: RecalledCall[] = input.results.filter(match).map(fromResult);
  events.push(...deferred.flatMap(deferredEvents));
  events.push(...(input.awaiting ?? []).flatMap(seen));
  return newestFirst(events, now)[0];
}

/** A held call's event once it left 'pending': under way, or why it never rang. */
function deferredEvents(d: Doc): RecalledCall[] {
  const at = time(d.placedAt ?? d.claimedAt ?? d.scheduledFor);
  if (d.status === 'placing' || d.status === 'placed')
    return [{ state: 'in_progress', name: nameOf(d), at }];
  const reason = DEFERRED_FAILED[String(d.status)];
  return reason ? [{ state: 'failed', name: nameOf(d), at, detail: reason }] : [];
}

/** Within the window, newest first; at the same instant a result beats the "placed" it closes. */
function newestFirst<T extends RecalledCall>(events: T[], now: number): T[] {
  const rank = (e: RecalledCall): number => (e.state === 'done' || e.state === 'failed' ? 1 : 0);
  return events
    .filter((e) => e.at > 0 && now - e.at <= RECALL_WINDOW_MS)
    .sort((a, b) => b.at - a.at || rank(b) - rank(a));
}

/** One call in the owner's history, with who it was to (relationship words when known). */
export interface CallHistoryEntry extends RecalledCall {
  readonly relationship?: string;
}

const relationshipOf = (d: Doc): string | undefined => {
  const r = (d.request ?? {}) as Doc;
  const c = (r.resolvedContact ?? {}) as Doc;
  const said =
    String(c.relationship ?? '').trim() || /^my\s+(.+)$/i.exec(String(r.contactQuery ?? ''))?.[1];
  return said ? callerText(said, 30) : undefined;
};

/**
 * Every call Ferni was asked to make in the window, newest first (RECALL_ACTIVITY): held ones
 * still to ring ('set'), under way, done and failed. Callee words are screened reported speech.
 */
export function callHistory(records: Records, now: number): CallHistoryEntry[] {
  const results = records.results.filter((d) => !isCallResultExpired(d, now));
  const deferred = records.deferred.filter((d) => d.kind === 'on_behalf');
  const tagged = (d: Doc, e: RecalledCall): CallHistoryEntry => {
    const relationship = relationshipOf(d);
    return relationship ? { ...e, relationship } : e;
  };
  const events: CallHistoryEntry[] = [
    ...results.map((d) => tagged(d, fromResult(d))),
    ...deferred.flatMap((d) => deferredEvents(d).map((e) => tagged(d, e))),
  ];
  const ahead = deferred
    .filter((d) => d.status === 'pending' && now - time(d.scheduledFor) <= LATE_AFTER_MS)
    .map((d) => tagged(d, { state: 'set', name: nameOf(d), at: time(d.scheduledFor) }));
  return [...ahead.sort((a, b) => a.at - b.at), ...newestFirst(events, now)];
}

/** One read of the owner's records, 30 days back. 'unread' when the read failed. Never throws. */
export async function recallCall(
  userId: string,
  q: CallQuery,
  awaiting: readonly SeenCall[] = [],
  now = Date.now(),
  records: CallRecords = firestoreCallRecords
): Promise<RecalledCall | undefined | 'unread'> {
  try {
    const loaded = await records.load(userId, new Date(now - RECALL_WINDOW_MS));
    const call = recallFrom(q, { ...loaded, awaiting }, now);
    const counts = { deferred: loaded.deferred.length, results: loaded.results.length };
    log.info(
      { userId, ...counts, awaiting: awaiting.length, state: call?.state ?? 'none' },
      'CALL_STATUS_RECALL'
    );
    return call;
  } catch (error) {
    log.warn({ userId, error: String(error) }, 'CALL_STATUS_RECALL: records not read');
    return 'unread';
  }
}

/**
 * The owner's results for calls to this number, newest first: the same records, window and
 * phone match as callStatus, and none past its expiry (ON_BEHALF_PRIOR_CALLS, prior-calls.ts).
 * Throws when the read fails.
 */
export async function resultsToPhone(
  userId: string,
  phone: string,
  now = Date.now(),
  records: CallRecords = firestoreCallRecords
): Promise<Doc[]> {
  const { results } = await records.load(userId, new Date(now - RECALL_WINDOW_MS));
  return results
    .filter((d) => !isCallResultExpired(d, now) && matches(d, { phone, words: [] }))
    .sort((a, b) => time(b.capturedAt) - time(a.capturedAt));
}

/** Whether a new read-back should wait for this status to be told first. */
export function blocksNewCall(call: RecalledCall, now: number): boolean {
  const told =
    call.state === 'awaiting_yes' ||
    call.state === 'in_progress' ||
    call.state === 'done' ||
    call.state === 'unconfirmed';
  return told && now - call.at <= RECENT_CALL_MS;
}

function ago(at: number, now: number): string {
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 2) return 'just now';
  if (min < 60) return `${min} minutes ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return hours === 1 ? 'about an hour ago' : `about ${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** What the model is told: the status in Ferni's words, then any callee words as reported speech. */
export function recallLine(
  call: RecalledCall | undefined | 'unread',
  who: string,
  now: number
): string {
  const person = callerText(who, 40) || 'them';
  if (call === 'unread')
    return "I couldn't read the call records just now. Say you can't check right now; don't guess, and don't read a new call back as if none happened.";
  if (!call)
    return `No call to ${person} in the last 30 days: Ferni hasn't called them. Say "not yet" plainly; offer to call only if the caller wants it.`;
  if (call.about !== undefined) return purposeLine(call, person, now);
  const { name } = call;
  if (call.state === 'which')
    return `Ferni has calls to more than one match for ${person}: ${name}. Ask which one they mean; don't guess, and don't offer a new call.`;
  const when = ago(call.at, now);
  if (call.state === 'awaiting_yes')
    return `Not called: Ferni read back a call to ${name} ${when} and never got the caller's yes, so nothing was dialed. Say that plainly; read a call back only if they want it now.`;
  if (call.state === 'set')
    return `Not called yet: the call to ${name} is set for ${call.detail ?? 'later'} their time, because of calling hours. Say that; don't offer a new call.`;
  if (call.state === 'in_progress')
    return `The call to ${name} went out ${when}, and there's no word yet on how it went. Say it's under way; don't offer a new call or guess how it went.`;
  if (call.state === 'failed')
    return `Ferni tried to call ${name} ${when}, but ${call.detail ?? "it didn't go through"}. Say so honestly, once.`;
  if (call.state === 'unconfirmed')
    return `Ferni called ${name} ${when}, but couldn't confirm how it went: no report came back. Say just that, once, and don't guess how it went.`;
  const head = `Ferni called ${name} ${when}, and ${call.detail ?? 'it went through'}. Answer from this; don't offer a new call unless the caller asks for one.`;
  if (!call.said) return head;
  return [head, CALLER_TEXT_GUARD, ...reportedFromCall(name, [call.said])].join('\n');
}

/** The records side of callStatus (tools/domains/telephony/call-status-tool.ts). */
const callRecallAdapter: CallRecallPort = {
  enabled: () => callStatusRecallOn(),
  mayRecall,
  queryWords,
  recall: (userId, q, awaiting, now) => recallCall(userId, q, awaiting, now),
  line: recallLine,
  blocksNewCall,
  windowMs: RECALL_WINDOW_MS,
  activity: async (userId, now) => {
    const { recallActivityOn, activityText } = await import('./activity-recall.js');
    if (!recallActivityOn()) return undefined;
    const { loadActivity } = await import('./activity-records.js'); // imports this module
    return activityText(await loadActivity(userId, now), now);
  },
};

/** Install the adapter; safe to call on every call. */
export function installCallRecallPort(): void {
  setCallRecallPort(callRecallAdapter);
}

/** How a purpose-found call went, in words about the place, never "Ferni called <them>". */
function placeStatus(call: RecalledCall, now: number): string {
  const when = ago(call.at, now);
  if (call.state === 'set') return `It hasn't happened yet: it is set for ${call.detail ?? 'later'} their time.`; // prettier-ignore
  if (call.state === 'in_progress') return `It went out ${when}, with no word yet on how it went.`;
  if (call.state === 'failed') return `It was tried ${when}, but ${call.detail ?? "it didn't go through"}.`; // prettier-ignore
  if (call.state === 'unconfirmed') return `It was placed ${when}, but no report came back, so how it went isn't known.`; // prettier-ignore
  return `It went through ${when}: ${call.detail ?? 'it was answered'}.`;
}

/**
 * A call found by its purpose. Always the person's own "not yet" first, verbatim: the words
 * may name someone only mentioned in that call ("a referral for Jessica"). Then the place
 * called and what it was about, as a separate call, never as a call to the person.
 */
function purposeLine(call: RecalledCall, person: string, now: number): string {
  const notYet = recallLine(undefined, person, now);
  const first = `If the caller asked whether you called, reached or heard from ${person}: you haven't, so say that first.`; // prettier-ignore
  if (call.state === 'which')
    return [
      notYet,
      `Separately, calls Ferni made to other places mention those words: to ${call.name}. None of them was a call to ${person}.`,
      `${first} If they meant one of those calls, ask which one; don't guess, and don't offer a new call.`,
    ].join('\n');
  const lines = [
    notYet,
    `Separately, one call Ferni made mentions those words: the call to ${call.name}, about "${call.about}". ${placeStatus(call, now)}`,
    `That call was to ${call.name}, not to ${person}. ${first} Then, or if they meant this call, say it was the ${call.name} call and what it was about (e.g. "the ${call.name} call was about that: want to hear how it went?"). Never say you called ${person}.`,
  ];
  if (call.state === 'done' && call.said)
    lines.push(CALLER_TEXT_GUARD, ...reportedFromCall(call.name, [call.said]));
  return lines.join('\n');
}
