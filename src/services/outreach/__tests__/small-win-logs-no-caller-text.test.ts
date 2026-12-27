/**
 * A small win's description is the caller's own words (createWin keeps the first 200
 * characters of what they said). The two places that log a win must log what kind of
 * win it was and how long the description is, never the description itself.
 * Fictional caller only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const logged: unknown[][] = [];
  const trust: Record<string, unknown> = {};
  return { logged, trust };
});

vi.mock('../../diagnostic-logger.js', () => {
  const keep =
    (level: string) =>
    (...args: unknown[]) =>
      h.logged.push([level, ...args]);
  return {
    diag: { info: keep('info'), debug: keep('debug'), warn: keep('warn'), entry: keep('entry') },
  };
});
vi.mock('../../../utils/safe-logger.js', async (original) => {
  const keep =
    (level: string) =>
    (...args: unknown[]) =>
      h.logged.push([level, ...args]);
  const logger: Record<string, unknown> = {
    trace: keep('trace'),
    debug: keep('debug'),
    info: keep('info'),
    warn: keep('warn'),
    error: keep('error'),
    fatal: keep('fatal'),
  };
  logger.child = () => logger;
  return {
    ...(await original<typeof import('../../../utils/safe-logger.js')>()),
    getLogger: () => logger,
    createLogger: () => logger,
  };
});
vi.mock('../../trust-systems/index.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/index.js')>()),
  buildTrustContext: () => h.trust,
}));
vi.mock('../../../memory/index.js', async (original) => ({
  ...(await original<typeof import('../../../memory/index.js')>()),
  forgottenPassageCheck: async () => null,
}));
vi.mock('../firestore-persistence.js', () => ({
  saveContext: async () => {},
  loadContext: async () => null,
  deleteUserContext: async () => {},
}));

import { buildTrustSystemsInjections } from '../../../agents/processors/injection-builders/trust-builders.js';
import { addWin } from '../context-aggregator.js';

const SAID = 'walked Biscuit every single morning before my shift at the bakery';

/** Every 8-character run of what they said: none may reach a log line. */
function expectNoneOfTheirWords(): void {
  const logs = JSON.stringify(h.logged);
  for (let i = 0; i + 8 <= SAID.length; i++) expect(logs).not.toContain(SAID.slice(i, i + 8));
}

/** The log call that names `message`, so a row cannot pass because the site never ran. */
function loggedFields(message: string): Record<string, unknown> {
  const call = h.logged.find((args) => args.includes(message));
  if (!call) throw new Error(`no log call named '${message}'`);
  const fields = call.find((a) => typeof a === 'object' && a !== null);
  return fields as Record<string, unknown>;
}

const EMPTY_TRUST = {
  unsaidSignals: [],
  boundaryCheck: null,
  growthReflection: null,
  callbackOpportunity: null,
  celebrationOpportunity: null,
  pendingOutreach: [],
  topicsToAvoid: [],
  firstTimeVulnerability: null,
  linguisticContext: '',
  protectiveMemory: '',
  deflectionContext: '',
};

beforeEach(() => {
  h.logged = [];
});

describe('small-win logs carry no caller words', () => {
  it('trust-builders logs the win type, id and description length, not the description', async () => {
    h.trust = {
      ...EMPTY_TRUST,
      celebrationOpportunity: {
        win: { id: 'win-1', type: 'followed_through', description: SAID },
        celebration: 'You did it.',
        ssml: '',
        intensity: 'medium',
      },
    };
    const ctx = {
      userText: 'hey',
      services: { userId: 'caller-1' },
      emotionalState: { primary: 'neutral', intensity: 0.2 },
      persona: { id: 'ferni' },
    };
    const { injections } = await buildTrustSystemsInjections(ctx as never);

    // The prompt still gets the win; only the log loses the text.
    expect(injections.map((i) => i.content).join('\n')).toContain(SAID);
    expect(loggedFields('🎉 Small win celebration opportunity')).toEqual({
      type: 'followed_through',
      winId: 'win-1',
      descriptionLength: SAID.length,
    });
    expectNoneOfTheirWords();
  });

  it('context-aggregator addWin logs the win id and description length, not the description', () => {
    const id = addWin('caller-2', {
      description: SAID,
      date: new Date(),
      category: 'habit',
      celebrated: false,
      significance: 'small',
    });

    expect(loggedFields('Added win')).toEqual({
      userId: 'caller-2',
      winId: id,
      descriptionLength: SAID.length,
    });
    expectNoneOfTheirWords();
  });
});
