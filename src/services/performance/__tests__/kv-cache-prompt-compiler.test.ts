import { beforeEach, describe, expect, it } from 'vitest';
import {
  compilePrefixStablePrompt,
  getKvCacheStabilityTracker,
} from '../kv-cache-prompt-compiler.js';

describe('kv-cache-prompt-compiler', () => {
  beforeEach(() => {
    getKvCacheStabilityTracker().reset();
  });

  it('produces identical cacheablePrefixHash across reordered profile keys and tool signatures', () => {
    const a = compilePrefixStablePrompt({
      sessionId: 'sess-1',
      personaVersion: 'ferni-v4',
      staticPersonaPrompt: 'You are Ferni, a warm and candid voice companion.',
      toolSchemaSignatures: ['calendar.list:v1', 'memory.recall:v2'],
      sessionProfileFacts: { city: 'Austin', name: 'Alex' },
      turnDelta: 'User: How is my morning looking?',
    });
    const b = compilePrefixStablePrompt({
      sessionId: 'sess-1',
      personaVersion: 'ferni-v4',
      staticPersonaPrompt: 'You are Ferni, a warm and candid voice companion.',
      toolSchemaSignatures: ['memory.recall:v2', 'calendar.list:v1'],
      sessionProfileFacts: { name: 'Alex', city: 'Austin' },
      turnDelta: 'User: Actually move lunch to 1pm.',
    });

    expect(a.staticPrefixHash).toBe(b.staticPrefixHash);
    expect(a.cacheablePrefixHash).toBe(b.cacheablePrefixHash);
    expect(a.cacheBreakpointOffset).toBe(b.cacheBreakpointOffset);
    expect(a.compiledPrompt).not.toBe(b.compiledPrompt);
  });

  it('tracks warm hit-rate and diagnoses profile_mutated vs static_prefix_changed cache busts', () => {
    const tracker = getKvCacheStabilityTracker();
    const base = {
      sessionId: 'sess-2',
      personaVersion: 'ferni-v4',
      staticPersonaPrompt: 'System instructions '.repeat(40),
      sessionProfileFacts: { role: 'founder', city: 'Austin' },
      turnDelta: 'Turn 1',
    };

    const s1 = tracker.record('sess-2', compilePrefixStablePrompt(base));
    expect(s1.lastBustReason).toBe('cold_start');

    const s2 = tracker.record(
      'sess-2',
      compilePrefixStablePrompt({ ...base, turnDelta: 'Turn 2' })
    );
    expect(s2.hitRate).toBe(1);
    expect(s2.lastBustReason).toBe('none');
    expect(s2.avgCachedTokenRatio).toBeGreaterThan(0.85);

    const s3 = tracker.record(
      'sess-2',
      compilePrefixStablePrompt({
        ...base,
        sessionProfileFacts: { role: 'founder', city: 'Seattle' },
        turnDelta: 'Turn 3',
      })
    );
    expect(s3.lastBustReason).toBe('profile_mutated');
    expect(s3.hitRate).toBe(0.5);
  });
});
