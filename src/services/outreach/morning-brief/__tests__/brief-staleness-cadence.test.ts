/**
 * End-to-end Wave 0 / PR C0.1 proofs through runMorningBriefs:
 * - 10d-overdue, 20d-old undated, snoozed, dismissed, and 3x-surfaced tasks send 0 texts.
 * - Mention 1 -> 48h backoff -> Mention 2 -> 96h backoff -> Mention 3 (finalCheck) -> auto-retire.
 * - Silence over nag when events/reminders are empty and open tasks are already surfaced.
 * - Alex personaId ('alex-chen') forwarded into sendGuardedText.
 */
import type { Firestore } from '@google-cloud/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuardedText, TextOutcome } from '../../guarded-text.js';
import { firestoreBriefItemLedgerStore } from '../../../stores/brief-item-ledger.js';
import { composeMorningBrief } from '../compose.js';

vi.mock('../../../calendar/calendar-service.js', () => ({ getEventsForDay: async () => [] }));
vi.mock('../../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => null,
}));
vi.mock('../../../../memory/recall/forget.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  forgottenTopicsOrNull: async () => [],
}));

const { readDay } = await import('../default-deps.js');
const { runMorningBriefs } = await import('../brief-job.js');

const SETH = 'uid-seth';
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_1 = new Date('2026-12-01T13:05:00.000Z'); // 08:05 America/New_York (EST, UTC-5)

function memoryLedgerDb() {
  const docs = new Map<string, Record<string, unknown>>();
  const docRef = (path: string) => ({
    id: path.split('/').pop() ?? '',
    get: async () => ({
      id: path.split('/').pop() ?? '',
      exists: docs.has(path),
      data: () => docs.get(path),
    }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      docs.set(path, opts?.merge ? { ...(docs.get(path) ?? {}), ...data } : { ...data });
    },
  });
  const collection = (path: string) => ({
    doc: (id: string) => ({
      ...docRef(`${path}/${id}`),
      collection: (sub: string) => collection(`${path}/${id}/${sub}`),
    }),
  });
  return { db: { collection } as unknown as Firestore, docs };
}

