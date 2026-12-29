#!/usr/bin/env tsx
/**
 * Let the waiting list in, one group at a time, with an invite email
 * (`pnpm tsx scripts/waitlist-invite.ts`). A dry run by default, like
 * waitlist-admin.ts: it sends and writes only with --apply and --project.
 *
 *   pnpm tsx scripts/waitlist-invite.ts --project <id> [--group N] [--include-unclaimed] [--apply]
 *   pnpm tsx scripts/waitlist-invite.ts --project <id> --preview-to <email> --apply
 *
 * Who is picked: people still waiting (pending, lapsed or no status), never
 * invited before, oldest first, one per inbox (canonicalEmail), leaving out
 * throwaway domains, test-looking addresses, team addresses and anyone who
 * already has an active account. Each one gets the invite email first; only
 * after it is sent is their entry marked approved (approvedVia 'admin', so the
 * approval lasts under DURABLE_ACCESS_GRANTS) with invitedAt, so a rerun never
 * emails anyone twice. They get in on their next sign-in (/api/waitlist/check).
 * --include-unclaimed also nudges people admitted earlier (a wave seat or an
 * approval) who never signed in (no Firebase Auth account); their status stays.
 *
 * This never rings anyone: the admin approve route places a welcome phone call
 * when an entry has a phone number, and this path does not use it.
 *
 * Emails go through the app's only transport, the ferni.ai Workspace mailbox
 * (src/services/email-transport), with your gcloud credentials signing as the
 * mailer account. Output masks every address.
 */
import { pathToFileURL } from 'node:url';
import { canonicalEmail, isDisposableEmail, isValidEmail } from '../src/services/waitlist/queue.js';
import { maskEmail, waitlistDocId } from './waitlist-admin.js';
import { buildInviteEmail } from './waitlist-invite-email.js';
/** The inbox rule (one address per person), for waitlist-admin's unsubscribe. */
export { canonicalEmail };
import type { OutgoingEmail, EmailSendResult } from '../src/types/email-sender.js';

export interface InviteEntry {
  id: string;
  email?: string;
  status?: string;
  joinedAt?: Date | null;
  invitedAt?: Date | null;
  /** They asked to stop (`ferni waitlist unsubscribe`): never emailed again, on any path. */
  unsubscribedAt?: Date | null;
}

export interface InviteStore {
  list: () => Promise<InviteEntry[]>;
  /** An active subscription (user_profiles or bogle_users) for this email. */
  isMember: (email: string) => Promise<boolean>;
  /** A Firebase Auth account exists for this email: they have signed in at least once. */
  hasSignedIn: (email: string) => Promise<boolean>;
  write: (docId: string, fields: Record<string, unknown>) => Promise<void>;
}

export interface InviteArgs {
  project?: string;
  group: number;
  apply: boolean;
  previewTo?: string;
  /** Also people admitted earlier who never signed in (a nudge; they may have had the admitted email). */
  includeUnclaimed: boolean;
}

/** One run's ceiling: well under the mailbox's ~2,000 sends a day, shared with all app mail. */
export const MAX_GROUP = 500;
const WAITING = new Set(['pending', 'lapsed', '']);
/** Let in before but maybe never came: a seat or an approval, not 'joined'. */
const UNCLAIMED = new Set(['admitted', 'approved']);
const TEST_DOMAINS = new Set(['example.com', 'example.org', 'example.net', 'test.com', 'ferni.ai']);
const TEST_WORDS = new Set(['test', 'testing', 'tester', 'demo', 'eval', 'fake', 'asdf', 'qwerty', 'dummy', 'noreply']); // prettier-ignore

