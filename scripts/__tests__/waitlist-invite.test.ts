/**
 * Inviting the waiting list: who is picked, that a dry run sends and writes
 * nothing, that an entry is marked approved only after its email went, and
 * that nobody is emailed twice. Fictional addresses only.
 */
import { describe, expect, it } from 'vitest';
import { buildMimeMessage } from '../../src/services/email-transport/mime.js';
import { buildInviteEmail } from '../waitlist-invite-email.js';
import { looksLikeTest, parseInviteArgs, pickInvitees, runInvite } from '../waitlist-invite.js';
import type { InviteEntry, InviteStore } from '../waitlist-invite.js';
import type { OutgoingEmail } from '../../src/types/email-sender.js';

const day = (d: number) => new Date(Date.UTC(2026, 9, d));
const e = (id: string, email: string, joined: number, extra: Partial<InviteEntry> = {}): InviteEntry => ({ id, email, status: 'pending', joinedAt: day(joined), ...extra }); // prettier-ignore

const SEED: InviteEntry[] = [
  e('a', 'ada.lovelace@gmail.com', 3),
  e('b', 'adalovelace+ferni@gmail.com', 1), // same inbox as a, joined first
  e('c', 'grace@hopper.dev', 2),
  e('d', 'test@hopper.dev', 4),
  e('e', 'joe@mailinator.com', 5),
  e('f', 'kay@hopper.dev', 6, { status: 'approved' }),
  e('g', 'kay+2@hopper.dev', 7), // kay is already in
  e('h', 'lin@hopper.dev', 8, { invitedAt: day(20) }),
  e('i', 'contestant@hopper.dev', 9), // "test" inside a word is not a test address
  e('j', 'not-an-email', 10),
];

function fake(entries = SEED, members: string[] = [], signedIn: string[] = []) {
  const writes: Array<{ id: string; fields: Record<string, unknown> }> = [];
  const sent: OutgoingEmail[] = [];
  const lines: string[] = [];
  const store: InviteStore = {
    list: async () => entries,
    isMember: async (email) => members.includes(email),
    hasSignedIn: async (email) => signedIn.includes(email),
    write: async (id, fields) => void writes.push({ id, fields }),
  };
  let fail = '';
  const deps = {
    store: async () => store,
    send: async (m: OutgoingEmail) => {
      if (m.to === fail) return { ok: false, provider: 'gmail' as const, error: 'quota' };
      sent.push(m);
      return { ok: true, provider: 'gmail' as const };
    },
    out: (l: string) => void lines.push(l),
    now: () => day(28),
  };
  return { deps, writes, sent, lines, failOn: (to: string) => void (fail = to) };
}

describe('pickInvitees', () => {
  it('oldest first, one per inbox, leaving out the in, the invited, tests and throwaways', () => {
    const { invite, skipped } = pickInvitees(SEED);
    expect(invite.map((x) => x.id)).toEqual(['b', 'c', 'i']);
    expect(skipped).toEqual({ admitted: 1, invited: 1, invalid: 1, disposable: 1, test: 1, duplicate: 2 }); // prettier-ignore
  });

  it('test words count as whole words only', () => {
    expect(looksLikeTest('test.user@hopper.dev')).toBe(true);
    expect(looksLikeTest('qa-demo1@hopper.dev')).toBe(true);
    expect(looksLikeTest('sam@example.com')).toBe(true);
    expect(looksLikeTest('team@ferni.ai')).toBe(true);
    expect(looksLikeTest('latest@hopper.dev')).toBe(false);
  });
});

