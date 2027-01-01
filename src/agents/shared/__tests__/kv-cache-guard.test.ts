import { describe, expect, it, vi } from 'vitest';
import {
  findVolatileTokens,
  splitVolatileContent,
} from '../../model-provider/prefix-volatile-rules.js';
import { withKvCacheGuard } from '../kv-cache-guard.js';
import type { TurnReceipt } from '../turn-receipt.js';

function makeReceipt(overrides: {
  sessionId?: string;
  turn?: number;
  personaId?: string | null;
  endedBy?: 'listening' | 'superseded' | 'session_end';
  prompt?: number;
  promptCached?: number;
  cancelled?: boolean;
  prefixHashPrefix?: string | null;
  outcome?: 'hit' | 'miss_creating' | 'bypass' | 'error';
}): TurnReceipt {
  const prompt = overrides.prompt ?? 4000;
  const promptCached = overrides.promptCached ?? 3600;
  const ratio = prompt > 0 ? Math.round((promptCached / prompt) * 10_000) / 10_000 : null;
  return {
    sessionId: overrides.sessionId ?? 'kv-sess',
    turn: overrides.turn ?? 2,
    personaId: overrides.personaId === undefined ? 'ferni' : overrides.personaId,
    endedBy: overrides.endedBy ?? 'listening',
    tokens: {
      prompt,
      promptCached,
      cacheHitRatio: ratio,
      completion: 80,
      model: 'gemini-2.5-flash',
      thought: null,
      cancelled: overrides.cancelled ?? false,
    },
    explicitCache:
      overrides.prefixHashPrefix !== undefined
        ? {
            outcome: overrides.outcome ?? 'hit',
            prefixHashPrefix: overrides.prefixHashPrefix,
            resourceAgeMs: 1200,
            cacheHitRatio: ratio,
          }
        : null,
  } as unknown as TurnReceipt;
}

describe('kv-cache-guard (KV_CACHE_PREFIX_GUARD)', () => {
  it('returns the original emitter unchanged when flag is off', () => {
    const base = vi.fn();
    expect(withKvCacheGuard(base, {})).toBe(base);
  });

  it('relocates frontier pacing, calibration, and audio-in cues out of static prefix', () => {
    const raw = [
      'You are Ferni, a warm friend.',
      '[Connection pacing: speak in crisp sentences]',
      '[Personal calibration: Autonomy guardrail active]',
      '[Native audio-in attached (prosody, 900ms): listen closely]',
    ].join('\n\n');
    const split = splitVolatileContent(raw);
    expect(split.staticPrefix).toBe('You are Ferni, a warm friend.');
    expect(findVolatileTokens(split.staticPrefix)).toHaveLength(0);
    expect(split.volatileSuffix).toContain('Connection pacing');
    expect(split.volatileSuffix).toContain('Personal calibration');
    expect(split.volatileSuffix).toContain('Native audio-in attached');
  });

  it('flags same-persona mid-call prefix breaks while allowing persona handoffs', () => {
    const base = vi.fn();
    const signals: Array<{ kind: string; prevHash?: string | null; nextHash?: string | null }> = [];
    const emit = withKvCacheGuard(base, { KV_CACHE_PREFIX_GUARD: 'on' }, (s) => signals.push(s));

    emit(
      makeReceipt({
        sessionId: 'kv-hash',
        turn: 1,
        personaId: 'ferni',
        prefixHashPrefix: 'aaaa1111bbbb',
      })
    );
    emit(
      makeReceipt({
        sessionId: 'kv-hash',
        turn: 2,
        personaId: 'ferni',
        prefixHashPrefix: 'aaaa1111bbbb',
      })
    );
    emit(
      makeReceipt({
        sessionId: 'kv-hash',
        turn: 3,
        personaId: 'ferni',
        prefixHashPrefix: 'cccc2222dddd',
      })
    );
    // Persona handoff changes prefix hash legitimately — must NOT trigger prefix_break
    emit(
      makeReceipt({
        sessionId: 'kv-hash',
        turn: 4,
        personaId: 'maya-santos',
        prefixHashPrefix: 'eeee3333ffff',
        endedBy: 'session_end',
      })
    );

    expect(base).toHaveBeenCalledTimes(4);
    expect(signals).toEqual([
      expect.objectContaining({
        kind: 'prefix_break',
        prevHash: 'aaaa1111bbbb',
        nextHash: 'cccc2222dddd',
      }),
    ]);
  });

  it('detects sustained <85% warmed hit ratio with cooldown and ignores cancelled turns', () => {
    const signals: Array<{ kind: string; turn: number; hitRatio: number | null }> = [];
    const emit = withKvCacheGuard(
      () => undefined,
      { KV_CACHE_PREFIX_GUARD: 'on' },
      (s) => signals.push({ kind: s.kind, turn: s.turn, hitRatio: s.hitRatio })
    );

    // Turn 1 cold start + cancelled barge-in turns must not trigger hit_rate_low
    emit(makeReceipt({ sessionId: 'kv-low', turn: 1, prompt: 4000, promptCached: 0 }));
    emit(
      makeReceipt({ sessionId: 'kv-low', turn: 2, prompt: 4000, promptCached: 0, cancelled: true })
    );
    emit(makeReceipt({ sessionId: 'kv-low', turn: 2, prompt: 4000, promptCached: 2000 }));
    expect(signals).toHaveLength(0);

    // Second warmed turn < 0.85 triggers alert; turn 4 suppressed by cooldown; turn 6 re-alerts
    emit(makeReceipt({ sessionId: 'kv-low', turn: 3, prompt: 4000, promptCached: 2000 }));
    emit(makeReceipt({ sessionId: 'kv-low', turn: 4, prompt: 4000, promptCached: 2000 }));
    emit(
      makeReceipt({
        sessionId: 'kv-low',
        turn: 6,
        prompt: 4000,
        promptCached: 2000,
        endedBy: 'session_end',
      })
    );

    expect(signals).toEqual([
      { kind: 'hit_rate_low', turn: 3, hitRatio: 0.5 },
      { kind: 'hit_rate_low', turn: 6, hitRatio: 0.5 },
    ]);
  });
});
