/**
 * Regression tests for #3995: teammate notes (cross-persona-insights) must
 * suppress topics the caller asked Ferni to forget when FORGET_EVERY_READER=on,
 * fail closed when forgotten topics cannot be read, leave behavior unchanged
 * when the flag is off, and log zero caller values/names/quotes.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  topics: null as string[] | null,
  inProcess: [] as string[],
  logCalls: [] as unknown[][],
}));

vi.mock('../../../utils/safe-logger.js', () => {
  const make = (): Record<string, unknown> => ({
    debug: (...a: unknown[]) => state.logCalls.push(a),
    info: (...a: unknown[]) => state.logCalls.push(a),
    warn: (...a: unknown[]) => state.logCalls.push(a),
    error: (...a: unknown[]) => state.logCalls.push(a),
    child: () => make(),
  });
  return { createLogger: make, getLogger: make };
});

vi.mock('../insight-store.js', () => ({
  readStoredInsights: vi.fn(async () => null),
  changeStoredInsights: vi.fn(async () => undefined),
  isRecentDuplicate: () => false,
  insightChanges: {
    add: (i: unknown) => (prev: unknown[]) => [...prev, i],
    remove: (id: string) => (prev: Array<{ id: string }>) => prev.filter((x) => x.id !== id),
    dropExpired: (now: number) => (prev: Array<{ expiresAt: number }>) =>
      prev.filter((x) => x.expiresAt > now),
  },
}));

vi.mock('../../communication/insights-broadcast.js', () => ({
  getInsightsBroadcast: () => ({ publishInsight: vi.fn() }),
}));

vi.mock('../../stores/financial-store.js', () => ({
  getFinancialStore: () => ({
    getBudget: async () => null,
    getRecentTriggers: async () => [],
  }),
}));

vi.mock('../../stores/productivity-store.js', () => ({
  getProductivityStore: () => ({
    getHabits: async () => [],
    getGoals: async () => [],
  }),
}));

vi.mock('../../superhuman/index.js', () => ({
  loadUserCommitments: async () => [],
  assessBurnoutRisk: async () => ({ level: 'low', score: 0, indicators: [] }),
  findDormantDreams: async () => [],
  findUpcomingDates: async () => [],
}));

vi.mock('../../../memory/index.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../../memory/index.js')>();
  return {
    ...orig,
    forgottenInProcess: () => state.inProcess,
    forgottenPassageCheck: async () => {
      if (!orig.forgetEveryReaderEnabled()) return null;
      if (state.topics === null) return () => true; // fail closed
      const topics = state.topics;
      return (text: string) => orig.aboutForgotten(text, topics);
    },
  };
});

import {
  addCrossPersonaInsight,
  buildInsightBriefingForHandoff,
  buildInsightContext,
  getInsightsForPersona,
  getProactiveInsights,
} from '../cross-persona-insights.js';

let seq = 0;
const nextUser = () => `sam-rivera-team-${++seq}`;

describe('teammate notes forget isolation (#3995)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
    state.topics = [];
    state.inProcess = [];
    state.logCalls.length = 0;
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('leaves behavior unchanged when FORGET_EVERY_READER is off', async () => {
    const uid = nextUser();
    state.topics = ['northwind'];
    state.inProcess = ['northwind'];
    addCrossPersonaInsight(uid, {
      source: 'peter',
      target: 'ferni',
      priority: 'high',
      content: 'Sam Rivera mentioned the Northwind merger stress',
      category: 'work',
      proactive: true,
      oneTime: false,
    });

    const briefing = await buildInsightBriefingForHandoff(uid, 'ferni');
    expect(briefing.incomingInsights).toHaveLength(1);
    expect(getInsightsForPersona(uid, 'ferni')).toHaveLength(1);
    expect(getProactiveInsights(uid)).toHaveLength(1);
  });

  it('suppresses forgotten topics in handoff briefing, proactive notes, and sync getters when flag is on', async () => {
    vi.stubEnv('FORGET_EVERY_READER', 'on');
    const uid = nextUser();
    state.topics = ['northwind'];
    state.inProcess = ['northwind'];

    addCrossPersonaInsight(uid, {
      source: 'peter',
      target: 'ferni',
      priority: 'high',
      content: 'Sam Rivera mentioned the Northwind merger stress',
      category: 'work',
      proactive: true,
      oneTime: false,
    });
    addCrossPersonaInsight(uid, {
      source: 'maya',
      target: 'ferni',
      priority: 'high',
      content: 'Morning walks with Biscuit are on a five-day streak',
      category: 'habits',
      proactive: true,
      oneTime: false,
    });

    const briefing = await buildInsightBriefingForHandoff(uid, 'ferni');
    expect(briefing.incomingInsights.map((i) => i.content)).toEqual([
      'Morning walks with Biscuit are on a five-day streak',
    ]);
    expect(briefing.proactiveNotes.map((i) => i.content)).toEqual([
      'Morning walks with Biscuit are on a five-day streak',
    ]);
    expect(briefing.proactiveDiscoveries.join(' ')).not.toContain('Northwind');

    expect(getInsightsForPersona(uid, 'ferni').map((i) => i.insight.summary)).toEqual([
      'Morning walks with Biscuit are on a five-day streak',
    ]);
    expect(getProactiveInsights(uid).map((i) => i.content)).toEqual([
      'Morning walks with Biscuit are on a five-day streak',
    ]);
    expect(buildInsightContext(uid, 'ferni')).not.toContain('Northwind');

    const serializedLogs = JSON.stringify(state.logCalls);
    expect(serializedLogs).not.toContain('Northwind');
    expect(serializedLogs).not.toContain('Sam Rivera');
    expect(serializedLogs).not.toContain('Biscuit');
  });

  it('fails closed in buildInsightBriefingForHandoff when forgotten topics are unreadable', async () => {
    vi.stubEnv('FORGET_EVERY_READER', 'on');
    const uid = nextUser();
    state.topics = null;

    addCrossPersonaInsight(uid, {
      source: 'maya',
      target: 'ferni',
      priority: 'high',
      content: 'Mia suggested a Sunday hike',
      category: 'social',
      proactive: true,
      oneTime: false,
    });

    const briefing = await buildInsightBriefingForHandoff(uid, 'ferni');
    expect(briefing.incomingInsights).toEqual([]);
    expect(briefing.proactiveNotes).toEqual([]);
  });
});
