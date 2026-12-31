#!/usr/bin/env tsx
/**
 * Copy ONE person's own records from prod (the '(default)' database) into the dev
 * database ('ferni-dev'), so dev knows that person. Nobody else's records are read
 * for copying, and nothing is ever written to '(default)'.
 *
 *   npx tsx scripts/devdb/copy-user.ts --uid <uid>                       # dry run: counts only
 *   npx tsx scripts/devdb/copy-user.ts --uid <uid> --apply               # copy what dev lacks
 *   npx tsx scripts/devdb/copy-user.ts --uid <uid> --apply --overwrite   # replace what dev has
 *
 * What is copied: a short reviewed allowlist (dev-copy-allowlist.ts) of the person's
 * stores in the account-erasure catalog (ERASED_STORES in
 * src/services/platform/user-stores.ts): the account record, with only the fields dev
 * needs, and a few stores that hold no words. Everything else stays in prod, including
 * the person's memories: dev tests of memory and recall use fictional data. A store added
 * to the code later is not copied until it is reviewed and listed there. EXCLUDED_STORES
 * and EXCLUDED_SUBCOLLECTIONS below still name, with reasons, what must never be copied
 * even if listed. Every copied document goes
 * through the export's secret filter (export-redaction.ts) at every depth: token fields
 * (linkedInTokens, fcmTokens, pushToken, a workflow's secretKey, ...), sealed token
 * records and credential-looking values are dropped.
 *
 * Each document is copied with its id, its allowlisted subcollections and its field
 * types (Timestamps stay Timestamps), in batches of at most 500 writes. Documents dev
 * already has are skipped unless --overwrite. Output is counts per store, never a uid,
 * a name or a document's contents.
 *
 * Not copied: the phone profiles that are the same person (bogle_users/phone:{e164}).
 * They are keyed by a phone number, not this uid.
 */
import { DocumentReference, Firestore } from '@google-cloud/firestore';

import {
  ERASED_STORES,
  storeLabel,
  type OwnedStore,
} from '../../src/services/platform/user-stores.js';
import {
  isSecretDataMapKey,
  isSecretField,
  toPlain,
} from '../../src/services/platform/export-redaction.js';
import { DATA_MAPS, KEPT_FIELDS } from '../../src/services/platform/user-records-export.js';
import { isSyntheticUserId, namesNoAccount } from '../../src/utils/synthetic-user.js';
import {
  COPIED_FIELDS,
  COPIED_ROOT_STORES,
  COPIED_SUBCOLLECTION_REASONS,
} from './dev-copy-allowlist.js';
import { SENSITIVE_STORES, SENSITIVE_SUBCOLLECTIONS } from './sensitive-records.js';

export const SOURCE_DATABASE = '(default)';
export const DEST_DATABASE = 'ferni-dev';
const BATCH_LIMIT = 500;
const PAGE = 300;

const CREDENTIAL = 'a live credential: dev could act on the real account or device';
const QUEUE = 'an in-flight queue: the dev worker would send or place it for real';
const SCHEDULING =
  'a scheduling store: a dev job runner reading it would text the person a second time';
const OTHERS = "other people's identifiers or words, not the person's own";
const DEVICE = 'a linked device or account (ids, webhook URLs, sync state): dev could act on it';
const CRISIS = 'crisis records stay in prod';