export function parseInviteArgs(argv: string[]): InviteArgs {
  const a: InviteArgs = { group: 50, apply: false, includeUnclaimed: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    const eq = arg.indexOf('=');
    const [flag, inline] = eq > 0 ? [arg.slice(0, eq), arg.slice(eq + 1)] : [arg, undefined];
    const value = (): string => {
      const v = inline ?? argv[++i];
      if (!v || v.startsWith('--')) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === '--apply') a.apply = true;
    else if (flag === '--include-unclaimed') a.includeUnclaimed = true;
    else if (flag === '--project') a.project = value();
    else if (flag === '--preview-to') a.previewTo = value();
    else if (flag === '--group') {
      const v = value();
      a.group = Number(v);
      if (!Number.isInteger(a.group) || a.group < 1 || a.group > MAX_GROUP)
        throw new Error(`--group: a whole number from 1 to ${MAX_GROUP}, not ${v}`);
    } else throw new Error(`unknown option ${arg}`);
  }
  if (!a.project) throw new Error('reads Firestore: give --project <id>');
  if (a.previewTo !== undefined && !isValidEmail(a.previewTo)) throw new Error('--preview-to needs an email'); // prettier-ignore
  return a;
}

/** A team, test or placeholder address: whole words of the local part, never substrings. */
export function looksLikeTest(email: string): boolean {
  const lower = email.trim().toLowerCase();
  const at = lower.lastIndexOf('@');
  const domain = lower.slice(at + 1);
  if (TEST_DOMAINS.has(domain) || domain.endsWith('.test') || domain.endsWith('.example')) return true; // prettier-ignore
  const words = lower
    .slice(0, at)
    .split(/[^a-z]+/)
    .filter(Boolean);
  return words.some((w) => TEST_WORDS.has(w));
}

export interface Pick {
  invite: InviteEntry[];
  /** Admitted earlier, never invited by this script: candidates for --include-unclaimed. */
  unclaimed: InviteEntry[];
  skipped: Record<
    'admitted' | 'invited' | 'unsubscribed' | 'invalid' | 'disposable' | 'test' | 'duplicate',
    number
  >;
}

type SkipReason = keyof Pick['skipped'];

/** A usable address for a person, not a test, team or throwaway one. */
const personal = (email: string | undefined): email is string =>
  email !== undefined && isValidEmail(email) && !isDisposableEmail(email) && !looksLikeTest(email);

/** Why a waiting entry is left out, or null to invite it. */
function skipReason(
  e: InviteEntry,
  taken: ReadonlySet<string>,
  optedOut: ReadonlySet<string>
): SkipReason | null {
  // An opt-out covers the inbox, so every spelling of it on the list is left alone.
  const inbox = e.email !== undefined && isValidEmail(e.email) ? canonicalEmail(e.email) : null;
  if (e.unsubscribedAt || (inbox !== null && optedOut.has(inbox))) return 'unsubscribed';
  if (e.invitedAt) return 'invited';
  if (!WAITING.has(e.status ?? '')) return 'admitted';
  if (e.email === undefined || !isValidEmail(e.email)) return 'invalid';
  if (isDisposableEmail(e.email)) return 'disposable';
  if (looksLikeTest(e.email)) return 'test';
  return taken.has(canonicalEmail(e.email)) ? 'duplicate' : null;
}

/** Everyone still to invite, oldest first, before the member check (which needs a read each). */
export function pickInvitees(entries: InviteEntry[]): Pick {
  const skipped: Pick['skipped'] = { admitted: 0, invited: 0, unsubscribed: 0, invalid: 0, disposable: 0, test: 0, duplicate: 0 }; // prettier-ignore
  // Someone already in or invited under any spelling of their inbox is not invited again.
  const taken = new Set(
    entries
      .filter(
        (e) =>
          e.email !== undefined &&
          isValidEmail(e.email) &&
          (e.invitedAt != null || !WAITING.has(e.status ?? ''))
      ) // prettier-ignore
      .map((e) => canonicalEmail(e.email ?? ''))
  );
  const optedOut = new Set(
    entries
      .filter((e) => e.unsubscribedAt && e.email !== undefined && isValidEmail(e.email))
      .map((e) => canonicalEmail(e.email ?? ''))
  );
  const oldestFirst = [...entries].sort((x, y) => (x.joinedAt?.getTime() ?? 0) - (y.joinedAt?.getTime() ?? 0)); // prettier-ignore
  const invite: InviteEntry[] = [];
  const unclaimed: InviteEntry[] = [];
  const unclaimedSeen = new Set<string>();
  for (const e of oldestFirst) {
    const why = skipReason(e, taken, optedOut);
    if (why !== null) skipped[why]++;
    if (why === null) {
      taken.add(canonicalEmail(e.email ?? ''));
      invite.push(e);
    } else if (why === 'admitted' && UNCLAIMED.has(e.status ?? '') && personal(e.email)) {
      const key = canonicalEmail(e.email);
      if (!unclaimedSeen.has(key)) unclaimed.push(e);
      unclaimedSeen.add(key);
    }
  }
  return { invite, unclaimed, skipped };
}

