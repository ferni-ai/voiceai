import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FERNI_ASSISTANT_CORE_TOOLS,
  FERNI_ERRAND_TOOLS,
  PERSONA_TOOL_PICKS,
} from '../persona-toolset-picks.js';
import { toolDomains, toolPicksFor } from '../persona-toolsets.js';

const ERRAND = Object.keys(FERNI_ERRAND_TOOLS);
const CORE = Object.keys(FERNI_ASSISTANT_CORE_TOOLS);

describe('ERRANDS in Ferni’s set', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('off: Ferni’s picks are as they were', () => {
    expect(toolPicksFor('ferni')).toBe(PERSONA_TOOL_PICKS.ferni);
  });

  it('on: the errand tools lead Ferni’s head, then the rest of it', () => {
    vi.stubEnv('ERRANDS', 'on');
    const { head } = toolPicksFor('ferni');
    expect(head.slice(0, ERRAND.length)).toEqual(ERRAND);
    expect(head.slice(ERRAND.length)).toEqual(PERSONA_TOOL_PICKS.ferni.head);
  });

  it('on with the assistant core: the core first, then the errand tools', () => {
    vi.stubEnv('ERRANDS', 'on');
    vi.stubEnv('FERNI_ASSISTANT_CORE', 'on');
    const { head } = toolPicksFor('ferni');
    expect(head.slice(0, CORE.length + ERRAND.length)).toEqual([...CORE, ...ERRAND]);
  });

  it('only Ferni gets them', () => {
    vi.stubEnv('ERRANDS', 'on');
    expect(toolPicksFor('maya-santos')).toBe(PERSONA_TOOL_PICKS['maya-santos']);
  });

  it('builds each from the concierge domain', () => {
    expect(toolDomains(ERRAND, 'ferni')).toEqual(
      Object.fromEntries(ERRAND.map((name) => [name, 'concierge']))
    );
  });
});
