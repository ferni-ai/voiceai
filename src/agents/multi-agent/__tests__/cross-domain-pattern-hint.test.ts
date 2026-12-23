import { afterEach, describe, expect, it } from 'vitest';
import {
  cacheVocalBaseline,
  clearCachedVocalBaseline,
  getCachedVocalBaseline,
  isVocalBaselineErased,
  type VocalBaselineSnapshot,
} from '../../../intelligence/voice-biomarkers/index.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import type { CalendarEvent } from '../../../services/scheduling/index.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { eraseVocalBaselineForUser } from '../../../services/stores/vocal-baseline-store.js';
import type { TrackedCommitment } from '../commitment-verifier.js';
import { buildCrossDomainPatternHint } from '../cross-domain-pattern-hint.js';
import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';
import { consumePreRingBriefing, installPreRingPrefetch } from '../pre-ring-prefetch.js';

const NOW = 1_750_000_000_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function makeEvents(
  count: number,
  opts?: { cancelled?: boolean; isAllDay?: boolean }
): CalendarEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `ev-${i}`,
    userId: 'user-cd-test',
    title: `Review ${i + 1}`,
    startTime: new Date(NOW + (i + 1) * HOUR),
    endTime: new Date(NOW + (i + 1.5) * HOUR),
    isAllDay: opts?.isAllDay ?? false,
    reminders: [],
    source: 'google',
    cancelled: opts?.cancelled ?? false,
  }));
}

function makeOverdueCommitment(owner: 'self' | 'third_party' = 'self'): TrackedCommitment {
  return {
    id: `cm-${owner}`,
    userId: 'user-cd-test',
    summary: 'Send the budget update',
    owner,
    counterparty: owner === 'third_party' ? 'Alex' : undefined,
    createdAtMs: NOW - 4 * DAY,
    dueAtMs: NOW - 2 * DAY,
    status: 'overdue',
  };
}

function makeBaseline(opts?: {
  energyDb?: number;
  speechRateWps?: number;
  sampleCount?: number;
  updatedAtMs?: number;
}): VocalBaselineSnapshot {
  return {
    schemaVersion: 1,
    pitchSt: 10.5,
    energyDb: opts?.energyDb ?? -26,
    speechRateWps: opts?.speechRateWps ?? 2.1,
    jitter: 0.01,
    shimmer: 0.02,
    breathiness: 0.12,
    hnrDb: 18,
    spectralTiltDb: -2,
    sampleCount: opts?.sampleCount ?? 5,
    windowDays: 30,
    updatedAtMs: opts?.updatedAtMs ?? NOW - HOUR,
    createdAtMs: NOW - 5 * DAY,
  };
}

function makeBehaviorInput(sessionId: string, userId: string): LiveCallBehaviorsInput {
  return {
    session: {},
    sessionId,
    userId,
    cleanupFunctions: [],
  } as unknown as LiveCallBehaviorsInput;
}

const TEST_USERS = [
  'user-cd-off',
  'user-cd-single',
  'user-cd-pair-cv',
  'user-cd-pair-co',
  'user-cd-pair-vo',
  'user-cd-erased',
  'user-cd-stale',
  'user-cd-e2e',
];