/** Stores in ERASED_STORES that are not copied (labels as storeLabel writes them). */
export const EXCLUDED_STORES: Readonly<Record<string, string>> = {
  'phone_mappings[userId]': 'phone-number -> uid lookup index: routes real calls and texts',
  'user_profiles[firebaseUid]': 'access grants keyed by email: an email -> uid lookup',
  'voice_profile_index/{uid}': 'voiceprint index, an authenticator',
  'apple_calendar_tokens/{uid}': CREDENTIAL,
  'apple_health_tokens/{uid}': CREDENTIAL,
  'ios_sensor_sync_state/{uid}': DEVICE,
  'ecobee_tokens/{uid}': CREDENTIAL,
  'ecobee_pending_auth/{uid}': CREDENTIAL,
  'eight_sleep_tokens/{uid}': CREDENTIAL,
  'google_calendar_tokens/{uid}': `${CREDENTIAL} (the old plaintext root copy)`,
  'oura_tokens/{uid}': CREDENTIAL,
  'verification_codes/{uid}': CREDENTIAL,
  'developer_oauth_tokens[userId]': CREDENTIAL,
  'email_reply_tokens[userId]': 'reply addresses on prod emails: only prod reads those replies',
  'pending_actions[userId]': QUEUE,
  'scheduled_deliveries[userId]': QUEUE,
  'pending_inapp_messages[userId]': QUEUE,
  'outreach_triggers[userId]': QUEUE,
  'feature_held_texts[text.userId]': `${QUEUE}; held texts carry their words`,
  'message_drafts[userId]': `${QUEUE}; drafts name their recipients`,
  'delivery_orders[userId]': QUEUE,
  'tracked_appointments[userId]': `${QUEUE} (appointment follow-ups)`,
  'scheduled_appointments[userId]': `${QUEUE}; holds businesses' phones, forPerson, and booking call state`,
  'intelligence_queue[userId]': QUEUE,
  'durable_workflow_runs[userId]': `${QUEUE} (durable workflow execution runs)`,
  'saga_undo_records[userId]': `${QUEUE} (saga compensating rollback records)`,
  'resource_frontiers[userId]':
    "the prod workflow runner's per-resource locking leases: run state, not the person's",
  'holder_verification_sends/{uid}': 'a send-rate counter: throttles dev verification texts',
  'sms_rate_limits/{uid}': 'a send-rate counter: throttles dev SMS replies and reminder cooldowns',
  'call_capture_consent/{uid}': "consent to keep the person's prod calls, never a dev call's",
  'gdpr_exports[userId]': 'a finished export kept for a day: a second copy of everything above',
  'outreach_profiles/{uid}': SCHEDULING,
  'outreach_context/{uid}': SCHEDULING,
  'outreach_history/{uid}': SCHEDULING,
  'outreach_history[userId]': SCHEDULING,
  'daily_outreach_locks[userId]': "the prod daily run's send claims: run state, not the person's",
  'sponsored_identities[sponsorUserId]': `${OTHERS}: family members' names and phones`,
  'user_contacts/{uid}': `${OTHERS}: contacts`,
  'user_contacts[userId]': `${OTHERS}: contacts`,
  'contact_relationships[userId]': `${OTHERS}: contacts' phones and emails`,
  'contact_interactions[userId]': `${OTHERS}: contacts`,
  'contact_groups[userId]': `${OTHERS}: contacts`,
  'ferni_actions[userId]': `${OTHERS}: who Ferni was asked to reach (phone, email), tool args`,
  'concierge_requests[userId]': `${OTHERS}: businesses called for the person, with transcripts`,
  'feature_checkins[userId]': `${OTHERS}: texts sent for the person, with the recipient's phone and the callee's words`,
  'local_calendar_events[userId]': `${OTHERS}: events with attendees' email addresses`,
  'households/{uid}': `${OTHERS}: household members`,
  'voice_households[ownerId]': `${OTHERS}: household members' phones`,
  'share_invites[ownerId]': `${OTHERS}: invitees' emails`,
  'voice_referrals[referrerId]': `${OTHERS}: people referred`,
  'family_messages[toUserId]': `${OTHERS}: written by family members`,
  'family_shared_context[toUserId]': `${OTHERS}: shared by family members`,
  'consent[grants.{uid}]': `${OTHERS}: a contact's own consent record`,
  'consent[asks.{uid}]': `${OTHERS}: a contact's own consent record`,
  'guest_invites[uid]': `${OTHERS}: invites to a guest, keyed to her phone`,
  'user_projects[userId]': `${OTHERS}: project tasks may carry collaborator assignedTo names`,
  // also excluded as subcollections, at any depth, through EXCLUDED_NAMES
  'crisis_signals/{uid}': CRISIS,
  'crisis_events[userId]': CRISIS,
  ...SENSITIVE_STORES,
};

/**
 * Subcollections skipped by name, at ANY depth: under a {uid} record, under a
 * document found by an owner field, and under anything below those.
 */