describe('runInvite', () => {
  it('a dry run sends nothing and writes nothing', async () => {
    const f = fake();
    expect(await runInvite(['--project', 'p'], f.deps)).toBe(0);
    expect(f.sent).toEqual([]);
    expect(f.writes).toEqual([]);
    expect(f.lines.at(-1)).toContain('Nothing sent or written');
    expect(f.lines.join('\n')).not.toMatch(/grace@|adalovelace/);
  });

  it('--apply emails a group, then marks each approved with invitedAt', async () => {
    const f = fake();
    expect(await runInvite(['--project', 'p', '--group', '2', '--apply'], f.deps)).toBe(0);
    expect(f.sent.map((m) => m.to)).toEqual(['adalovelace+ferni@gmail.com', 'grace@hopper.dev']);
    expect(f.writes.map((w) => w.id)).toEqual(['b', 'c']);
    expect(f.writes[0]?.fields).toMatchObject({ status: 'approved', approvedVia: 'admin', invitedAt: day(28) }); // prettier-ignore
  });

  it('an active member is marked joined, not emailed, and does not use a seat', async () => {
    const f = fake(SEED, ['grace@hopper.dev']);
    await runInvite(['--project', 'p', '--group', '2', '--apply'], f.deps);
    expect(f.sent.map((m) => m.to)).toEqual(['adalovelace+ferni@gmail.com', 'contestant@hopper.dev']); // prettier-ignore
    expect(f.writes.find((w) => w.id === 'c')?.fields).toMatchObject({ status: 'joined' });
  });

  it('a failed send stops the run and leaves that person unwritten', async () => {
    const f = fake();
    f.failOn('grace@hopper.dev');
    expect(await runInvite(['--project', 'p', '--apply'], f.deps)).toBe(1);
    expect(f.writes.map((w) => w.id)).toEqual(['b']);
  });

  it('a second run invites nobody the first one did', async () => {
    const f = fake();
    await runInvite(['--project', 'p', '--group', '1', '--apply'], f.deps);
    const after = SEED.map((x) => (x.id === 'b' ? { ...x, status: 'approved', invitedAt: day(28) } : x)); // prettier-ignore
    const g = fake(after);
    await runInvite(['--project', 'p', '--group', '5', '--apply'], g.deps);
    expect(g.sent.map((m) => m.to)).toEqual(['grace@hopper.dev', 'contestant@hopper.dev']);
  });

  it('--include-unclaimed nudges earlier admits who never signed in, after the waiting, and keeps their status', async () => {
    const entries = [...SEED, e('k', 'max@hopper.dev', 11, { status: 'admitted' }), e('l', 'ruth@hopper.dev', 12, { status: 'joined' })]; // prettier-ignore
    const f = fake(entries, [], ['kay@hopper.dev']);
    await runInvite(['--project', 'p', '--include-unclaimed', '--apply'], f.deps);
    expect(f.sent.map((m) => m.to)).toEqual(['adalovelace+ferni@gmail.com', 'grace@hopper.dev', 'contestant@hopper.dev', 'max@hopper.dev']); // prettier-ignore
    expect(f.writes.find((w) => w.id === 'k')?.fields).toEqual({ invitedAt: day(28), updatedAt: day(28) }); // prettier-ignore
    const plain = fake(entries);
    await runInvite(['--project', 'p', '--apply'], plain.deps);
    expect(plain.sent.map((m) => m.to)).not.toContain('max@hopper.dev');
  });

  it('--preview-to sends one email to that address and reads nothing', async () => {
    const f = fake();
    await runInvite(['--project', 'p', '--preview-to', 'seth@hopper.dev', '--apply'], f.deps);
    expect(f.sent.map((m) => m.to)).toEqual(['seth@hopper.dev']);
    expect(f.writes).toEqual([]);
  });

  it('refuses a run without a project, or a group over the ceiling', () => {
    expect(() => parseInviteArgs(['--apply'])).toThrow(/--project/);
    expect(() => parseInviteArgs(['--project', 'p', '--group', '501'])).toThrow(/--group/);
  });
});

describe('the invite email', () => {
  it('is bulk mail with List-Unsubscribe, no em dashes, and nothing about the person but the To line', () => {
    const email = buildInviteEmail('grace@hopper.dev');
    const mime = buildMimeMessage(email, { address: 'hello@ferni.ai', name: 'Ferni' });
    expect(email.kind).toBe('bulk');
    expect(mime).toMatch(/^List-Unsubscribe: <mailto:/m);
    expect(`${email.text}${email.html}`).not.toMatch(/\u2014|\u2026|grace/);
  });
});
