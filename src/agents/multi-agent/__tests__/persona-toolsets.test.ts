/**
 * PERSONA_TOOLSETS invariants: every persona's set, as offered, holds 40 tools
 * or fewer, the full safety set, and the same safety tools in the same places
 * as every other persona. The pick lists name registered tools; mid-call offers
 * add nothing while the flag is on.
 */
import { llm, voice } from '@livekit/agents';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { STATIC_CORE_TOOLS, getEssentialTools } from '../../../config/tool-config.js';
import { LEAN_ALWAYS_ON_TOOLS } from '../../../config/same-turn-tools-config.js';
import { personaToolsetsEnabled } from '../../../config/persona-toolsets-flag.js';
import { toolRegistry } from '../../../tools/registry/index.js';
import { autoRegisterAllDomains, loadToolDomainsLazy } from '../../../tools/registry/loader.js';
import { getAgentToolNames, updateAgentTools } from '../../shared/tool-updater.js';
import { FERNI_ASSISTANT_CORE_TOOLS, PERSONA_TOOL_PICKS } from '../persona-toolset-picks.js';
import {
  PERSONA_CORE_TOOLS,
  PERSONA_TOOLSET_MAX,
  SAFETY_TOOLS,
  personaToolset,
  toolDomains,
  toolPicksFor,
} from '../persona-toolsets.js';
import { SPECIALIST_CORE_TOOLS, SPECIALIST_TOOL_SETS } from '../specialist-tool-sets.js';
import { pickSpecialistSet } from '../specialist-tools.js';

/** The safety set as of 2026-10-29. A change here is a crisis-lane change that Seth signs. */
const EXPECTED_SAFETY = [
  'provideCrisisResources',
  'quickCrisisResources',
  'createSafetyPlan',
  'deEscalateAnxiety',
  'evaluateHumanTransfer',
  'connectToHumanExpert',
  'groundingExercise',
  'breatheWithMe',
  'groundingForTrauma',
];
/** Registry domains whose every tool counts as a safety tool. */
const SAFETY_ONLY_DOMAINS = ['crisis', 'human-transfer', 'trauma-support'];
const PERSONAS = [...Object.keys(PERSONA_TOOL_PICKS), 'custom-agent-x'];
/** The most teammate tools a session builds: five handoffs plus the three team tools. */
const MAX_TEAM = [
  'handoffToMaya',
  'handoffToPeter',
  'handoffToAlex',
  'handoffToJordan',
  'handoffToNayan',
  'askForTeammate',
  'introduceMember',
  'meetTheTeam',
];
/** Appended past the cap by agent-setup.ts: live retrieval and on-behalf calls. */
const ADDED_AFTER = ['findTools', 'endCall'];

/** A call's tools before the persona set: everything it could hold, plus 120 others. */
function maximalInput(persona: string): Record<string, string> {
  const { beat, head } = toolPicksFor(persona);
  const others = Array.from({ length: 120 }, (_, i) => `topicTool${i}`);
  const names = [
    ...others.slice(0, 60),
    ...head,
    ...MAX_TEAM,
    ...PERSONA_CORE_TOOLS,
    ...others.slice(60),
    ...beat,
    'endCall',
    'journal',
    'addGratitude',
  ];
  return Object.fromEntries(names.map((name) => [name, name]));
}

/** What the agent is offered: the set, then what agent-setup.ts appends past it. */
function offered(persona: string): string[] {
  const set = Object.keys(personaToolset(maximalInput(persona), persona));
  return [...set, ...ADDED_AFTER.filter((name) => !set.includes(name))];
}

const registryDomain = (name: string): string | undefined => toolRegistry.get(name)?.domain;

beforeAll(async () => {
  await autoRegisterAllDomains();
  await loadToolDomainsLazy([...SAFETY_ONLY_DOMAINS, 'presence'] as never);
}, 60_000);
afterEach(() => vi.unstubAllEnvs());

