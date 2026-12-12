/**
 * Issue #4687 (A2, plants L1 & L2): fact text is never logged on the
 * extraction validity, recall, supersession, or nightly transition paths,
 * with MEMORY_VALIDITY both on and off.
 *
 * Uses the fictional eval caller (Riley Test) and an invented sentinel string
 * so any accidental log line carrying entity/key/value text is caught.
 *
 * Vitest clears factory mock.results before each test (`clearMocks: true`),
 * so every module-level logger created at import time is snapshotted once at
 * module load and re-included alongside any lazily created loggers.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { runMemoryValidityJob } from '../../../api/scheduled-jobs/memory-validity-job.js';
import { warmTemporalParser } from '../../../understanding/temporal/resolve-time.js';
import { forgetCallerTimeZone, rememberCallerTimeZone } from '../../../utils/caller-time-zone.js';
import { createLogger, getLogger, safeLog } from '../../../utils/safe-logger.js';
import {
  formatRecall,
  loadRecallSnapshot,
  recallForTurn,
  type RecallStore,
} from '../../recall/session-recall.js';
import type { ExtractedFact } from '../deep-extraction-worker.js';
import { buildExtractionFirestoreWritePayloads } from '../extraction-firestore-docs.js';
import {
  supersedeNewFacts,
  type StoredFact,
  type SupersessionStore,
} from '../fact-supersession.js';
import { extractionValidity } from '../fact-validity.js';
import { planPastTransitions } from '../fact-validity-transition.js';

const SENTINEL = 'SENTINEL_FACT_VAL_7F3A9C2B';
const MONDAY_TOKYO = Date.parse('2026-12-07T01:00:00Z');
const TUESDAY_TOKYO = Date.parse('2026-12-08T03:00:00Z');
const FRIDAY_TOKYO = Date.parse('2026-12-11T03:00:00Z');

interface MockLogger {
  debug?: Mock;
  info?: Mock;
  warn?: Mock;
  error?: Mock;
  trace?: Mock;
  fatal?: Mock;
  child?: Mock;
}

const LOG_METHODS = ['debug', 'info', 'warn', 'error', 'trace', 'fatal'] as const;

/** File-scope logger used by the positive control to prove module-level spies survive clearMocks. */
const moduleScopeControlLog = createLogger({ module: 'module-scope-positive-control' });

function collectFromFactories(seed: readonly MockLogger[] = []): MockLogger[] {
  const seen = new Set<MockLogger>();
  const queue: MockLogger[] = [...seed];
  for (const factory of [createLogger, getLogger, safeLog] as unknown as Mock[]) {
    for (const res of factory.mock.results) {
      if (res.type === 'return' && res.value && typeof res.value === 'object') {
        queue.push(res.value as MockLogger);
      }
    }
  }
  while (queue.length > 0) {
    const logger = queue.pop();
    if (!logger || seen.has(logger)) continue;
    seen.add(logger);
    const { child } = logger;
    if (child && typeof child === 'function' && 'mock' in child) {
      for (const res of child.mock.results) {
        if (res.type === 'return' && res.value && typeof res.value === 'object') {
          queue.push(res.value as MockLogger);
        }
      }
    }
  }
  return [...seen];
}

/**
 * Snapshotted at module load time (after all module imports, BEFORE Vitest's
 * per-test `clearMocks` wipes `createLogger.mock.results`).
 */
const MODULE_LEVEL_LOGGERS: readonly MockLogger[] = collectFromFactories();

/** Collects every module-level logger plus any lazily created loggers and extra spies. */
function collectAllLoggers(extras: MockLogger[] = []): MockLogger[] {
  return collectFromFactories([...MODULE_LEVEL_LOGGERS, ...extras]);
}

function clearLoggerCalls(extras: MockLogger[] = []): void {
  for (const logger of collectAllLoggers(extras)) {
    for (const method of LOG_METHODS) {
      logger[method]?.mockClear();
    }
  }
}

function serializedLogCalls(extras: MockLogger[] = []): string[] {
  const lines: string[] = [];
  for (const logger of collectAllLoggers(extras)) {
    for (const method of LOG_METHODS) {
      const fn = logger[method];
      if (!fn || !('mock' in fn)) continue;
      for (const args of fn.mock.calls) {
        lines.push(JSON.stringify(args));
      }
    }
  }
  return lines;
}

const sentinelFact: ExtractedFact = {
  entityName: `Riley ${SENTINEL}`,
  factType: 'event',
  key: `interview_${SENTINEL}`,
  value: `Job interview at ${SENTINEL} Labs`,
  confidence: 0.9,
  temporalContext: 'Thursday',
};

beforeAll(async () => {
  expect(await warmTemporalParser()).toBe(true);
});

beforeEach(() => {
  clearLoggerCalls();
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetCallerTimeZone('riley-session', 'riley-test');
});