export interface InviteDeps {
  store: (project: string) => Promise<InviteStore>;
  send: (email: OutgoingEmail) => Promise<EmailSendResult>;
  out: (line: string) => void;
  now?: () => Date;
  /** Pause between sends, so a group doesn't burst the mailbox. */
  pause?: () => Promise<void>;
}

type Outcome = 'invited' | 'would-invite' | 'member' | 'signed-in' | 'failed';

/** One person: check, send, then write. Nothing is written before the email went. */
async function inviteOne(
  e: InviteEntry,
  unclaimed: boolean,
  apply: boolean,
  store: InviteStore,
  deps: InviteDeps
): Promise<Outcome> {
  const now = deps.now ?? (() => new Date());
  const email = (e.email ?? '').trim();
  // Admitted before and signed in once already: they found the door, no nudge.
  if (unclaimed && (await store.hasSignedIn(email))) return 'signed-in';
  // An active member already came in (a plan with no sign-in record still counts): no invite, no nudge.
  if (await store.isMember(email)) {
    if (apply) await store.write(e.id, { status: 'joined', inQueue: false, joinedVia: 'active-profile', updatedAt: now() }); // prettier-ignore
    return 'member';
  }
  if (!apply) {
    deps.out(`  would invite ${maskEmail(email)} (joined ${e.joinedAt?.toISOString().slice(0, 10) ?? '?'})`); // prettier-ignore
    return 'would-invite';
  }
  const res = await deps.send(buildInviteEmail(email));
  if (!res.ok) {
    deps.out(`stopped: email to ${maskEmail(email)} failed (${res.error ?? String(res.status)})`);
    return 'failed';
  }
  const at = now();
  await store.write(e.id, unclaimed ? { invitedAt: at, updatedAt: at } : { status: 'approved', approvedAt: at, approvedBy: 'cli-invite', approvedVia: 'admin', invitedAt: at, updatedAt: at }); // prettier-ignore
  deps.out(`  invited ${maskEmail(email)}`);
  await deps.pause?.();
  return 'invited';
}

async function sendPreview(a: InviteArgs, to: string, deps: InviteDeps): Promise<number> {
  if (!a.apply) {
    deps.out(`DRY RUN, would send one preview to ${maskEmail(to)}. Add --apply to send.`);
    return 0;
  }
  const res = await deps.send(buildInviteEmail(to));
  deps.out(res.ok ? `preview sent to ${maskEmail(to)}` : `preview failed: ${res.error ?? String(res.status)}`); // prettier-ignore
  return res.ok ? 0 : 1;
}