export const EXCLUDED_SUBCOLLECTIONS: Readonly<Record<string, string>> = {
  ...SENSITIVE_SUBCOLLECTIONS,
  google_calendar_tokens: CREDENTIAL,
  outlook_tokens: CREDENTIAL, // OUTLOOK_CONNECT's sealed Microsoft grant
  push_subscriptions: CREDENTIAL,
  voice_profile: 'the voiceprint that recognizes the caller, an authenticator',
  pending_messages: QUEUE,
  deferred_calls: QUEUE,
  call_result_watchdogs: QUEUE,
  scheduled_calls: QUEUE,
  contacts: `${OTHERS}: contacts`,
  on_behalf_calls: `${OTHERS}: third parties' numbers and what they said`,
  call_retry_offers: `${OTHERS}: a retry holding the callee's number and purpose`,
  activity: `${OTHERS}: the errand ledger keeps what the called person said (theySaid)`,
  reminders: SCHEDULING,
  outreach_attempts: SCHEDULING,
  outreach_history: SCHEDULING,
  // Credentials and integrations whose names hold no credential word (isSecretField
  // catches the rest), then the queues, schedules and other people's data found when
  // COPIED_SUBCOLLECTIONS was classified (2026-10-30)
  smart_home: `${CREDENTIAL} (Hue, LIFX, Sonos keys)`,
  spotify_links: CREDENTIAL,
  calendar_providers: `${CREDENTIAL} (Outlook tokens)`,
  homekit: DEVICE,
  devices: DEVICE,
  spotify_room_config: DEVICE,
  webhooks: DEVICE,
  outlook_subscriptions: DEVICE,
  google_watch_channels: DEVICE,
  apple_polling_state: DEVICE,
  pending_events: QUEUE,
  pending_rides: QUEUE,
  scheduled_actions: QUEUE,
  action_executions: QUEUE,
  errands: `${QUEUE} (its effects outbox)`,
  scheduled_outreach: SCHEDULING,
  milestone_outreach: SCHEDULING,
  goals_outreach: SCHEDULING,
  proactive_outreach_log: SCHEDULING,
  item_mentions:
    'a derived ledger of when a todo was mentioned (store, ref, time; no text); without it dev only lists an item once more',
  life_outcomes:
    'consent-gated prod life-outcome and cohort-attribution ledger (LIFE_OUTCOME_LEDGER): stays in prod',
  brief_item_ledger:
    'per-env morning-brief surfacing backoff ledger (store, refHash, count, time; no text); dev tracks its own sends',
  calendar_trigger_dedupe:
    'per-env pre-meeting push dedupe ledger (48h TTL); dev tracks its own triggers',
  waiting_on: `${OTHERS}: pending follow-ups naming external recipients and email subjects`,
  frontier_cognitive:
    'derived Frontier 2027 cognitive beliefs, playbooks, and reminders (FRONTIER_COGNITIVE_LOOP): dev builds its own',
  family_checkin_schedules: SCHEDULING,
  meeting_followup_tasks: SCHEDULING,
  family_checkin_calls: `${OTHERS}: family members' phones`,
  contact_notes: `${OTHERS}: contacts`,
  contact_timing: `${OTHERS}: contacts`,
  guest_profiles: `${OTHERS}: event guests`,
  guest_intelligence: `${OTHERS}: event guests`,
  message_history: `${OTHERS}: messages sent on the person's behalf, with recipients`,
  group_sessions: `${OTHERS}: group calls, with every participant's words`,
  // Other people's emails, phones and words found when the allowlist was re-read for them
  // (2026-10-30, #3144 round 2). Some have no live writer today; the shape their readers
  // expect holds other people's data, so documents already in prod would too. Dev has no
  // Google tokens, so a fresh sync, not a copy, is its calendar source.
  meeting_interactions: `${OTHERS}: meeting attendees' emails and their commitments`,
  meeting_commitments: `${OTHERS}: attendees' emails and names`,
  email_intelligence: `${OTHERS}: correspondent profiles keyed by email address`,
  calendar_events: `${OTHERS}: synced events with attendees' emails`,
  event_planning: `${OTHERS}: guest lists with emails, phones and dietary needs`,
  calendar_conflicts: `${OTHERS}: provider events with attendees' emails`,
  meeting_outcomes: `${OTHERS}: attendees' emails and their commitments`,
  background_results: `${OTHERS}: on-behalf call results with the callee's number and transcript`,
  custom_agents: `${OTHERS}: legacy and mentor agents model a real person's voice and sayings`,
  conflict_records: `${OTHERS}: what the other person said in a conflict (otherSaid)`,
  special_dates: `${OTHERS}: a contact's phone beside the date`,
  unified_entities: `${OTHERS}: people with their phones (contact.phone)`,
  visual_memories: `${OTHERS}: OCR of uploaded images (screenshots, cards, letters)`,
  tool_executions: `${OTHERS}: tool arguments and results (recipients, messages)`,
  semantic_intelligence: `${OTHERS}: execution_records keeps the raw args of the last 100 tool calls`,
  // A guest's yes to being called into the person's calls (messaging/guest-consent)
  guest_consents: `${OTHERS}: guests' consent to be called in, keyed by their phone's hash`,
  // A named person's spoken consent to have their voice cloned (stores/voice-consent-store)
  voice_consents: `${OTHERS}: the name and words of the person whose voice is cloned`,
  teammate_notes: 'teammate notes stay in prod',
};

