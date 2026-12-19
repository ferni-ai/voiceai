import { describe, expect, it } from 'vitest';
import { CORE_COACHING_SKILL_PACKS } from '../core-coaching-packs.js';
import { SkillPackRegistry } from '../skill-pack-registry.js';
import { renderSkillPackDelta, selectCoachingSkillPacks, skillPackRegistry } from '../index.js';

describe('SkillPackRegistry', () => {
  it('pre-seeds all 6 core pure-coaching domains as non-callable skill packs', () => {
    const stats = skillPackRegistry.getStats();
    expect(stats.totalPacks).toBe(6);
    expect(stats.domains).toEqual([
      'life-transitions',
      'midlife',
      'perfectionism',
      'quiet-growth',
      'second-chances',
      'timeless-perspective',
    ]);
    expect(skillPackRegistry.getByDomain('perfectionism')).toHaveLength(1);
    expect(skillPackRegistry.get('skill.midlife')?.voicePacingHint).toBe('warm-unhurried');
  });

  it('deterministically ranks matching packs across keywords, emotions, and ontology domains', () => {
    const matches = selectCoachingSkillPacks({
      text: 'I keep procrastinating because of perfectionism and overthinking every mistake',
      activeDomains: ['work'],
      detectedEmotions: ['anxious'],
      limit: 2,
    });

    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches[0].pack.id).toBe('skill.perfectionism');
    expect(matches[0].score).toBeGreaterThan(5);
    expect(matches[0].matchedSignals).toContain('kw:perfectionism');
    expect(matches[0].matchedSignals).toContain('emo:anxious');
    expect(matches[0].matchedSignals).toContain('domain:work');
  });

  it('renders a compact KV-cache-friendly delta block and enforces maxChars budget', () => {
    const matches = selectCoachingSkillPacks({
      text: 'This big change and moving feels like a life transition into a next chapter',
      activeDomains: ['dates', 'work'],
      limit: 2,
    });

    const fullDelta = renderSkillPackDelta(matches);
    expect(fullDelta).toContain('<skill_packs>');
    expect(fullDelta).toContain('</skill_packs>');
    expect(fullDelta).toContain('skill.life-transitions');

    const tightDelta = renderSkillPackDelta(matches, 120);
    expect(tightDelta.length).toBeLessThanOrEqual(150);
    expect(tightDelta).toContain('...');
    expect(renderSkillPackDelta([])).toBe('');
  });

  it('validates pack invariants and preserves deterministic ordering', () => {
    const registry = new SkillPackRegistry();
    expect(() =>
      registry.register({
        ...CORE_COACHING_SKILL_PACKS[0],
        id: '   ',
      })
    ).toThrow(/non-empty id/);

    expect(() =>
      registry.register({
        ...CORE_COACHING_SKILL_PACKS[0],
        ontologyDomains: [],
      })
    ).toThrow(/ontology domain/);

    registry.registerMany(CORE_COACHING_SKILL_PACKS);
    expect(registry.list().map((p) => p.id)).toEqual([
      'skill.life-transitions',
      'skill.midlife',
      'skill.perfectionism',
      'skill.quiet-growth',
      'skill.second-chances',
      'skill.timeless-perspective',
    ]);
    expect(registry.select({ text: 'hello world', limit: 0 })).toEqual([]);
  });
});