describe('the safety set', () => {
  it('is the nine tools every essential list keeps', () => {
    expect(SAFETY_TOOLS).toEqual(EXPECTED_SAFETY);
    // Each list holds all nine (their order differs; the persona sets use this one).
    const safe = (names: readonly string[]) =>
      names.filter((n) => EXPECTED_SAFETY.includes(n)).sort();
    const nine = [...EXPECTED_SAFETY].sort();
    expect(safe(STATIC_CORE_TOOLS)).toEqual(nine);
    expect(safe(getEssentialTools())).toEqual(nine);
    expect(safe(Object.keys(SPECIALIST_CORE_TOOLS))).toEqual(nine);
    expect(safe(Object.keys(LEAN_ALWAYS_ON_TOOLS))).toEqual(nine);
  });

  it('leads the shared core', () => {
    expect(PERSONA_CORE_TOOLS.slice(0, SAFETY_TOOLS.length)).toEqual(SAFETY_TOOLS);
  });
});

describe('every persona set, as offered', () => {
  it.each(PERSONAS)('%s: 40 tools or fewer', (persona) => {
    expect(offered(persona).length).toBeLessThanOrEqual(PERSONA_TOOLSET_MAX);
  });

  // "Did you call my dad?" has one answer path; a fixed set without it zeroed the
  // recall-ledger nightly from 2026-12-15 (recalled=0, both sets, dev and prod).
  it.each(PERSONAS)('%s: callStatus, so Ferni can say what he did', (persona) => {
    expect(offered(persona)).toContain('callStatus');
  });

  it('the static core holds callStatus too', () => {
    expect(STATIC_CORE_TOOLS).toContain('callStatus');
  });

  it.each(PERSONAS)('%s: the full safety set, first, in order', (persona) => {
    const set = offered(persona);
    expect(set.slice(0, EXPECTED_SAFETY.length)).toEqual(EXPECTED_SAFETY);
  });

  it('the safety subset is identical on every persona, with no other crisis-domain tool', () => {
    const subsetOf = (persona: string) =>
      offered(persona).filter(
        (n) => EXPECTED_SAFETY.includes(n) || SAFETY_ONLY_DOMAINS.includes(registryDomain(n) ?? '')
      );
    const subsets = Object.fromEntries(PERSONAS.map((p) => [p, subsetOf(p)]));
    for (const persona of PERSONAS) expect(subsets[persona], persona).toEqual(EXPECTED_SAFETY);
  });

  // Dev 2026-12-15, the night PERSONA_TOOLSETS went on there: the set held callOnBehalf but not
  // its read-only twin, so "did you get hold of my brother?" had no records to read and Ferni
  // denied calls, emails and reminders the records held (nightly recall 0.68 -> 0.15).
  it.each(PERSONAS)('%s: callStatus rides with callOnBehalf, never trimmed', (persona) => {
    const set = offered(persona);
    expect(set).toEqual(expect.arrayContaining(['callOnBehalf', 'callStatus']));
  });

  it.each(PERSONAS)('%s: core and team tools are never trimmed; head goes first', (persona) => {
    const set = offered(persona);
    expect(set).toEqual(expect.arrayContaining([...PERSONA_CORE_TOOLS, ...MAX_TEAM]));
    expect(set.filter((n) => n.startsWith('topicTool'))).toEqual([]);
    const { beat } = toolPicksFor(persona);
    expect(set).toEqual(expect.arrayContaining([...beat])); // the whole beat fits a full team
  });
});

