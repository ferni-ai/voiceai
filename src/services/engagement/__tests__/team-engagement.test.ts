import { describe, expect, it } from 'vitest';
import type { UserProfile } from '../../../types/user-profile.js';
import { TeamEngagementService } from '../team-engagement.js';
import { resolveActiveSeasonalEvent } from '../team-engagement/seasonal-matcher.js';

function buildTestProfile(partial: Partial<UserProfile>): UserProfile {
  return partial as UserProfile;
}

describe('team-engagement service decomposition', () => {
  it('generates a multi-persona huddle including Ferni and 2-3 teammates', async () => {
    const svc = new TeamEngagementService();
    const huddle = await svc.generateTeamHuddle('user-1', null, 'weekly');

    expect(huddle.intro.length).toBeGreaterThan(0);
    expect(huddle.outro.length).toBeGreaterThan(0);
    expect(huddle.comments[0]?.personaId).toBe('ferni');
    expect(huddle.comments.length).toBeGreaterThanOrEqual(3);
  });

  it('filters unlocked persona evolutions by relationship stage and shared state', async () => {
    const svc = new TeamEngagementService();
    const profile = buildTestProfile({
      relationshipStage: 'trusted_advisor',
      totalConversations: 25,
      preferredTopics: ['investing', 'health'],
    });

    const unlocked = await svc.getUnlockedEvolutions('user-2', profile, 'ferni');
    expect(unlocked.length).toBeGreaterThan(0);

    const firstId = unlocked[0]?.id ?? '';
    svc.markEvolutionShared('user-2', firstId);
    const afterMark = await svc.getUnlockedEvolutions('user-2', profile, 'ferni');
    expect(afterMark.some((e) => e.id === firstId)).toBe(false);
  });

  it('resolves seasonal events on exact calendar dates and returns null on ordinary days', () => {
    const newYear = resolveActiveSeasonalEvent(new Date(2026, 0, 1));
    expect(newYear?.id).toBe('new_year');

    const mentalHealth = resolveActiveSeasonalEvent(new Date(2026, 9, 10));
    expect(mentalHealth?.id).toBe('mental_health_day');

    const ordinary = resolveActiveSeasonalEvent(new Date(2026, 3, 15));
    expect(ordinary).toBeNull();
  });

  it('returns cross-persona references for known personas and null for unknown ones', () => {
    const svc = new TeamEngagementService();
    expect(svc.getCrossPersonaReference('ferni')).toBeTruthy();
    expect(svc.getCrossPersonaReference('unknown-persona')).toBeNull();
  });
});
