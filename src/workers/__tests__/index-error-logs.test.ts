/**
 * startAllWorkers logs a failed worker start and a skipped audio pool with the error class, never
 * its message (#4949): a worker's start error can quote what it read. The workers, the audio pool
 * and the metrics are replaced; each row imports the real module fresh with one step failing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
  return {
    SENTINEL,
    failure: () => new Error(`worker failed for ${SENTINEL}`),
    logged: [] as unknown[][],
    start: (): Promise<void> => Promise.resolve(),
    initPool: (): void => undefined,
  };
});

vi.mock('../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger: Record<string, unknown> = {
    trace: capture,
    debug: capture,
    info: capture,
    warn: capture,
    error: capture,
  };
  logger.child = () => logger;
  return {
    ...(await importOriginal<typeof import('../../utils/safe-logger.js')>()),
    createLogger: () => logger,
  };
});
vi.mock('../../services/observability/resilience-metrics.js', () => ({
  resilienceMetrics: { recordWorkerEvent: () => undefined },
}));
vi.mock('../analytics-worker.js', () => ({
  getAnalyticsWorker: () => undefined,
  startAnalyticsWorker: () => h.start(),
}));
vi.mock('../trust-worker.js', () => ({
  getTrustWorker: () => undefined,
  startTrustWorker: () => Promise.resolve(),
}));
vi.mock('../embedding-worker.js', () => ({
  getEmbeddingWorker: () => undefined,
  startEmbeddingWorker: () => Promise.resolve(),
}));
vi.mock('../summarization-worker.js', () => ({
  getSummarizationWorker: () => undefined,
  startSummarizationWorker: () => Promise.resolve(),
}));
vi.mock('../predictions-worker.js', () => ({
  getPredictionsWorker: () => undefined,
  startPredictionsWorker: () => Promise.resolve(),
  stopPredictionsWorker: () => Promise.resolve(),
}));
vi.mock('../audio-analysis-pool.js', () => ({
  initializeAudioAnalysisPool: () => h.initPool(),
  shutdownAudioAnalysisPool: () => undefined,
}));
vi.mock('../outreach-worker.js', () => ({}));
vi.mock('../base-worker.js', () => ({}));

/** The message of every captured line that holds the caller's words. */
const leaks = (): string[] =>
  h.logged.filter((a) => JSON.stringify(a).includes(h.SENTINEL)).map((a) => String(a[1]));
/** The line logged with `message` carries the error class, and no line holds the words. */
function expectClassOnly(message: string): void {
  const lines = h.logged.filter((a) => a[1] === message).map((a) => a[0]);
  expect(lines).toEqual([expect.objectContaining({ error: 'Error' })]);
  expect(leaks()).toEqual([]);
}
const fresh = async () => {
  vi.resetModules();
  return import('../index.js');
};

afterEach(() => {
  h.logged.length = 0;
  h.start = () => Promise.resolve();
  h.initPool = () => undefined;
});

describe('startAllWorkers logs failures without the caller words', () => {
  it('a worker start that fails', async () => {
    h.start = () => Promise.reject(h.failure());
    const { startAllWorkers } = await fresh();
    await expect(startAllWorkers()).rejects.toThrow();
    expectClassOnly('Worker startup failed');
  });

  it('an audio pool that fails to start', async () => {
    h.initPool = () => {
      throw h.failure();
    };
    const { startAllWorkers } = await fresh();
    await startAllWorkers();
    expectClassOnly('Audio analysis pool init skipped (non-critical)');
  });
});