/**
 * A collection name excluded wherever it appears as a subcollection: the names above, the
 * collection of every EXCLUDED_STORES entry (credentials, queues, other people's data), any
 * reminders / *_reminders / outreach_* (SCHEDULING), and any name holding a credential word
 * (isSecretField: plaid_tokens, oauth_tokens, wearable_whoop_tokens, passkeys, ...).
 * ferni_commitments is kept: Ferni reads it in calls for follow-through and
 * nothing on dev delivers from it.
 */
const SCHEDULING_NAME = /^outreach_|(^|_)reminders$/;
const EXCLUDED_NAMES: ReadonlySet<string> = new Set([
  ...Object.keys(EXCLUDED_SUBCOLLECTIONS),
  ...Object.keys(EXCLUDED_STORES).map((label) => label.replace(/(\/\{uid\}|\[[^\]]+\])$/, '')),
]);
export const excludedSubcollection = (name: string): boolean =>
  SCHEDULING_NAME.test(name) || EXCLUDED_NAMES.has(name) || isSecretField(name);

/** The person's two records: the account record, and the only stores with copied subcollections */
const USER_RECORDS: ReadonlySet<string> = new Set(['bogle_users', 'users']);

/** The subcollections copied from under bogle_users/{uid} and users/{uid}: the allowlist */
export const COPIED_SUBCOLLECTIONS: ReadonlySet<string> = new Set(
  Object.keys(COPIED_SUBCOLLECTION_REASONS)
);

/** Whether a subcollection is copied: only under the account record, listed and not excluded */
export const copiedSubcollection = (name: string, underUserRecord: boolean): boolean =>
  underUserRecord && !excludedSubcollection(name) && COPIED_SUBCOLLECTIONS.has(name);

/**
 * Search-index entries (vectors, memory_vectors) left behind by type (metadata.entityType):
 * the index copy of a store that is itself excluded, carrying other people's data.
 */
export const EXCLUDED_INDEX_TYPES: Readonly<Record<string, string>> = {
  meeting_memory: `${OTHERS}: metadata.attendees holds attendees' emails (calendar-hooks.ts)`,
};

/** Whether a document is a search-index entry of an excluded type */
export function excludedIndexEntry(data: Record<string, unknown> | undefined): boolean {
  const type = (data?.metadata as { entityType?: unknown } | undefined)?.entityType;
  return typeof type === 'string' && Object.hasOwn(EXCLUDED_INDEX_TYPES, type);
}

/** What is copied: the catalog's stores on the allowlist, never an excluded one */
export const COPIED_STORES: readonly OwnedStore[] = ERASED_STORES.filter(
  (s) =>
    Object.hasOwn(COPIED_ROOT_STORES, storeLabel(s)) &&
    !Object.hasOwn(EXCLUDED_STORES, storeLabel(s))
);

/** A flag map with only flag names set to 'on' or 'off' */
function flagStatesOnly(flags: unknown): Record<string, string> {
  if (typeof flags !== 'object' || flags === null) return {};
  return Object.fromEntries(
    Object.entries(flags).filter(([, v]) => v === 'on' || v === 'off')
  ) as Record<string, string>;
}

/**
 * A copied root document with only its COPIED_FIELDS (the account record, a flag
 * override); a document under it as it is, since only allowlisted names get that far.
 */
