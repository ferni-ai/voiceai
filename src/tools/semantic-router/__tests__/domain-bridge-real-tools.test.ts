/**
 * The semantic router hands a matched intent to a domain tool through the
 * domain bridge. On 2026-09-27, 132 of 321 intents had no mapping (crisis
 * support, safety planning and human transfer among them) and 185 mappings
 * named tools that do not exist (createReminder, getCalendarEvents, makeCall),
 * so those routes failed. Safety intents must map to real tools; the rest may
 * only get better.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { autoRegisterAllDomains, loadToolDomainsLazy } from '../../registry/loader.js';
import { toolRegistry } from '../../registry/index.js';
import { OUTBOUND_TOOLS } from '../../registry/outbound-gate.js';
import { ALL_TOOL_DOMAINS } from '../../registry/types.js';
import { getAllMappings } from '../domain-bridge/index.js';
import { allToolDefinitions } from '../tool-definitions/index.js';

const SAFETY_INTENTS = [
  'crisis_support',
  'safety_planning',
  'quick_crisis_resources',
  'evaluate_human_transfer',
  'connect_to_human_expert',
  'grounding_exercise',
];

// Ratchet: lower these when more mappings are fixed, never raise them.
const MAX_MAPPINGS_TO_MISSING_TOOLS = 174;
const MAX_INTENTS_WITHOUT_MAPPING = 119;

/** The ids of every tool the registry can load, switchable ones included. */
async function realToolIds(): Promise<Set<string>> {
  // Load switchable tools too (LinkedIn and the developer tools are off by
  // default): a mapping to a switched-off tool is not a mapping to a missing one.
  vi.stubEnv('FERNI_DEVELOPER_TOOLS', 'on');
  vi.stubEnv('GMAIL_READ_TOOLS', 'on');
  vi.stubEnv('LINKEDIN_ENABLED', 'true');
  vi.stubEnv('LINKEDIN_CLIENT_ID', 'li-id');
  vi.stubEnv('LINKEDIN_CLIENT_SECRET', 'li-secret');
  // Tools that need a key (requiresEnv) are only registered with it.
  vi.stubEnv('TMDB_API_KEY', 'tmdb');
  vi.stubEnv('SONOS_CLIENT_ID', 'sonos-id');
  vi.stubEnv('SONOS_CLIENT_SECRET', 'sonos-secret');
  await autoRegisterAllDomains();
  await loadToolDomainsLazy([...ALL_TOOL_DOMAINS]);
  return new Set(toolRegistry.getAll().map((tool) => tool.id));
}

describe('semantic router domain bridge', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('maps every safety intent to a real tool, and does not regress elsewhere', async () => {
    const real = await realToolIds();
    const mappings = getAllMappings();

    for (const intent of SAFETY_INTENTS) {
      expect(real.has(mappings[intent]?.domainToolId ?? ''), intent).toBe(true);
    }

    const broken = Object.entries(mappings).filter(([, m]) => !real.has(m.domainToolId));
    const unmapped = [...new Set(allToolDefinitions.map((d) => d.id))].filter(
      (id) => !mappings[id]
    );
    expect(broken.length).toBeLessThanOrEqual(MAX_MAPPINGS_TO_MISSING_TOOLS);
    expect(unmapped.length).toBeLessThanOrEqual(MAX_INTENTS_WITHOUT_MAPPING);
  }, 120_000);

  // Held off live tools on purpose. A routed call carries no session, so a
  // memory write would miss the session's crisis and minor holds. Map it to a
  // live tool only once that is fixed.
  it('keeps memory_save off live tools', async () => {
    const real = await realToolIds();
    const mappings = getAllMappings();
    expect(real.has('rememberAboutUser')).toBe(true); // the tool exists; only the route stays off
    expect(mappings.memory_save).toBeDefined();
    expect(real.has(mappings.memory_save?.domainToolId ?? '')).toBe(false);
  }, 120_000);

  // The router path now goes through the outbound confirm gate (see the router
  // path row, R2, in invite-participant-gate.test.ts), so inviteParticipant may
  // route to the live tool, but only while that tool stays in the gate map.
  it('routes inviteParticipant only to the registered tool the outbound confirm gate covers', async () => {
    const real = await realToolIds();
    const target = getAllMappings().inviteParticipant?.domainToolId ?? '';
    expect(target).toBe('inviteParticipant');
    expect(real.has(target)).toBe(true);
    expect(Object.hasOwn(OUTBOUND_TOOLS, target)).toBe(true);
  }, 120_000);
});
