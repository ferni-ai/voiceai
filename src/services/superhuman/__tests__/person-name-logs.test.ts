/**
 * Relationship logs carry no person's name (#4978 part h). The social graph, relationship
 * network, communication engine, relationship-health and social-connection trackers and the
 * outreach relationship adapter run for real with a fictional name, and every log call is
 * recorded. Two trackers key a person by their lowered name, so those keys stay out too.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ level: string; fields: unknown; msg?: string }> = [];
  const ref: Record<string, unknown> = {};
  Object.assign(ref, {
    collection: () => ref,
    doc: () => ref,
    orderBy: () => ref,
    limit: () => ref,
    get: async () => ({
      exists: true,
      data: () => ({ userId: 'riley-test-01', relationships: {} }),
      docs: [],
    }),
    set: async () => undefined,
  });
  return { calls, db: ref };
});

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown, msg?: string): void => {
      h.calls.push({ level, fields, msg });
    };
  const logger = {
    trace: record('trace'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    fatal: record('fatal'),
    child: () => logger,
  };
  return { ...real, getLogger: () => logger, createLogger: () => logger };
});
vi.mock('../firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../firestore-utils.js')>()),
  getFirestoreDb: () => h.db,
}));
vi.mock('../../data-layer/hooks/superhuman-hooks.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data-layer/hooks/superhuman-hooks.js')>()),
  onRelationshipNetworkChange: async () => undefined,
}));
vi.mock('../../data-layer/hooks/better-than-human-hooks.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data-layer/hooks/better-than-human-hooks.js')>()),
  onCorrelationInsightChange: async () => undefined,
}));
vi.mock('../../../utils/minor-care.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/minor-care.js')>()),
  writeHeld: () => false,
}));
vi.mock('../../outreach/firestore-persistence.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../outreach/firestore-persistence.js')>()),
  loadOutreachProfile: async () => null,
  saveOutreachProfile: async () => undefined,
}));
// The outreach it would start has its own tests; here it only has to report that it started.
vi.mock('../../conversation-thread/group-outreach-triggers.js', () => ({
  onReconnectionOpportunity: async () => ({ triggered: true }),
}));

const socialGraph = await import('../../social-graph/index.js');
const network = await import('../relationship-network.js');
const { recordCommunicationOutcome } = await import('../communication-intelligence-engine.js');
const { recordRelationshipMention } =
  await import('../../predictive-insights/relationship-health.js');
const { recordPersonMention } = await import('../../predictive-insights/social-connection.js');
const { addNickname } = await import('../../outreach/relationship-adapter.js');

const USER = 'riley-test-01';
const NAME = 'Odalys Fenwick';

function expectLogged(msg: string): void {
  expect(h.calls.map((c) => c.msg)).toContain(msg);
}

/** Every log line, the name in any case and the lowered `odalys_fenwick` key included. */
function expectNoName(): void {
  for (const c of h.calls) expect(JSON.stringify(c).toLowerCase()).not.toMatch(/odalys|fenwick/);
}

beforeEach(() => {
  h.calls.length = 0;
});

describe('relationship logs carry no person name', () => {
  it('the social graph: a new person and an important date', () => {
    socialGraph.recordMention(USER, NAME, 'had coffee', 0.6);
    expect(socialGraph.addImportantDate(USER, NAME, '04-12', 'birthday')).toBe(true);
    expectLogged('New person added to social graph');
    expectLogged('Important date added');
    expectNoName();
  });

  it('the relationship network: a new person, then a reconnection outreach', async () => {
    const person = await network.recordMention(USER, {
      name: NAME,
      type: 'friend',
      context: 'we used to run together',
    });
    expect(person).not.toBeNull();
    expectLogged('👤 New person in network');
    // Important, and not mentioned for two months: a high-urgency reconnection.
    Object.assign(person ?? {}, {
      importance: 0.9,
      lastMentioned: Date.now() - 60 * 24 * 60 * 60 * 1000,
    });
    expect(await network.checkAndTriggerReconnectionOutreach(USER)).toBe(1);
    expectLogged('🎭 Triggered group outreach for reconnection');
    expectNoName();
  });

  it('the communication engine: an outcome recorded for a person', async () => {
    await recordCommunicationOutcome(USER, NAME, {
      context: 'a hard talk',
      approach: 'listened first',
      result: 'positive',
      learning: 'slow down',
    });
    expectLogged('Communication outcome recorded');
    expectNoName();
  });

  it('relationship health and social connection: a mention of a person', () => {
    recordRelationshipMention(USER, NAME, 'friend', 0.4, { we: 1, i: 1, they: 0 });
    recordPersonMention(USER, NAME, 'close_friend', 'dinner', 0.5);
    expectLogged('Recorded relationship mention');
    expectLogged('Recorded person mention');
    expectNoName();
  });

  it('the relationship adapter: a nickname added', () => {
    addNickname(USER, 'Odalys');
    expectLogged('Added nickname');
    expectNoName();
  });
});