export function copiedFieldsOnly(
  path: string,
  uid: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  const [root, id, ...rest] = path.split('/');
  const fields: ReadonlySet<string> | undefined = COPIED_FIELDS[root ?? ''];
  if (rest.length > 0 || id !== uid || fields === undefined) return data;
  const kept = Object.entries(data).filter(([k]) => fields.has(k));
  return Object.fromEntries(
    root === 'feature_flag_overrides' ? kept.map(([k, v]) => [k, flagStatesOnly(v)]) : kept
  );
}

/** Why this uid must not be copied, or null. One real Firebase uid only. */
export function uidRefusal(uids: readonly string[]): string | null {
  if (uids.length !== 1) return `exactly one --uid is required (got ${uids.length})`;
  const uid = uids[0] ?? '';
  if (isSyntheticUserId(uid) || namesNoAccount(uid) || /test/i.test(uid)) {
    return 'refusing a synthetic or test user';
  }
  // Firebase uids are alphanumeric; anything else is a phone profile, an anon: id or a typo
  if (!/^[A-Za-z0-9]{20,128}$/.test(uid)) return 'not a Firebase uid';
  return null;
}

/** Refuse unless reading from '(default)' and writing to 'ferni-dev', exactly. */
export function assertDatabases(source: Firestore, dest: Firestore): void {
  if (source.databaseId !== SOURCE_DATABASE || dest.databaseId !== DEST_DATABASE) {
    throw new Error(
      `refusing: copy reads ${SOURCE_DATABASE} and writes ${DEST_DATABASE} only ` +
        `(got ${source.databaseId} -> ${dest.databaseId})`
    );
  }
}

export interface StoreCount {
  found: number;
  copied: number;
  skipped: number;
}

const DROP = Symbol('drop');

/** Names a map's fields are judged by: see forDev() */
interface FieldNames {
  readonly keep: ReadonlySet<string>;
  readonly maps: ReadonlySet<string>;
  readonly dataMap?: boolean;
}
const NO_NAMES: FieldNames = { keep: new Set(), maps: new Set() };

/** The export's per-store exceptions for a document, by its collection path ({uid} for the uid) */
export function fieldNamesFor(path: string, uid: string): FieldNames {
  const label = path
    .split('/')
    .slice(0, -1)
    .map((seg) => (seg === uid ? '{uid}' : seg))
    .join('/');
  return { keep: new Set(KEPT_FIELDS[label]), maps: new Set(DATA_MAPS[label]) };
}

/**
 * A stored value as it is written to dev, with the "Take your story" export's secret
 * filter (export-redaction.ts) applied at every depth: a field whose name is a credential's
 * (isSecretField; isSecretDataMapKey inside a data map) is dropped, a sealed token record
 * ({ encrypted }) is dropped, and a string goes through toPlain, which drops a
 * credential-looking value and filters JSON held in a string. The export's per-store
 * exceptions (KEPT_FIELDS, DATA_MAPS) apply as they do there. Unlike the export, field
 * types are kept (Timestamps, GeoPoints, Bytes, vectors), and a DocumentReference, which
 * points into the source database, is rebound to dev.
 */
function forDev(value: unknown, dest: Firestore, names: FieldNames = NO_NAMES): unknown {
  if (value instanceof DocumentReference) return dest.doc(value.path);
  if (typeof value === 'string') return toPlain(value) ?? DROP;
  if (Array.isArray(value)) {
    return value.map((v) => forDev(v, dest)).filter((v) => v !== DROP);
  }
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    if (typeof (value as { encrypted?: unknown }).encrypted === 'string') return DROP;
    const isSecret = names.dataMap === true ? isSecretDataMapKey : isSecretField;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSecret(k) && !names.keep.has(k)) continue;
      const kept = forDev(v, dest, names.maps.has(k) ? { ...NO_NAMES, dataMap: true } : NO_NAMES);
      if (kept !== DROP) out[k] = kept;
    }
    return out;
  }
  return value; // Timestamp, GeoPoint, Bytes, VectorValue and scalars as they are
}

