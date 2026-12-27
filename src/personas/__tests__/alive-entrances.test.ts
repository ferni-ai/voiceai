import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearEntranceConfigCache,
  detectUserMoodFromContext,
  generateAliveEntrance,
  getAliveEntrance,
  HARDCODED_ENTRANCE_CONFIGS,
} from '../alive-entrances.js';

describe('alive-entrances', () => {
  afterEach(() => {
    clearEntranceConfigCache();
    vi.restoreAllMocks();
  });

  it('detects mood from emotion analysis and message keywords', () => {
    expect(
      detectUserMoodFromContext(undefined, { primary: 'fear', intensity: 0.5, distressLevel: 0.8 })
    ).toBe('stressed');
    expect(detectUserMoodFromContext(undefined, { primary: 'joy', intensity: 0.7 })).toBe(
      'excited'
    );
    expect(detectUserMoodFromContext('I feel really overwhelmed right now')).toBe('stressed');
    expect(detectUserMoodFromContext('Nothing special today')).toBe('neutral');
  });

  it('always selects calm_support entrance when user is stressed', async () => {
    const result = await generateAliveEntrance(null, 'alex-chen', { userMood: 'stressed' });
    expect(result).not.toBeNull();
    expect(result?.style).toBe('calm_support');
    expect(result?.components?.moodAdaptation).toBe('user_stressed');
  });

  it('matches excitement when user is excited and random threshold triggers', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const result = await generateAliveEntrance(null, 'jordan-taylor', { userMood: 'excited' });
    expect(result).not.toBeNull();
    expect(result?.style).toBe('matched_energy');
    expect(result?.entrance.length).toBeGreaterThan(0);
  });

  it('falls back cleanly for unknown persona IDs and preserves hardcoded configs', async () => {
    expect(Object.keys(HARDCODED_ENTRANCE_CONFIGS)).toContain('ferni');
    const fallback = await getAliveEntrance('nonexistent-persona-xyz', null, 'neutral');
    expect(fallback).toBe("Hello, I'm nonexistent-persona-xyz. What's going on?");
  });
});
