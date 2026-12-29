import { afterEach, describe, expect, it, vi } from 'vitest';

interface Deps {
  env: unknown;
  evalArmed: boolean;
}
const update = vi.fn(async (_input: unknown, _deps: Deps) => null);
const envForCaller = vi.fn(async () => ({ THEORY_OF_MIND: 'on' }));
const resolveCallerFlags = vi.fn(async (): Promise<Record<string, string>> => ({}));

vi.mock('../../intelligence/theory-of-mind/after-call.js', () => ({
  updateTheoryOfMindAfterCall: update,
}));
vi.mock('../../services/platform/cohort-flags.js', () => ({ envForCaller, resolveCallerFlags }));
vi.mock('../../memory/storage/mind-store.js', () => ({ firestoreMindStore: {} }));
vi.mock('../multi-agent/forgotten-filter.js', () => ({ forgottenFilter: async () => null }));

const { drainAfterCallTasks, runAfterCallTasks } =
  await import('../../services/session/after-call-tasks.js');
await import('../theory-of-mind-register.js');
const ctx = (userId: string) => ({
  userId,
  sessionId: 's1',
  turns: [],
  startedAt: new Date('2026-12-01T10:00:00Z'),
});

const run = async (userId: string): Promise<void> => {
  runAfterCallTasks(ctx(userId));
  await drainAfterCallTasks(2_000);
};

describe('theory-of-mind after-call task', () => {
  afterEach(() => vi.clearAllMocks());

  it('reads the flags as this caller had them, not from the next call', async () => {
    await run('u-river');
    expect(envForCaller).toHaveBeenCalledWith('u-river');
    const deps = update.mock.calls[0]?.[1];
    expect(deps?.env).toEqual({ THEORY_OF_MIND: 'on' });
    expect(deps?.evalArmed).toBe(false);
    expect(resolveCallerFlags).not.toHaveBeenCalled();
  });

  it("arms an eval caller only from that caller's own THEORY_OF_MIND=on", async () => {
    resolveCallerFlags.mockResolvedValueOnce({ THEORY_OF_MIND: 'on' });
    await run('voice-eval-river-01');
    expect(update.mock.calls[0]?.[1].evalArmed).toBe(true);

    resolveCallerFlags.mockResolvedValueOnce({});
    await run('voice-eval-river-01');
    expect(update.mock.calls[1]?.[1].evalArmed).toBe(false);

    resolveCallerFlags.mockRejectedValueOnce(new Error('down'));
    await run('voice-eval-river-01');
    expect(update.mock.calls[2]?.[1].evalArmed).toBe(false);
  });
});
