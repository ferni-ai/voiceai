import type { ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  tick: vi.fn(async () => ({ woken: {}, effects: {} })),
  watch: vi.fn(async () => ({ watched: 0, settled: 0 })),
  live: vi.fn(async () => ({ activeCrisis: true })),
  place: vi.fn(async () => ({ ok: true, callId: 'call_42' })),
  dispatcher: vi.fn((deps: unknown) => deps),
}));

vi.mock('../../../services/stores/errand-store.js', () => ({
  firestoreErrandStore: () => ({ name: 'store' }),
}));
vi.mock('../../../services/stores/errand-outbox.js', () => ({
  firestoreEffectOutbox: () => ({ name: 'outbox' }),
}));
vi.mock('../../../execution/errand-effects.js', () => ({ runDurableErrandTick: h.tick }));
vi.mock('../../../execution/errand-calls.js', () => ({ watchErrandCalls: h.watch }));
vi.mock('../../../services/outreach/on-behalf-call-orchestrator.js', () => ({
  getOnBehalfCallOrchestrator: () => ({}),
}));
vi.mock('../../../services/actions/index.js', () => ({ liveSafetyState: h.live }));
vi.mock('../../../services/concierge/index.js', () => ({ placeConciergeBusinessCall: h.place }));
vi.mock('../../../execution/errand-dispatch.js', () => ({ errandDispatcher: h.dispatcher }));

import { handleRunErrands } from '../errand-jobs.js';

function res(): ServerResponse & { body: () => Record<string, unknown> } {
  let text = '';
  return {
    writeHead: vi.fn(),
    end: (t: string) => {
      text = t;
    },
    body: () => JSON.parse(text) as Record<string, unknown>,
  } as unknown as ServerResponse & { body: () => Record<string, unknown> };
}

describe('handleRunErrands', () => {
  beforeEach(() => vi.stubEnv('ERRANDS', 'on'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("reads the owner's live holds before any outward effect", async () => {
    const r = res();
    await handleRunErrands(r);

    expect(r.body()).toMatchObject({ success: true, job: 'run-errands' });
    const deps = (h.tick.mock.calls[0] as unknown[])[0] as {
      resolveSafety: ((userId: string) => Promise<unknown>) | null;
    };
    expect(typeof deps.resolveSafety).toBe('function');
    await expect(deps.resolveSafety?.('user_1')).resolves.toEqual({ activeCrisis: true });
    expect(h.live).toHaveBeenCalledWith('user_1', undefined);
  });

  it('runs errand effects through the action gate and errand calls on ERRANDS alone', async () => {
    vi.stubEnv('UNIFIED_ACTION_GATE', 'off');
    vi.stubEnv('CONCIERGE_LIVE_CALLS', 'off');
    await handleRunErrands(res());

    const deps = (h.tick.mock.calls[0] as unknown[])[0] as { env: Record<string, string> };
    expect(deps.env.UNIFIED_ACTION_GATE).toBe('on');
    const given = (h.dispatcher.mock.calls[0] as unknown[])[0] as {
      placeCall: (req: object) => Promise<unknown>;
    };
    await given.placeCall({ businessName: 'Bright Smiles' });
    expect(h.place).toHaveBeenCalledWith(
      { businessName: 'Bright Smiles' },
      expect.objectContaining({ CONCIERGE_LIVE_CALLS: 'on' })
    );
  });

  it('watches calls in flight before it drains the outbox', async () => {
    await handleRunErrands(res());
    expect(h.watch.mock.invocationCallOrder[0]).toBeLessThan(
      h.tick.mock.invocationCallOrder[0] ?? 0
    );
  });

  it('reads nothing with ERRANDS off', async () => {
    vi.stubEnv('ERRANDS', 'off');
    const r = res();
    await handleRunErrands(r);

    expect(r.body()).toMatchObject({ skipped: 'ERRANDS off' });
    expect(h.tick).not.toHaveBeenCalled();
    expect(h.watch).not.toHaveBeenCalled();
  });
});