describe('OURA_SLEEP_TOOL on, with the cap reached (#3242)', () => {
  const SLEEP = 'getSleepSummary';
  const without = (input: Record<string, string>) =>
    Object.fromEntries(Object.entries(input).filter(([name]) => name !== SLEEP));
  const PICKERS = Object.keys(PERSONA_TOOL_PICKS).filter((p) =>
    toolPicksFor(p).head.includes(SLEEP)
  );

  /** maximalInput with only the first `handoffs` of the five handoff tools: smaller teams. */
  const withTeam = (persona: string, handoffs: number) => {
    const dropped = MAX_TEAM.slice(handoffs, 5);
    return Object.fromEntries(
      Object.entries(maximalInput(persona)).filter(([name]) => !dropped.includes(name))
    );
  };
  const CAP = PERSONA_TOOLSET_MAX - ADDED_AFTER.length;

  it.each(PICKERS)(
    '%s: at every team size, every tool held with the flag off is still held',
    (persona) => {
      let capped = 0;
      for (let handoffs = 0; handoffs <= 5; handoffs++) {
        // With the flag off the registry never builds the tool, so the input lacks it.
        const input = withTeam(persona, handoffs);
        const before = Object.keys(personaToolset(without(input), persona));
        const after = Object.keys(personaToolset(input, persona));
        expect(
          after.filter((n) => n !== SLEEP),
          `${handoffs} handoffs`
        ).toEqual(before);
        if (before.length === CAP) {
          capped += 1;
          expect(after, `${handoffs} handoffs`).not.toContain(SLEEP); // the one left out
        }
      }
      expect(capped).toBeGreaterThan(0); // the cap is really reached
    }
  );

  it('Maya under SPECIALIST_TOOLS: the sleep tool is the one left out at the cap', () => {
    const list = Object.keys(SPECIALIST_TOOL_SETS['maya-santos']);
    const input = Object.fromEntries(
      [...Object.keys(SPECIALIST_CORE_TOOLS), ...list].map((n) => [n, n])
    );
    const limit = Object.keys(without(input)).length;
    const before = Object.keys(pickSpecialistSet(without(input), list, limit));
    const after = Object.keys(pickSpecialistSet(input, list, limit));
    expect(after).toEqual(before);
    expect(after).not.toContain(SLEEP);
  });
});

describe('the pick lists', () => {
  it.each(Object.keys(PERSONA_TOOL_PICKS))(
    '%s: every tool is registered, in the domain the lists give',
    async (persona) => {
      // getSleepSummary is picked by Ferni and Maya but registered only with its flag and the Oura app credentials
      vi.stubEnv('OURA_SLEEP_TOOL', 'on');
      vi.stubEnv('OURA_CLIENT_ID', 'test-oura-id');
      vi.stubEnv('OURA_CLIENT_SECRET', 'test-oura-secret');
      const { beat, head } = toolPicksFor(persona);
      const names = [...PERSONA_CORE_TOOLS, ...beat, ...head];
      const domains = toolDomains(names, persona);
      expect(names.filter((n) => !(n in domains))).toEqual([]);
      await loadToolDomainsLazy([...new Set(Object.values(domains))]);
      const wrong = names.filter((n) => registryDomain(n) !== domains[n]);
      expect(wrong).toEqual([]);
    },
    60_000
  );

  it.each(Object.keys(SPECIALIST_TOOL_SETS))(
    "%s: beat and head come from the persona's specialist list",
    (persona) => {
      const { beat, head } = toolPicksFor(persona);
      const list = Object.keys(SPECIALIST_TOOL_SETS[persona]);
      expect([...beat, ...head].filter((n) => !list.includes(n))).toEqual([]);
    }
  );

  it('a persona without picks gets Ferni’s', () => {
    expect(toolPicksFor('custom-agent-x')).toBe(PERSONA_TOOL_PICKS.ferni);
    expect(toolPicksFor('maya')).toBe(PERSONA_TOOL_PICKS['maya-santos']);
  });
});

