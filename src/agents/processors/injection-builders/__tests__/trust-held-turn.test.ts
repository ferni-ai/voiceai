/**
 * A turn whose words read as a crisis, or a turn on a call already held for one, stores nothing
 * through the trust context: no stated intention for the greeting or a handoff to say back later.
 * An everyday turn still stores. The real small-wins store answers; only the logs, the forget read
 * and the semantic index are stubbed. Fictional caller only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ logged: [] as unknown[][] }));

vi.mock('../../../../services/diagnostic-logger.js', () => {
  const keep =
    (level: string) =>
    (...args: unknown[]) =>
      h.logged.push([level, ...args]);
  return {
    diag: { info: keep('info'), debug: keep('debug'), warn: keep('warn'), entry: keep('entry') },
  };
});
vi.mock('../../../../utils/safe-logger.js', async (original) => {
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
    ...(await original<typeof import('../../../../utils/safe-logger.js')>()),
    getLogger: () => logger,
    createLogger: () => logger,
  };
});
vi.mock('../../../../services/data-layer/integrations/trust-integration.js', async (original) => {
  const actual =
    await original<
      typeof import('../../../../services/data-layer/integrations/trust-integration.js')
    >();
  return Object.fromEntries(Object.keys(actual).map((k) => [k, vi.fn(async () => undefined)]));
});
vi.mock('../../../../memory/index.js', async (original) => ({
  ...(await original<typeof import('../../../../memory/index.js')>()),
  forgottenPassageCheck: async () => null,
}));

import { detectCrisis } from '../../../../services/safety/crisis-guard.js';
import {
  forgetSmallWinsUser,
  getPendingIntentions,
} from '../../../../services/trust-systems/small-wins.js';
import {
  crisisMemoryHeld,
  holdForCrisis,
  resetCrisisMemoryHold,
} from '../../../../utils/crisis-memory-hold.js';
import { buildTrustSystemsInjections } from '../trust-builders.js';

const CRISIS_TURN = "I'm going to kill myself";
const EVERYDAY_TURN = "I'm going to repaint the kitchen this week";

let rowCount = 0;
const fresh = () => {
  rowCount += 1;
  return { userId: `member-held-turn-${rowCount}`, sessionId: `call-held-turn-${rowCount}` };
};
const users: string[] = [];

async function turn(who: { userId: string; sessionId: string }, userText: string) {
  users.push(who.userId);
  const ctx = {
    userText,
    services: who,
    currentTopic: 'home',
    emotionalState: { primary: 'neutral', intensity: 0.3 },
    persona: { id: 'ferni' },
  };
  return buildTrustSystemsInjections(ctx as never);
}

const stated = (userId: string) => getPendingIntentions(userId).map((i) => i.intention);

describe('trust context on a held turn', () => {
  afterEach(() => {
    for (const u of users.splice(0)) forgetSmallWinsUser(u);
    resetCrisisMemoryHold();
    h.logged.length = 0;
  });

  it('the crisis turn below reads as a crisis pattern (precondition)', () => {
    expect(detectCrisis(CRISIS_TURN).isCrisis).toBe(true);
    expect(detectCrisis(EVERYDAY_TURN).isCrisis).toBe(false);
  });

  it('an everyday turn stores its stated intention (the row can go red)', async () => {
    const who = fresh();
    await turn(who, EVERYDAY_TURN);
    expect(stated(who.userId)).toEqual(['repaint the kitchen']);
  });

  it('a crisis turn stores no intention, and holds the call (no hold -> hold)', async () => {
    const who = fresh();
    expect(crisisMemoryHeld(who.sessionId)).toBe(false);
    await turn(who, CRISIS_TURN);
    expect(stated(who.userId)).toEqual([]);
    expect(crisisMemoryHeld(who.sessionId)).toBe(true);
  });

  it('an everyday turn on a call already held for a crisis stores nothing, and the hold stays', async () => {
    const who = fresh();
    holdForCrisis(who.sessionId);
    await turn(who, EVERYDAY_TURN);
    expect(stated(who.userId)).toEqual([]);
    expect(crisisMemoryHeld(who.sessionId)).toBe(true);
  });

  it('an everyday turn on an unheld call leaves it unheld', async () => {
    const who = fresh();
    await turn(who, EVERYDAY_TURN);
    expect(crisisMemoryHeld(who.sessionId)).toBe(false);
  });

  it("the crisis turn's words reach no log line and no injection", async () => {
    const who = fresh();
    const { injections } = await turn(who, CRISIS_TURN);
    expect(JSON.stringify(h.logged)).not.toContain('kill myself');
    expect(JSON.stringify(injections)).not.toContain('kill myself');
  });
});
