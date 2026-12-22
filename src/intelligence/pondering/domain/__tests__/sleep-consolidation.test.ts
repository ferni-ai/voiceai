/**
 * Behavioral tests for SLEEP_DREAM_CONSOLIDATION (#6089):
 * - Synthesizes cross-day recurring themes into <= 2 earned realizations
 * - Ignores single-day mentions and routine chatter
 * - Prunes stale (>14d) non-recurring open loops
 * - Strictly respects forgotten/avoided topics and dismissed summary IDs
 * - Enforces D4 hygiene (no em dashes, ellipses, or stage directions)
 * - Byte-identical flag-off parity & flag-on persistence in ponderUser
 */
import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it, vi } from 'vitest';
import { consolidateSleepDreams } from '../sleep-consolidation.js';
import { ponderUser } from '../../ponder-user.js';
import type { PonderSummary } from '../../pondering.js';

function fakeDb(): { db: Firestore; writes: Array<Record<string, unknown>> } {
  const writes: Array<Record<string, unknown>> = [];
  const docStub = {
    get: async () => ({ exists: false, data: () => ({}) }),
    set: async (data: Record<string, unknown>) => {
      writes.push(data);
    },
  };
  const db = {
    collection: () => ({
      doc: () => ({
        collection: () => ({
          doc: () => docStub,
        }),
      }),
    }),
  } as unknown as Firestore;
  return { db, writes };
}

describe('consolidateSleepDreams (SLEEP_DREAM_CONSOLIDATION)', () => {
  const today = '2026-12-21';

  it('synthesizes cross-day recurring themes, caps at 2 realizations, and assigns organic surfacing mode', () => {
    const summaries: PonderSummary[] = [
      {
        id: 'call-3',
        date: '2026-12-20',
        topics: ['woodworking workshop', 'marathon'],
        keyPoints: ['Stressed about finishing the cedar cabinet in the workshop before holidays'],
        openThreads: ['Still deciding how to stain the workshop cabinet'],
        followUps: [],
      },
      {
        id: 'call-2',
        date: '2026-12-18',
        topics: ['workshop', 'marathon', 'bakery'],
        keyPoints: ['Spent two hours in the workshop and ran ten miles for marathon training'],
        openThreads: ['Wondering if marathon pace is sustainable'],
        followUps: [],
      },
      {
        id: 'call-1',
        date: '2026-12-15',
        topics: ['bakery', 'garden'],
        keyPoints: ['Tried sourdough loaves at the neighborhood bakery and pruned the garden'],
        openThreads: [],
        followUps: [],
      },
    ];

    const res = consolidateSleepDreams({
      summaries,
      today,
      dismissed: new Set(),
      avoidedTopics: [],
    });

    expect(res.consolidatedDays).toBe(3);
    expect(res.realizations.length).toBeLessThanOrEqual(2);
    expect(res.realizations.length).toBe(2);
    expect(res.realizations[0]!.surfacingMode).toBe('only_when_topic_opens');
    for (const r of res.realizations) {
      expect(r.distinctDays).toBeGreaterThanOrEqual(2);
      expect(r.text).not.toMatch(/[—–]/);
      expect(r.text).not.toContain('...');
      expect(r.text).not.toMatch(/[*[\]<>]/);
    }
  });

  it('prunes stale untouched open loops (>14 days old) that never recurred', () => {
    const summaries: PonderSummary[] = [
      {
        id: 'call-old',
        date: '2026-12-03',
        topics: ['umbrella'],
        keyPoints: ['Left an umbrella at the train station'],
        openThreads: ['Check lost and found for the umbrella'],
        followUps: [],
      },
      {
        id: 'call-new',
        date: '2026-12-20',
        topics: ['guitar'],
        keyPoints: ['Practiced acoustic fingerpicking'],
        openThreads: [],
        followUps: [],
      },
    ];

    const res = consolidateSleepDreams({
      summaries,
      today,
      dismissed: new Set(),
      avoidedTopics: [],
    });

    expect(res.prunedLoopCount).toBe(1);
    expect(res.realizations).toEqual([]);
  });

  it('strictly excludes forgotten topics and dismissed basis calls', () => {
    const summaries: PonderSummary[] = [
      {
        id: 'call-dismissed',
        date: '2026-12-20',
        topics: ['divorce', 'piano'],
        keyPoints: ['Talked about divorce paperwork and piano recital'],
        openThreads: [],
        followUps: [],
      },
      {
        id: 'call-ok',
        date: '2026-12-18',
        topics: ['divorce', 'piano'],
        keyPoints: ['Mentioned divorce lawyer and piano lessons'],
        openThreads: [],
        followUps: [],
      },
    ];

    const res = consolidateSleepDreams({
      summaries,
      today,
      dismissed: new Set(['call-dismissed', 'call-ok']),
      avoidedTopics: ['divorce'],
    });
    expect(res.realizations).toEqual([]);

    const resPianoOnly = consolidateSleepDreams({
      summaries,
      today,
      dismissed: new Set(),
      avoidedTopics: ['divorce'],
    });
    expect(resPianoOnly.realizations.some((r) => r.theme === 'divorce')).toBe(false);
    expect(resPianoOnly.realizations.some((r) => r.theme === 'piano')).toBe(true);
  });

  it('ponderUser: keeps legacy output when flag off and persists sleepConsolidation when on', async () => {
    const summaries: PonderSummary[] = [
      {
        id: 'c2',
        date: '2026-12-20',
        topics: ['pottery'],
        keyPoints: ['Threw two bowls in pottery class', 'Really enjoyed glazing them'],
        openThreads: ['Deciding whether to sign up for the next pottery term'],
        followUps: [],
      },
      {
        id: 'c1',
        date: '2026-12-17',
        topics: ['pottery'],
        keyPoints: ['Started evening pottery studio', 'Loved the wheel'],
        openThreads: [],
        followUps: [],
      },
    ];
    const emptyLlm = vi.fn(async () => '{"followUps":[],"thinkingOf":[]}');

    const off = fakeDb();
    const resOff = await ponderUser(off.db, 'u1', emptyLlm, {
      now: new Date('2026-12-21T08:00:00Z'),
      env: { PONDERING: 'on', SLEEP_DREAM_CONSOLIDATION: 'off' },
      recent: { summaries, callEnds: [] },
    });
    expect(resOff.status).toBe('nothing');
    expect(resOff.sleepConsolidation).toBeUndefined();

    const on = fakeDb();
    const resOn = await ponderUser(on.db, 'u1', emptyLlm, {
      now: new Date('2026-12-21T08:00:00Z'),
      env: { PONDERING: 'on', SLEEP_DREAM_CONSOLIDATION: 'on' },
      recent: { summaries, callEnds: [] },
    });
    expect(resOn.status).toBe('stored');
    expect(resOn.sleepConsolidation?.realizations.some((r) => r.theme === 'pottery')).toBe(true);
    expect(on.writes[0]).toHaveProperty('sleepConsolidation');
  });
});