describe('FERNI_ASSISTANT_CORE on (#3958)', () => {
  const CORE = Object.keys(FERNI_ASSISTANT_CORE_TOOLS);
  const CAP = PERSONA_TOOLSET_MAX - ADDED_AFTER.length;
  /** maximalInput with only the first `handoffs` of the five handoff tools: smaller teams. */
  const withTeam = (persona: string, handoffs: number) => {
    const dropped = MAX_TEAM.slice(handoffs, 5);
    return Object.fromEntries(
      Object.entries(maximalInput(persona)).filter(([name]) => !dropped.includes(name))
    );
  };

  it('off: Ferni holds none of the to-do, commitment or goal tools', () => {
    expect(toolPicksFor('ferni')).toBe(PERSONA_TOOL_PICKS.ferni);
    expect(offered('ferni').filter((n) => CORE.includes(n))).toEqual([]);
  });

  it('on: with the smallest team Ferni holds all six, inside the cap, safety set first', () => {
    vi.stubEnv('FERNI_ASSISTANT_CORE', 'on');
    const set = Object.keys(personaToolset(withTeam('ferni', 0), 'ferni'));
    expect(set).toEqual(expect.arrayContaining(CORE));
    expect(set.length).toBeLessThanOrEqual(CAP);
    expect(set.slice(0, EXPECTED_SAFETY.length)).toEqual(EXPECTED_SAFETY);
  });

  it('on: at every team size the cap trims the rest of Ferni’s head before these', () => {
    vi.stubEnv('FERNI_ASSISTANT_CORE', 'on');
    const rest = PERSONA_TOOL_PICKS.ferni.head;
    let capped = 0;
    for (let handoffs = 0; handoffs <= 5; handoffs++) {
      const set = Object.keys(personaToolset(withTeam('ferni', handoffs), 'ferni'));
      expect(set.length, `${handoffs} handoffs`).toBeLessThanOrEqual(CAP);
      if (set.length === CAP) capped += 1;
      const held = CORE.filter((n) => set.includes(n));
      // The core is held in its own priority order: only its tail is ever trimmed.
      expect(held, `${handoffs} handoffs`).toEqual(CORE.slice(0, held.length));
      if (rest.some((n) => set.includes(n))) {
        expect(held, `${handoffs} handoffs`).toEqual(CORE);
      }
    }
    expect(capped).toBeGreaterThan(0); // the cap is really reached
    // A full team still keeps the first four: tasks and commitments.
    const full = Object.keys(personaToolset(withTeam('ferni', 5), 'ferni'));
    expect(full).toEqual(expect.arrayContaining(CORE.slice(0, 4)));
  });

  it('on: other personas keep their own picks', () => {
    vi.stubEnv('FERNI_ASSISTANT_CORE', 'on');
    for (const persona of Object.keys(PERSONA_TOOL_PICKS).filter((p) => p !== 'ferni')) {
      expect(toolPicksFor(persona), persona).toBe(PERSONA_TOOL_PICKS[persona]);
    }
  });

  it('on: every added tool is registered, in the domain the list gives', async () => {
    vi.stubEnv('FERNI_ASSISTANT_CORE', 'on');
    const domains = toolDomains(CORE, 'ferni');
    expect(domains).toEqual(FERNI_ASSISTANT_CORE_TOOLS);
    await loadToolDomainsLazy([...new Set(Object.values(domains))]);
    // updateTask is registered only when TASK_EDITS is on as the domain loads (productivity/index.ts).
    const built = CORE.filter((n) => n !== 'updateTask');
    expect(built.filter((n) => registryDomain(n) !== domains[n])).toEqual([]);
  }, 60_000);
});

describe('mid-call offers', () => {
  const tool = (name: string) =>
    llm.tool({ description: name, parameters: z.object({}), execute: async () => 'ok' });
  const tools = (names: string[]) => Object.fromEntries(names.map((n) => [n, tool(n)]));
  type Agent = Parameters<typeof updateAgentTools>[0];
  const agentWith = (names: string[]) =>
    new voice.Agent({ instructions: 'x', tools: tools(names) }) as unknown as Agent;

  it('add nothing with the flag on', async () => {
    vi.stubEnv('PERSONA_TOOLSETS', 'on');
    expect(personaToolsetsEnabled()).toBe(true);
    const agent = agentWith(['playMusic', 'getWeather']);
    expect(await updateAgentTools(agent, tools(['getNews', 'searchYouTube']))).toBe(true);
    expect(getAgentToolNames(agent)).toEqual(['playMusic', 'getWeather']);
  });

  it('still add the topic tools with the flag off', async () => {
    expect(personaToolsetsEnabled()).toBe(false);
    const agent = agentWith(['playMusic', 'getWeather']);
    await updateAgentTools(agent, tools(['getNews', 'searchYouTube']));
    expect(getAgentToolNames(agent)).toEqual(
      expect.arrayContaining(['playMusic', 'getWeather', 'getNews', 'searchYouTube'])
    );
  });
});