function makeDeps(user: Record<string, unknown>, db: Firestore) {
  const sendText = vi.fn(async (_t: GuardedText): Promise<TextOutcome> => ({ sent: true }));
  const sendPush = vi.fn(async () => true);
  const claims = new Set<string>();
  const deps = {
    env: { MORNING_BRIEF: 'on', MORNING_BRIEF_USERS: SETH },
    cohortUsers: async () => [],
    userDoc: async () => ({
      name: 'Seth',
      contactInfo: { timezone: 'America/New_York' },
      ...user,
    }),
    readDay: (uid: string, u: Record<string, unknown>, zone: string, now: Date) =>
      readDay(uid, u, zone, now, { MORNING_BRIEF: 'on' }),
    claims: {
      claim: async (uid: string, key: string, kind = 'morning') => {
        const k = `${uid}:${key}:${kind}`;
        if (claims.has(k)) return false;
        claims.add(k);
        return true;
      },
      release: async (uid: string, key: string, kind = 'morning') => {
        claims.delete(`${uid}:${key}:${kind}`);
      },
    },
    ledger: firestoreBriefItemLedgerStore(db) ?? undefined,
    sendText,
    sendPush,
  };
  return { deps, sendText, sendPush };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('morning brief staleness & silent-drop proofs', () => {
  it('drops a 10-day-overdue task and sends 0 texts', async () => {
    const { db } = memoryLedgerDb();
    const { deps, sendText, sendPush } = makeDeps(
      {
        productivityData: {
          tasks: [
            {
              id: 't-overdue',
              title: 'File old receipts',
              status: 'pending',
              dueDate: new Date(DAY_1.getTime() - 10 * DAY_MS).toISOString(),
            },
          ],
        },
      },
      db
    );
    const { report } = await runMorningBriefs(deps, DAY_1);
    expect(report.sent).toBe(0);
    expect(report.dropped).toEqual({ 'task-stale': 1 });
    expect(report.reasons).toEqual({ 'all-stale': 1 });
    expect(sendText).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });

  it('drops a 20-day-old undated task and sends 0 texts', async () => {
    const { db } = memoryLedgerDb();
    const { deps, sendText } = makeDeps(
      {
        productivityData: {
          tasks: [
            {
              id: 't-undated',
              title: 'Organize garage shelves',
              status: 'pending',
              createdAt: new Date(DAY_1.getTime() - 25 * DAY_MS).toISOString(),
              updatedAt: new Date(DAY_1.getTime() - 20 * DAY_MS).toISOString(),
            },
          ],
        },
      },
      db
    );
    const { report } = await runMorningBriefs(deps, DAY_1);
    expect(report.sent).toBe(0);
    expect(report.dropped).toEqual({ 'task-stale': 1 });
    expect(report.reasons).toEqual({ 'all-stale': 1 });
    expect(sendText).not.toHaveBeenCalled();
  });

  it('drops snoozed and dismissed tasks and sends 0 texts', async () => {
    const { db } = memoryLedgerDb();
    const { deps, sendText } = makeDeps(
      {
        productivityData: {
          tasks: [
            {
              id: 't-snoozed',
              title: 'Call insurance broker',
              status: 'pending',
              snoozedUntil: new Date(DAY_1.getTime() + 2 * DAY_MS).toISOString(),
              updatedAt: DAY_1.toISOString(),
            },
            {
              id: 't-dismissed',
              title: 'Cancel magazine',
              status: 'pending',
              dismissedAt: new Date(DAY_1.getTime() - DAY_MS).toISOString(),
              updatedAt: DAY_1.toISOString(),
            },
          ],
        },
      },
      db
    );
    const { report } = await runMorningBriefs(deps, DAY_1);
    expect(report.sent).toBe(0);
    expect(report.dropped).toEqual({ 'task-stale': 2 });
    expect(report.reasons).toEqual({ 'all-stale': 1 });
    expect(sendText).not.toHaveBeenCalled();
  });

  it('proves Mention 1 -> 48h backoff -> Mention 2 -> 96h backoff -> Mention 3 (finalCheck) -> auto-retire', async () => {
    const { db, docs } = memoryLedgerDb();
    const updatedAt = new Date(DAY_1.getTime() - DAY_MS).toISOString();
    const { deps, sendText } = makeDeps(
      {
        productivityData: {
          tasks: [
            {
              id: 't-q3',
              title: 'Review Q3 deck',
              status: 'pending',
              createdAt: updatedAt,
              updatedAt,
            },
          ],
        },
      },
      db
    );

    const dayResults: Array<{ day: number; sent: number; body?: string; dropped: unknown }> = [];
    for (let d = 0; d < 10; d++) {
      const now = new Date(DAY_1.getTime() + d * DAY_MS);
      const beforeCalls = sendText.mock.calls.length;
      const { report } = await runMorningBriefs(deps, now);
      const sentNow = sendText.mock.calls.length - beforeCalls;
      dayResults.push({
        day: d + 1,
        sent: report.sent,
        body: sentNow > 0 ? sendText.mock.calls[beforeCalls]?.[0].body : undefined,
        dropped: report.dropped,
      });
    }

    // Sent ONLY on Day 1 (M1), Day 3 (+48h, M2), and Day 7 (+96h after M2, M3 finalCheck).
    expect(dayResults.map((r) => r.sent)).toEqual([1, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
    expect(sendText).toHaveBeenCalledTimes(3);
    // Every sent morning brief carries Alex's personaId.
    for (const [call] of sendText.mock.calls) {
      expect(call.personaId).toBe('alex-chen');
    }
    // Day 2, 4, 5, 6 dropped by backoff.
    expect(dayResults[1]?.dropped).toEqual({ backoff: 1 });
    expect(dayResults[3]?.dropped).toEqual({ backoff: 1 });
    // Day 7 Mention 3 asks the final-check drop question.
    expect(dayResults[6]?.body).toContain("Still on your list, or reply 'drop'?");
    // Day 8+ dropped by max-mentions and auto-retired with retiredAt stamped.
    expect(dayResults[7]?.dropped).toEqual({ 'max-mentions': 1 });
    expect(dayResults[8]?.dropped).toEqual({ 'max-mentions': 1 });
    const ledgerEntry = [...docs.values()][0];
    expect(ledgerEntry).toMatchObject({ surfacedCount: 3 });
    expect(typeof ledgerEntry?.retiredAt).toBe('string');
    expect(JSON.stringify(ledgerEntry)).not.toContain('Review Q3 deck');
  });

  it('composeMorningBrief returns null when events/reminders are empty and all open tasks were already surfaced', () => {
    expect(
      composeMorningBrief({
        timeZone: 'America/New_York',
        name: 'Seth',
        events: [],
        reminders: [],
        tasks: ['Review Q3 deck'],
        commitments: [],
        allOpenPreviouslySurfaced: true,
      })
    ).toBeNull();
  });
});
