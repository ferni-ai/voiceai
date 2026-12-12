/**
 * The worker classes log a failure with the error class, never its message (#4949). A worker's
 * error can quote what it was handling (an embedding job's text, an event's data), so each row
 * makes one real failure path fail with the caller's words in the error and checks that its line
 * carries the class and that no log line holds the words. Pub/Sub, the in-process event bus, the
 * stores and the embedding cache are replaced; the worker code runs as it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
  const state: {
    SENTINEL: string;
    failure: () => Error;
    logged: unknown[][];
    onAll: null | ((payload: unknown) => Promise<void>);
    sub: Record<string, (arg: unknown) => void>;
    pubsubFails: boolean;
    saveInsights: () => Promise<void>;
    saveEvolution: () => Promise<void>;
    cacheGet: (text: string) => Promise<{ ok: boolean }>;
  } = {
    SENTINEL,
    failure: () => new Error(`failed for ${SENTINEL}`),
    logged: [],
    onAll: null,
    sub: {},
    pubsubFails: false,
    saveInsights: () => Promise.resolve(),
    saveEvolution: () => Promise.resolve(),
    cacheGet: () => Promise.resolve({ ok: false }),
  };
  return state;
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
vi.mock('../../services/async-events/index.js', () => ({
  AsyncEvents: {
    onAll: (callback: (payload: unknown) => Promise<void>) => {
      h.onAll = callback;
      return () => {
        h.onAll = null;
      };
    },
    emit: () => undefined,
  },
}));
vi.mock('../../config/environment.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/environment.js')>()),
  skipOnNonProdDatabase: () => false,
}));
vi.mock('@google-cloud/pubsub', () => ({
  PubSub: class {
    constructor() {
      if (h.pubsubFails) throw h.failure();
    }
    subscription() {
      return {
        on: (event: string, handler: (arg: unknown) => void) => void (h.sub[event] = handler),
      };
    }
  },
}));
vi.mock('../../intelligence/collective/community-insights.js', () => ({
  getCommunityInsights: () => ({ recordEngagementSignal: () => undefined }),
  saveCommunityInsightsToFirestore: () => h.saveInsights(),
}));
vi.mock('../../intelligence/agent-evolution.js', () => ({
  getAgentEvolution: () => ({
    createAdjustmentFromCommunityPattern: () => undefined,
    updateStoryRankings: () => undefined,
  }),
  saveAgentEvolutionToFirestore: () => h.saveEvolution(),
}));
vi.mock('../../memory/embedding-cache.js', () => ({
  getEmbeddingCache: () => ({ get: (text: string) => h.cacheGet(text) }),
  embedCached: () => Promise.resolve({ ok: true, value: [0] }),
}));

import { AnalyticsWorker } from '../analytics-worker.js';
import { BaseWorker, LocalWorker } from '../base-worker.js';
import { EmbeddingWorker } from '../embedding-worker.js';

/** A worker whose own steps fail on request; everything else is the real base class. */
class Probe extends BaseWorker {
  fail = { setup: false, cleanup: false, process: false };
  constructor(projectId?: string) {
    super({ name: 'Probe', subscriptionName: 'probe-sub', projectId });
  }
  protected override async setup(): Promise<void> {
    if (this.fail.setup) throw h.failure();
    await Promise.resolve();
  }
  protected override async cleanup(): Promise<void> {
    if (this.fail.cleanup) throw h.failure();
    await Promise.resolve();
  }
  protected async process(): Promise<void> {
    if (this.fail.process) throw h.failure();
    await Promise.resolve();
  }
}
class LocalProbe extends LocalWorker {
  constructor() {
    super({ name: 'LocalProbe', subscriptionName: 'local-probe-sub' });
  }
  protected async process(): Promise<void> {
    await Promise.resolve();
    throw h.failure();
  }
}

/** The message of every captured line that holds the caller's words. */
const leaks = (): string[] =>
  h.logged.filter((a) => JSON.stringify(a).includes(h.SENTINEL)).map((a) => String(a[1]));
/** The line logged with `message` carries the error class, and no line holds the words. */
function expectClassOnly(message: string): void {
  const lines = h.logged.filter((a) => a[1] === message).map((a) => a[0]);
  expect(lines).toEqual([expect.objectContaining({ error: 'Error' })]);
  expect(leaks()).toEqual([]);
}
/** A handler the worker registered, or a failure naming the one it did not. */
function handler<T>(found: T | null | undefined, name: string): T {
  if (!found) throw new Error(`the worker registered no ${name} handler`);
  return found;
}
const send = async (payload: Record<string, unknown>): Promise<void> => {
  await handler(h.onAll, 'event')({ data: {}, ...payload });
};
/** `n` copies of one event, one after another. */
const sendMany = (n: number, payload: Record<string, unknown>): Promise<void> =>
  Array.from({ length: n }).reduce<Promise<void>>(
    async (prev) => prev.then(async () => send(payload)),
    Promise.resolve()
  );
