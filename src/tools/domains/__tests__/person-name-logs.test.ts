/**
 * The people a user talks about stay out of the relationship tools' logs (#4978 part j).
 * Relationship storage, the relationships and resentment tools, and the voice referral calls
 * run for real with fictional names, and every log call is recorded. Firestore and the
 * call services are stubbed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolContext, ToolDefinition } from '../../registry/types.js';

interface FakeDoc {
  collection: (name: string) => FakeCollection;
  get: () => Promise<{ exists: boolean; id: string; data: () => Record<string, unknown> }>;
  set: (data: Record<string, unknown>) => Promise<void>;
}
interface FakeCollection {
  doc: (id: string) => FakeDoc;
}

const h = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  const doc = (path: string): FakeDoc => ({
    collection: (name) => collection(`${path}/${name}`),
    get: async () => ({
      exists: docs.has(path),
      id: path.split('/').pop() ?? '',
      data: () => docs.get(path) ?? {},
    }),
    set: async (data) => {
      docs.set(path, data);
    },
  });
  const collection = (path: string): FakeCollection => ({ doc: (id) => doc(`${path}/${id}`) });
  return {
    calls: [] as Array<{ level: string; fields: unknown; msg?: string }>,
    db: { collection: (name: string) => collection(name) },
  };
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
vi.mock('@livekit/agents', () => ({
  llm: { tool: (config: { execute: unknown }) => config },
}));
vi.mock('firebase-admin/app', () => ({ getApps: () => [{}] }));
vi.mock('../../../utils/firebase-admin-app.js', () => ({ getAdminFirestore: () => h.db }));
vi.mock('../../../services/superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => h.db }));
vi.mock('../../../services/cross-persona-insights.js', () => ({
  addCrossPersonaInsight: () => undefined,
}));
vi.mock('../../../services/voice/voice-call.js', () => ({
  callWithPersonaVoice: async () => ({ success: true, callSid: 'CA-test-1' }),
}));
vi.mock('../referral/gated-referral.js', () => ({ gatedReferral: async () => null }));
vi.mock('../../../services/outreach/conversational-calls.js', () => ({
  isConversationalCallsConfigured: () => true,
  makeConversationalCall: async () => ({ success: true, id: 'call-1', twilioCallSid: 'CA-test-2' }),
}));

const storage = await import('../information/relationships/storage.js');
const relationships = await import('../relationships/index.js');
const resentment = await import('../resentment/index.js');
const referral = await import('../referral/voice-referral.js');

const USER = 'user-test-01';
const NAME = 'Odalys Fenwick';
const CTX: ToolContext = {
  userId: USER,
  agentId: 'ferni',
  agentDisplayName: 'Ferni',
  services: {
    has: () => false,
    get: () => {
      throw new Error('no services in this test');
    },
    getOptional: () => undefined,
  },
};

function msgs(): Array<string | undefined> {
  return h.calls.map((c) => c.msg);
}

/** No log line holds a name or the free text said about the person. */
function expectNothingSaid(): void {
  for (const c of h.calls)
    expect(JSON.stringify(c).toLowerCase()).not.toMatch(/odalys|fenwick|bram|quillon|bakery|apron/);
}

async function run(defs: ToolDefinition[], id: string, args: Record<string, unknown>) {
  const def = defs.find((d) => d.id === id);
  expect(def, id).toBeDefined();
  const tool = def?.create(CTX) as unknown as { execute: (a: unknown) => Promise<unknown> };
  return tool.execute(args);
}

beforeEach(() => {
  h.calls.length = 0;
});

describe('people the user talks about stay out of the relationship tools logs', () => {
  it('relationship storage: a person saved, a date and a gift added', async () => {
    const saved = await storage.saveRelationship(USER, {
      name: NAME,
      relationshipType: 'friend',
      interests: [],
      favoriteTeams: [],
    } as unknown as Parameters<typeof storage.saveRelationship>[1]);
    await storage.addImportantDate(USER, saved.id, {
      date: { month: 3, day: 14 },
      type: 'birthday',
      description: "Odalys's birthday",
      recurring: true,
    });
    await storage.addGiftRecord(USER, saved.id, {
      date: new Date('2026-03-14T12:00:00Z'),
      occasion: 'birthday',
      gift: 'a bakery apron',
    });
    expect(msgs()).toEqual(
      expect.arrayContaining(['Saved relationship', 'Added important date', 'Added gift record'])
    );
    expectNothingSaid();
  });

  it('the relationships tools: five tools run with a person named', async () => {
    const defs = await relationships.getToolDefinitions();
    await run(defs, 'assessRelationshipHealth', { personName: NAME, relationshipType: 'friend' });
    await run(defs, 'suggestConnectionAction', { personName: NAME });
    await run(defs, 'navigateConflict', {
      personName: NAME,
      situation: 'she cancelled again',
      yourFeeling: 'hurt',
    });
    await run(defs, 'prepareForDifficultConversation', {
      personName: NAME,
      topic: 'the bakery loan',
      whatYouNeedToSay: 'I need it back',
    });
    await run(defs, 'deepenFriendship', { personName: NAME, currentLevel: 'casual' });
    expect(msgs()).toEqual(
      expect.arrayContaining([
        'Assessing relationship health',
        'Suggesting connection actions',
        'Navigating conflict',
        'Preparing for difficult conversation',
        'Deepening friendship',
      ])
    );
    expectNothingSaid();
  });

  // Its value is a relationship category ('sibling'), never a name: the log names it as one
  it('the family resentment tool logs the relation as a category', async () => {
    await run(await resentment.getToolDefinitions(), 'resentmentInFamily', {
      familyMember: 'sibling',
      relationshipStatus: 'strained',
    });
    const fields = h.calls.find((c) => c.msg === '[resentment] family resentment')?.fields;
    expect(fields).toMatchObject({ userId: USER, relation: 'sibling' });
    expect(fields).not.toHaveProperty('familyMember');
  });

  it('voice referrals: a one-way intro call and a conversational one', async () => {
    const call = {
      referrerId: USER,
      referrerName: 'Bram Quillon',
      recipientName: NAME,
      recipientPhone: '+18015550142',
      personalNote: 'she just opened a bakery',
    };
    expect((await referral.makeVoiceReferralCall(call)).success).toBe(true);
    expect((await referral.makeConversationalReferralCall(call)).success).toBe(true);
    expect(msgs()).toEqual(
      expect.arrayContaining([
        '📞 Initiating voice referral call',
        '📞 Voice referral tracked (Firestore + cache)',
        '✅ Voice referral call initiated',
        '📞 Initiating CONVERSATIONAL referral call (two-way!)',
        '✅ Conversational referral call initiated',
      ])
    );
    expectNothingSaid();
  });
});