export async function runInvite(argv: string[], deps: InviteDeps): Promise<number> {
  const a = parseInviteArgs(argv);
  if (a.previewTo !== undefined) return sendPreview(a, a.previewTo, deps);
  const store = await deps.store(a.project ?? '');
  const pick = pickInvitees(await store.list());
  const s = pick.skipped;
  deps.out(`still to invite: ${pick.invite.length} (left out: ${s.admitted} already in, ${s.invited} invited before, ${s.unsubscribed} unsubscribed, ${s.duplicate} duplicates, ${s.test} test or team, ${s.disposable} throwaway, ${s.invalid} no valid email)`); // prettier-ignore
  if (a.includeUnclaimed) deps.out(`admitted before, to check for a sign-in: ${pick.unclaimed.length}`); // prettier-ignore
  const queue = [...pick.invite.map((e) => ({ e, unclaimed: false })), ...(a.includeUnclaimed ? pick.unclaimed.map((e) => ({ e, unclaimed: true })) : [])]; // prettier-ignore
  let sent = 0;
  let members = 0;
  for (const { e, unclaimed } of queue) {
    if (sent >= a.group) break;
    // One at a time on purpose: a failed send stops the group before anyone else is emailed.
    // eslint-disable-next-line no-await-in-loop
    const outcome = await inviteOne(e, unclaimed, a.apply, store, deps);
    if (outcome === 'failed') {
      deps.out(`${sent} sent; nothing written for the rest.`);
      return 1;
    }
    if (outcome === 'member') members++;
    if (outcome === 'invited' || outcome === 'would-invite') sent++;
  }
  deps.out(`${a.apply ? 'invited' : 'DRY RUN, would invite'} ${sent}; ${members} already members${a.apply ? ' (marked joined)' : ''}.`); // prettier-ignore
  if (!a.apply) deps.out('Nothing sent or written. Add --apply to send.');
  return 0;
}

const activeSub = (d: Record<string, unknown> | undefined): boolean =>
  (d?.subscription as { status?: string } | undefined)?.status === 'active';

/** The real store: Firestore in exactly `project`, with your gcloud credentials. */
async function firestoreInviteStore(project: string): Promise<InviteStore> {
  const { applicationDefault, initializeApp } = await import('firebase-admin/app');
  const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
  const { getFirestoreDatabase } = await import('../src/config/environment.js');
  const app = initializeApp({ projectId: project, credential: applicationDefault() }, `invite-${project}`); // prettier-ignore
  const db = getFirestore(app, getFirestoreDatabase());
  const date = (t: unknown): Date | null => (t instanceof Timestamp ? t.toDate() : t instanceof Date ? t : null); // prettier-ignore
  return {
    list: async () =>
      (await db.collection('waitlist').get()).docs.map((d) => {
        const x = d.data() as { email?: string; status?: string; joinedAt?: unknown; timestamp?: unknown; createdAt?: unknown; invitedAt?: unknown; unsubscribedAt?: unknown }; // prettier-ignore
        return { id: d.id, email: x.email, status: x.status, joinedAt: date(x.joinedAt ?? x.timestamp ?? x.createdAt), invitedAt: date(x.invitedAt), unsubscribedAt: date(x.unsubscribedAt) }; // prettier-ignore
      }),
    isMember: async (email) => {
      const profile = await db.collection('user_profiles').doc(waitlistDocId(email)).get();
      if (activeSub(profile.data())) return true;
      const bogle = await db.collection('bogle_users').where('email', '==', email.toLowerCase()).limit(1).get(); // prettier-ignore
      return activeSub(bogle.docs[0]?.data());
    },
    hasSignedIn: async (email) => {
      const { getAuth } = await import('firebase-admin/auth');
      try {
        await getAuth(app).getUserByEmail(email);
        return true;
      } catch (error: unknown) {
        if ((error as { code?: string }).code === 'auth/user-not-found') return false;
        throw error;
      }
    },
    write: async (id, fields) => void (await db.collection('waitlist').doc(id).set(fields, { merge: true })), // prettier-ignore
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { getEmailSender } = await import('../src/services/email-transport/index.js');
  const sender = getEmailSender();
  runInvite(process.argv.slice(2), {
    store: firestoreInviteStore,
    send: async (email) => sender.send(email),
    out: (l) => console.log(l),
    pause: async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 1_500);
      });
    },
  })
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
}