const stoppable: Array<{ stop: () => Promise<void> }> = [];

beforeEach(() => {
  vi.stubEnv('GOOGLE_CLOUD_PROJECT', '');
  vi.stubEnv('WORKER_PUBSUB', 'on');
});
afterEach(async () => {
  await Promise.all(stoppable.splice(0).map(async (w) => w.stop()));
  h.logged.length = 0;
  h.sub = {};
  h.pubsubFails = false;
  h.saveInsights = () => Promise.resolve();
  h.saveEvolution = () => Promise.resolve();
  h.cacheGet = () => Promise.resolve({ ok: false });
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('the base worker logs failures without the caller words', () => {
  it('a start that fails', async () => {
    const w = new Probe();
    w.fail.setup = true;
    await expect(w.start()).rejects.toThrow();
    expectClassOnly('Failed to start worker');
  });

  it('a cleanup that fails', async () => {
    const w = new Probe();
    await w.start();
    w.fail.cleanup = true;
    await w.stop();
    expectClassOnly('Error during cleanup');
  });

  it('a Pub/Sub connection that fails', async () => {
    h.pubsubFails = true;
    const w = new Probe('a-project');
    stoppable.push(w);
    await w.start();
    expectClassOnly('Failed to connect to Pub/Sub');
  });

  it('a subscription error', async () => {
    const w = new Probe('a-project');
    stoppable.push(w);
    await w.start();
    handler(h.sub.error, 'error')(h.failure());
    expectClassOnly('Subscription error');
  });

  it('a Pub/Sub message that fails', async () => {
    const w = new Probe('a-project');
    stoppable.push(w);
    await w.start();
    w.fail.process = true;
    const nack = vi.fn();
    handler(
      h.sub.message,
      'message'
    )({ id: 'm1', data: Buffer.from('{"type":"x"}'), ack: vi.fn(), nack });
    await vi.waitFor(() => expect(nack).toHaveBeenCalled());
    expectClassOnly('Failed to process message');
  });

  it('an in-process event that fails', async () => {
    const w = new LocalProbe();
    stoppable.push(w);
    await w.start();
    await send({ type: 'x' });
    expectClassOnly('Local processing failed');
  });
});

describe('the analytics worker logs failures without the caller words', () => {
  let w: AnalyticsWorker;
  beforeEach(async () => {
    w = new AnalyticsWorker();
    stoppable.push(w);
    await w.start();
  });

  it('an interaction batch that fails to save', async () => {
    h.saveInsights = () => Promise.reject(h.failure());
    await sendMany(50, { type: 'analytics:interaction', personaId: 'p' });
    expectClassOnly('Failed to flush interaction batch');
  });

  it('an emotion batch that fails to save', async () => {
    h.saveInsights = () => Promise.reject(h.failure());
    await sendMany(20, {
      type: 'analytics:emotion-detected',
      personaId: 'p',
      data: { emotion: 'calm' },
    });
    expectClassOnly('Failed to flush emotion batch');
  });

  it('a pattern that fails to save', async () => {
    h.saveEvolution = () => Promise.reject(h.failure());
    await send({ type: 'learning:pattern-detected', personaId: 'p', data: { bestStrategy: 's' } });
    expectClassOnly('Failed to handle pattern detection');
  });

  it('a community insight that fails to save', async () => {
    h.saveInsights = () => Promise.reject(h.failure());
    await send({ type: 'learning:community-insight', personaId: 'p', data: { topic: 't' } });
    expectClassOnly('Failed to handle community insight');
  });

  it('a timed flush that fails', async () => {
    await w.stop();
    vi.useFakeTimers();
    await w.start();
    Reflect.set(w, 'flushBatches', () => Promise.reject(h.failure()));
    await vi.advanceTimersByTimeAsync(30_000);
    expectClassOnly('Batch flush failed');
  });
});

describe('the embedding worker logs failures without the caller words', () => {
  it('a job whose text the cache fails on', async () => {
    h.cacheGet = (text) => Promise.reject(new Error(`no cache entry for ${text}`));
    const w = new EmbeddingWorker();
    stoppable.push(w);
    await w.start();
    await send({ type: 'embedding:generate', data: { text: h.SENTINEL } });
    expectClassOnly('Embedding job failed');
  });
});
