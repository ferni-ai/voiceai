import { afterEach, describe, expect, it, vi } from 'vitest';

const { infoSpy } = vi.hoisted(() => ({ infoSpy: vi.fn() }));

vi.mock('../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/safe-logger.js')>();
  const fakeLogger = {
    info: infoSpy,
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: () => fakeLogger,
  };
  return { ...actual, getLogger: () => fakeLogger };
});

import {
  clearEntranceConfigCache,
  detectUserMoodFromContext,
  generateAliveEntrance,
  getAliveEntrance,
  getAliveEntranceForHandoff,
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

  it('preserves explicit meetingCount: 0 instead of coercing to 1 (?? 1 vs || 1)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    infoSpy.mockClear();
    await generateAliveEntrance(null, 'alex-chen', { userMood: 'neutral', meetingCount: 0 });
    expect(infoSpy).toHaveBeenCalledWith(
      expect.objectContaining({ personaId: 'alex-chen', meetingCount: 0 }),
      expect.stringContaining('Generated alive entrance')
    );

    infoSpy.mockClear();
    await getAliveEntranceForHandoff('alex-chen', { userMood: 'neutral', meetingCount: 0 });
    expect(infoSpy).toHaveBeenCalledWith(
      expect.objectContaining({ personaId: 'alex-chen', meetingCount: 0 }),
      expect.stringContaining('Generated alive entrance')
    );
  });
});