export async function copyUser(opts: {
  source: Firestore;
  dest: Firestore;
  uids: readonly string[];
  apply: boolean;
  overwrite?: boolean;
}): Promise<Record<string, StoreCount>> {
  const { source, dest, apply, overwrite = false } = opts;
  assertDatabases(source, dest);
  const refusal = uidRefusal(opts.uids);
  if (refusal) throw new Error(refusal);
  const uid = opts.uids[0] as string;

  const counts: Record<string, StoreCount> = {};
  let batch = dest.batch();
  let pending = 0;
  const flush = async (): Promise<void> => {
    if (pending > 0) await batch.commit();
    batch = dest.batch();
    pending = 0;
  };

  /** Copy these documents (same paths in dev), then everything under each. */
  const copyDocs = async (
    refs: DocumentReference[],
    count: StoreCount,
    underUserRecord: boolean
  ): Promise<void> => {
    for (let i = 0; i < refs.length; i += PAGE) {
      const page = refs.slice(i, i + PAGE);
      const snaps = await source.getAll(...page);
      const there = overwrite ? [] : await dest.getAll(...page.map((r) => dest.doc(r.path)));
      for (const [j, snap] of snaps.entries()) {
        if (!snap.exists) continue; // a parent that only holds subcollections
        if (excludedIndexEntry(snap.data())) continue; // nor counted: it stays in prod
        count.found += 1;
        if (there[j]?.exists) {
          count.skipped += 1;
          continue;
        }
        count.copied += 1;
        if (!apply) continue;
        const kept = copiedFieldsOnly(snap.ref.path, uid, snap.data() ?? {});
        const data = forDev(kept, dest, fieldNamesFor(snap.ref.path, uid));
        batch.set(dest.doc(snap.ref.path), data as Record<string, unknown>);
        if (++pending >= BATCH_LIMIT) await flush();
      }
      for (const ref of page) {
        for (const sub of await ref.listCollections()) {
          if (!copiedSubcollection(sub.id, underUserRecord)) continue;
          await copyDocs(await sub.listDocuments(), count, underUserRecord);
        }
      }
    }
  };

  for (const store of COPIED_STORES) {
    const count: StoreCount = { found: 0, copied: 0, skipped: 0 };
    const collection = source.collection(store.collection);
    if ('doc' in store) {
      await copyDocs([collection.doc(uid)], count, USER_RECORDS.has(store.collection));
    } else if ('field' in store) {
      const snap = await collection.where(store.field, '==', uid).select().get();
      await copyDocs(
        snap.docs.map((d) => d.ref),
        count,
        false
      );
    }
    if (count.found > 0) counts[storeLabel(store)] = count;
  }
  await flush();
  return counts;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const uids = argv.flatMap((a, i) => (a === '--uid' ? [argv[i + 1] ?? ''] : []));
  const apply = argv.includes('--apply');
  const overwrite = argv.includes('--overwrite');
  const refusal = uidRefusal(uids);
  if (refusal) {
    console.error(`copy-user: ${refusal}`);
    process.exit(2);
  }
  const projectId = process.env.GCP_PROJECT ?? 'johnb-2025';
  const source = new Firestore({ projectId, databaseId: SOURCE_DATABASE });
  const dest = new Firestore({ projectId, databaseId: DEST_DATABASE });
  const counts = await copyUser({ source, dest, uids, apply, overwrite });
  console.log(
    `${apply ? 'COPIED' : 'DRY RUN'} ${projectId}: ${SOURCE_DATABASE} -> ${DEST_DATABASE}` +
      ` (${process.env.FIRESTORE_EMULATOR_HOST ? 'emulator' : 'LIVE'})`
  );
  for (const [label, c] of Object.entries(counts)) {
    console.log(
      `  ${label}: ${c.found} found, ${c.copied} ${apply ? 'copied' : 'to copy'}, ${c.skipped} already in dev`
    );
  }
  const total = Object.values(counts).reduce((n, c) => n + c.copied, 0);
  console.log(
    `${total} document(s) ${apply ? 'copied' : 'would be copied'}.${apply ? '' : ' Add --apply to copy.'}`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e: unknown) => {
    // An error can quote a document path; the uid in it is written as {uid}
    const at = process.argv.indexOf('--uid');
    const uid = at >= 0 ? (process.argv[at + 1] ?? '') : '';
    const message = e instanceof Error ? e.message : String(e);
    console.error(`copy-user: ${uid ? message.replaceAll(uid, '{uid}') : message}`);
    process.exit(1);
  });
}
