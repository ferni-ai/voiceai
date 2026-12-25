/**
 * CIRCUIT_ONE_CLASS (issue #6260): with the flag on, the self-healing breaker lets the shared
 * utils breaker count. These rows drive an old-style and a shared-backed breaker through the same
 * calls and clock and require the same state, errors, stats and state-change callbacks.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../circuit-alerting.js', () => ({ handleCircuitStateChange: vi.fn() }));
vi.mock('../cloud-metrics.js', () => ({ recordStateChange: vi.fn(), recordCircuitState: vi.fn() }));

import { CircuitBreaker, CircuitBreakerError, type CircuitState } from '../circuit-breaker.js';

type Change = [string, CircuitState, CircuitState];
const OPTIONS = {
  failureThreshold: 3,
  recoveryTimeout: 1000,
  successThreshold: 2,
  failureWindow: 5000,
};

function build(flag: 'on' | 'off'): { breaker: CircuitBreaker; changes: Change[] } {
  vi.stubEnv('CIRCUIT_ONE_CLASS', flag);
  const changes: Change[] = [];
  const breaker = new CircuitBreaker('one-class-check', {
    ...OPTIONS,
    onStateChange: (name, from, to) => changes.push([name, from, to]),
  });
  vi.unstubAllEnvs();
  return { breaker, changes };
}

async function call(breaker: CircuitBreaker, ok: boolean): Promise<string> {
  try {
    await breaker.execute(async () => {
      if (!ok) throw new Error('upstream down');
      return 'ok';
    });
    return 'ok';
  } catch (error) {
    return error instanceof CircuitBreakerError ? `open:${error.circuitName}` : 'failed';
  }
}

function view(breaker: CircuitBreaker): Record<string, unknown> {
  const { lastStateChange: _changedAt, successes, ...stats } = breaker.getStats();
  // Known difference: after a failed half-open try the old class kept its half-open success
  // count while open; the shared class shows 0. Compared in every other state.
  const shownSuccesses = stats.state === 'open' ? 'n/a' : successes;
  return {
    ...stats,
    successes: shownSuccesses,
    isOpen: breaker.isOpen,
    isClosed: breaker.isClosed,
  };
}

/** Small seeded generator so a failure replays the same script. */
function steps(seed: number, count: number): Array<'ok' | 'fail' | 'wait' | 'longwait' | 'reset'> {
  let x = seed;
  const out: Array<'ok' | 'fail' | 'wait' | 'longwait' | 'reset'> = [];
  for (let i = 0; i < count; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    const r = x % 100;
    out.push(r < 35 ? 'ok' : r < 75 ? 'fail' : r < 88 ? 'wait' : r < 97 ? 'longwait' : 'reset');
  }
  return out;
}

describe('self-healing breaker on the shared class (CIRCUIT_ONE_CLASS)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('matches the old breaker call for call over random scripts', async () => {
    vi.useFakeTimers();
    for (const seed of [1, 7, 42, 2026, 99991]) {
      const old = build('off');
      const shared = build('on');
      for (const [i, step] of steps(seed, 300).entries()) {
        if (step === 'wait') vi.advanceTimersByTime(400);
        else if (step === 'longwait') vi.advanceTimersByTime(6000);
        else if (step === 'reset') {
          old.breaker.reset();
          shared.breaker.reset();
        } else {
          const ok = step === 'ok';
          expect(await call(shared.breaker, ok), `seed ${seed} step ${i}`).toBe(
            await call(old.breaker, ok)
          );
        }
        expect(view(shared.breaker), `seed ${seed} step ${i} ${step}`).toEqual(view(old.breaker));
      }
      expect(shared.changes).toEqual(old.changes);
      expect(old.changes.length).toBeGreaterThan(5);
    }
  });

  it('flag off: no shared breaker, so trip() with no failure yet lets the next call straight through', async () => {
    vi.useFakeTimers();
    const { breaker } = build('off');
    breaker.trip();
    expect(await call(breaker, true)).toBe('ok');
  });

  it('flag on: trip() holds the circuit open for the recovery timeout', async () => {
    vi.useFakeTimers();
    const { breaker, changes } = build('on');
    breaker.trip();
    expect(changes).toEqual([['one-class-check', 'closed', 'open']]);
    expect(await call(breaker, true)).toBe('open:one-class-check');
    vi.advanceTimersByTime(1000);
    expect(await call(breaker, true)).toBe('ok');
    expect(breaker.state).toBe('half_open');
  });
});
