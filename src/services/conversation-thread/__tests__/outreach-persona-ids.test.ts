/**
 * Group outreach names its team by id (GROUP_TOPICS, OUTREACH_RULES). Every id there must be one
 * the persona table knows, or the roundtable treats that member as unknown: no keywords, and
 * the caller can't address them by name.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../group-outreach.js', () => ({}));

const { GROUP_TOPICS } = await import('../group-outreach-triggers.js');
const { OUTREACH_RULES } = await import('../outreach-rules.js');
const { isKnownId, toCanonical } = await import('../../../personas/persona-ids.js');

/** Every string in a `personas` list, at any depth. */
function personaIds(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) personaIds(item, out);
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'personas' && Array.isArray(child)) {
        for (const id of child) if (typeof id === 'string') out.add(id);
      } else personaIds(child, out);
    }
  }
  return out;
}

describe('group outreach persona ids', () => {
  const ids = [...personaIds([GROUP_TOPICS, OUTREACH_RULES])].sort();

  it('reads the ids the tables name (not a vacuous pass)', () => {
    expect(ids).toEqual(expect.arrayContaining(['ferni', 'alex-comms', 'nayan-wisdom']));
  });

  it('names only persona ids the persona table knows', () => {
    expect(ids.filter((id) => !isKnownId(id))).toEqual([]);
  });

  it('resolves the outreach ids to the team members they mean', () => {
    expect(toCanonical('alex-comms', true)).toBe('alex-chen');
    expect(toCanonical('jordan-milestones', true)).toBe('jordan-taylor');
    expect(toCanonical('nayan-wisdom', true)).toBe('nayan-patel');
  });
});