describe('fact text is never logged on validity, recall, supersession, or transition (#4687)', () => {
  it('positive control: catches a planted call on both module-level and inline loggers', () => {
    expect(MODULE_LEVEL_LOGGERS.length).toBeGreaterThan(0);

    // 1. Module-level logger created at import time (survives Vitest clearMocks).
    moduleScopeControlLog.info({ leaked: SENTINEL }, 'planted module-level log');
    expect(serializedLogCalls().some((line) => line.includes(SENTINEL))).toBe(true);

    // 2. Lazily created logger inside a test.
    clearLoggerCalls();
    const planted = createLogger({ module: 'inline-positive-control' });
    planted.info({ leaked: SENTINEL }, 'planted inline log');
    expect(serializedLogCalls().some((line) => line.includes(SENTINEL))).toBe(true);

    // 3. Shared getLogger() fallback.
    clearLoggerCalls();
    getLogger().warn(`leaked ${SENTINEL}`);
    expect(serializedLogCalls().some((line) => line.includes(SENTINEL))).toBe(true);
  });

  it.each(['on', 'off'] as const)(
    'MEMORY_VALIDITY=%s: no logger call carries the sentinel on extraction, recall, supersession, or transition',
    async (flag) => {
      vi.stubEnv('MEMORY_VALIDITY', flag);
      rememberCallerTimeZone('Asia/Tokyo', 'riley-session');

      const extractionLog: MockLogger = { debug: vi.fn() };
      clearLoggerCalls([extractionLog]);

      // 1. Extraction validity path (L1)
      const job = { sessionId: 'riley-session', turnNumber: 3, timestamp: new Date(MONDAY_TOKYO) };
      const validity = await extractionValidity('riley-test', job);
      const payloads = buildExtractionFirestoreWritePayloads(
        'riley-test',
        { entities: [], facts: [sentinelFact], relationships: [] },
        { ...job, validity },
        '2026-12-07T01:05:00.000Z',
        extractionLog as { debug: Mock }
      );
      expect(payloads.facts).toHaveLength(1);
      const firstFact = payloads.facts[0];
      expect(firstFact).toBeDefined();

      // 2. Recall path (upcoming + past)
      const storedDoc = {
        ...firstFact,
        validAt: '2026-12-09T15:00:00.000Z',
        invalidAt: '2026-12-10T15:00:00.000Z',
      };
      const recallStore: RecallStore = {
        facts: async () => [storedDoc],
        summaries: async () => [],
      };
      const snapshot = await loadRecallSnapshot(recallStore, 'riley-test');
      const upcomingPicked = recallForTurn(
        snapshot,
        `about ${SENTINEL}`,
        new Set(),
        4,
        2,
        new Map(),
        {
          semantic: new Map(),
          now: TUESDAY_TOKYO,
        }
      );
      formatRecall(upcomingPicked, [], 'Riley', TUESDAY_TOKYO);
      const pastPicked = recallForTurn(
        snapshot,
        `how did the ${SENTINEL} interview go?`,
        new Set(),
        4,
        2,
        new Map(),
        { semantic: new Map(), now: FRIDAY_TOKYO }
      );
      formatRecall(pastPicked, [], 'Riley', FRIDAY_TOKYO);

      // 3. Supersession path (L2)
      const older: StoredFact = {
        id: 'f-older',
        entityName: sentinelFact.entityName,
        key: sentinelFact.key,
        value: sentinelFact.value,
        extractedAt: '2026-12-07T01:05:00.000Z',
        validAt: '2026-12-09T15:00:00.000Z',
        invalidAt: '2026-12-10T15:00:00.000Z',
      };
      const newer: StoredFact = {
        id: 'f-newer',
        entityName: sentinelFact.entityName,
        key: sentinelFact.key,
        value: `Rescheduled ${SENTINEL} interview`,
        extractedAt: '2026-12-08T02:00:00.000Z',
      };
      const supStore: SupersessionStore = {
        facts: async () => [newer, older],
        markSuperseded: async () => undefined,
        cursor: async () => undefined,
        setCursor: async () => undefined,
      };
      const marked = await supersedeNewFacts('riley-test', {
        store: supStore,
        llm: async () => '[{"older": "O1", "newer": "N1"}]',
        since: new Date('2026-12-08T00:00:00Z'),
        now: new Date('2026-12-08T02:05:00Z'),
        validity: flag === 'on',
      });
      expect(marked).toBe(1);

      // 4. Nightly transition path (#4664 part 2)
      const planned = planPastTransitions(
        [{ ...older, factType: 'event' }],
        new Date(FRIDAY_TOKYO),
        'Asia/Tokyo'
      );
      expect(planned).toHaveLength(1);
      await runMemoryValidityJob(
        async () => ({
          listUsers: async () => ['rileyUid000000000000000000a'],
          flagEnabled: async () => true,
          userProfile: async () => ({ exists: true, erasing: false, timeZone: 'Asia/Tokyo' }),
          facts: async () => [{ ...older, factType: 'event' }],
          markPast: async () => undefined,
          held: async () => false,
        }),
        { env: { MEMORY_VALIDITY: flag }, now: new Date(FRIDAY_TOKYO) }
      );

      // Non-vacuous proof: module-level logger calls (e.g. fact-supersession.ts) were captured.
      const logged = serializedLogCalls([extractionLog]);
      expect(logged.some((line) => line.includes('Facts superseded'))).toBe(true);

      // Verify: NO logger call anywhere contains the sentinel text.
      const leaks = logged.filter((line) => line.includes(SENTINEL));
      expect(leaks).toEqual([]);
    }
  );
});
