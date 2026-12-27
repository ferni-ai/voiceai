import { describe, expect, it } from 'vitest';
import {
  personaDelivery,
  resetPersonaDeliveryCache,
} from '../../tts-gateway/director/persona-delivery.js';
import { getPersonaPlexProfile, listPersonaPlexProfiles } from '../persona-plex-profiles.js';

describe('PersonaPlex Voice & Prosodic Conditioning Profiles', () => {
  it('defines distinct typed profiles for all six core personas', () => {
    const profiles = listPersonaPlexProfiles();
    expect(profiles).toHaveLength(6);
    expect(profiles.map((p) => p.displayName)).toEqual([
      'Ferni',
      'Maya',
      'Peter',
      'Alex',
      'Jordan',
      'Nayan',
    ]);

    const roleTags = new Set(profiles.map((p) => p.roleConditioningTag));
    const pauseStyles = new Set(profiles.map((p) => p.pauseStyle));
    const voiceKeys = new Set(profiles.map((p) => p.voicePromptKey));
    expect(roleTags.size).toBe(6);
    expect(pauseStyles.size).toBe(6);
    expect(voiceKeys.size).toBe(6);

    for (const p of profiles) {
      expect(p.restingSpeed).toBeGreaterThanOrEqual(p.speedBand[0]);
      expect(p.restingSpeed).toBeLessThanOrEqual(p.speedBand[1]);
      expect(p.restingVolume).toBeGreaterThan(0.5);
      expect(p.restingVolume).toBeLessThanOrEqual(1.5);
      expect(p.allowedEmotions).toContain(p.defaultEmotion);
      expect(p.turnLatencyTargetMs).toBeGreaterThanOrEqual(60);
      expect(p.turnLatencyTargetMs).toBeLessThanOrEqual(200);
      expect(p.backchannelWarmth).toBeGreaterThan(0);
      expect(p.backchannelWarmth).toBeLessThanOrEqual(1);
    }
  });

  it('resolves canonical ids and short aliases consistently', () => {
    expect(getPersonaPlexProfile('ferni')?.displayName).toBe('Ferni');
    expect(getPersonaPlexProfile('maya')?.personaId).toBe('maya-santos');
    expect(getPersonaPlexProfile('maya-santos')?.displayName).toBe('Maya');
    expect(getPersonaPlexProfile('peter')?.personaId).toBe('peter-john');
    expect(getPersonaPlexProfile('alex')?.personaId).toBe('alex-chen');
    expect(getPersonaPlexProfile('jordan')?.personaId).toBe('jordan-taylor');
    expect(getPersonaPlexProfile('nayan')?.personaId).toBe('nayan-patel');
    expect(getPersonaPlexProfile('nayan-patel')?.restingSpeed).toBe(0.85);
    expect(getPersonaPlexProfile('')).toBeUndefined();
    expect(getPersonaPlexProfile('unknown-persona')).toBeUndefined();
    expect(getPersonaPlexProfile(undefined)).toBeUndefined();
  });

  it('integrates with personaDelivery while keeping Ferni reference delivery unchanged', () => {
    resetPersonaDeliveryCache();
    expect(personaDelivery('ferni')).toBeUndefined();
    for (const id of ['maya-santos', 'peter-john', 'alex-chen', 'jordan-taylor', 'nayan-patel']) {
      const delivery = personaDelivery(id);
      expect(delivery).toBeDefined();
      expect(delivery!.personaId).toBe(id);
      expect(delivery!.base).toBeGreaterThanOrEqual(delivery!.band[0]);
      expect(delivery!.base).toBeLessThanOrEqual(delivery!.band[1]);
    }
  });
});