describe('CROSS_DOMAIN_PATTERN_HINT (read-only multi-domain live briefing)', () => {
  afterEach(() => {
    for (const u of TEST_USERS) clearCachedVocalBaseline(u, false);
  });

  it('defaults off and produces no briefing when flag is off', () => {
    cacheVocalBaseline('user-cd-off', makeBaseline());
    const direct = buildCrossDomainPatternHint({
      userId: 'user-cd-off',
      events24h: makeEvents(5),
      commitments: [makeOverdueCommitment('self')],
      nowMs: NOW,
      env: {},
    });
    expect(direct).toBeNull();

    const input = makeBehaviorInput('sess-cd-off', 'user-cd-off');
    const detach = installPreRingPrefetch(
      input,
      {},
      {
        getDayEvents: () => makeEvents(5),
        getCommitments: () => [makeOverdueCommitment('self')],
        nowMs: NOW,
      }
    );
    expect(detach).toBeNull();
    expect(consumePreRingBriefing('sess-cd-off')).toBeNull();
  });

  it('stays silent when only a single domain is active (no false noise)', () => {
    const envOn = { CROSS_DOMAIN_PATTERN_HINT: 'on' };

    // Only packed calendar
    expect(
      buildCrossDomainPatternHint({
        userId: 'user-cd-single',
        events24h: makeEvents(5),
        commitments: [],
        nowMs: NOW,
        env: envOn,
      })
    ).toBeNull();

    // Only overdue self-commitment
    expect(
      buildCrossDomainPatternHint({
        userId: 'user-cd-single',
        events24h: makeEvents(1),
        commitments: [makeOverdueCommitment('self')],
        nowMs: NOW,
        env: envOn,
      })
    ).toBeNull();

    // Only low vocal baseline
    cacheVocalBaseline('user-cd-single', makeBaseline());
    expect(
      buildCrossDomainPatternHint({
        userId: 'user-cd-single',
        events24h: [...makeEvents(5, { cancelled: true }), ...makeEvents(5, { isAllDay: true })],
        commitments: [makeOverdueCommitment('third_party')],
        nowMs: NOW,
        env: envOn,
      })
    ).toBeNull();
  });

  it('emits one calm non-clinical hint when any two domains corroborate without raw metrics', () => {
    const envOn = { CROSS_DOMAIN_PATTERN_HINT: 'on' };

    // 1. Calendar + low vocal baseline
    cacheVocalBaseline('user-cd-pair-cv', makeBaseline({ energyDb: -26, speechRateWps: 2.8 }));
    const cv = buildCrossDomainPatternHint({
      userId: 'user-cd-pair-cv',
      events24h: makeEvents(4),
      commitments: [],
      nowMs: NOW,
      env: envOn,
    });
    expect(cv).toContain('packed upcoming schedule and quieter recent vocal energy');
    expect(cv).toContain('without citing acoustic readings, meeting counts, or dashboard metrics');
    expect(cv).not.toMatch(/-26|dB|4 meetings|—|\.\.\./);

    // 2. Calendar + overdue self-commitment
    const co = buildCrossDomainPatternHint({
      userId: 'user-cd-pair-co',
      events24h: makeEvents(4),
      commitments: [makeOverdueCommitment('self')],
      nowMs: NOW,
      env: envOn,
    });
    expect(co).toContain('packed upcoming schedule and overdue self-commitments');

    // 3. Low vocal baseline + overdue self-commitment
    cacheVocalBaseline('user-cd-pair-vo', makeBaseline({ energyDb: -18, speechRateWps: 2.1 }));
    const vo = buildCrossDomainPatternHint({
      userId: 'user-cd-pair-vo',
      events24h: [],
      commitments: [makeOverdueCommitment('self')],
      nowMs: NOW,
      env: envOn,
    });
    expect(vo).toContain('quieter recent vocal energy and overdue self-commitments');
  });

  it('respects GDPR vocal baseline erasure via eraseVocalBaselineForUser and ignores stale >30d baselines', async () => {
    const envOn = { CROSS_DOMAIN_PATTERN_HINT: 'on' };
    cacheVocalBaseline('user-cd-erased', makeBaseline());

    const beforeErase = buildCrossDomainPatternHint({
      userId: 'user-cd-erased',
      events24h: makeEvents(5),
      commitments: [],
      nowMs: NOW,
      env: envOn,
    });
    expect(beforeErase).toContain('quieter recent vocal energy');

    await eraseVocalBaselineForUser('user-cd-erased', null);
    expect(isVocalBaselineErased('user-cd-erased')).toBe(true);
    expect(getCachedVocalBaseline('user-cd-erased')).toBeUndefined();

    // After erasure only calendar remains -> no corroboration -> null
    const afterErase = buildCrossDomainPatternHint({
      userId: 'user-cd-erased',
      events24h: makeEvents(5),
      commitments: [],
      nowMs: NOW,
      env: envOn,
    });
    expect(afterErase).toBeNull();

    // Baseline older than 30 days does not corroborate
    cacheVocalBaseline('user-cd-stale', makeBaseline({ updatedAtMs: NOW - 35 * DAY }));
    expect(
      buildCrossDomainPatternHint({
        userId: 'user-cd-stale',
        events24h: makeEvents(5),
        commitments: [],
        nowMs: NOW,
        env: envOn,
      })
    ).toBeNull();
  });

  it('wires into Turn-1 installPreRingPrefetch and consumePreRingBriefing as a one-shot briefing', () => {
    const envOn = { CROSS_DOMAIN_PATTERN_HINT: 'on' };
    cacheVocalBaseline('user-cd-e2e', makeBaseline());
    const input = makeBehaviorInput('sess-cd-e2e', 'user-cd-e2e');

    const detach = installPreRingPrefetch(input, envOn, {
      getDayEvents: () => makeEvents(5),
      getCommitments: () => [makeOverdueCommitment('self')],
      nowMs: NOW,
    });
    expect(detach).not.toBeNull();

    const turn1 = consumePreRingBriefing('sess-cd-e2e');
    expect(turn1).toContain('Cross-domain pattern');
    expect(turn1).toContain('packed upcoming schedule');
    expect(turn1).toContain('quieter recent vocal energy');
    expect(turn1).toContain('overdue self-commitments');

    // One-shot: Turn 2 returns null
    expect(consumePreRingBriefing('sess-cd-e2e')).toBeNull();
    detach?.();
  });
});
