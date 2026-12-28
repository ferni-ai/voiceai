/**
 * The superhuman communication tools log a stand-in for a person's name (whether one was given
 * and its length), never the name itself (#4978). Each tool runs through its real execute with a
 * fictional name; no field of any log call may hold it. The capabilities behind the tools are
 * stubbed so only this module's logging is under test.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface LogCall {
  module: unknown;
  level: string;
  fields: unknown;
}
const h = vi.hoisted(() => ({ calls: [] as LogCall[] }));

vi.mock('../../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../../utils/safe-logger.js')>();
  const record =
    (module: unknown, level: string) =>
    (fields: unknown): void => {
      h.calls.push({ module, level, fields });
    };
  return {
    ...real,
    createLogger: (bindings: Record<string, unknown>) => {
      const logger = {
        trace: record(bindings.module, 'trace'),
        debug: record(bindings.module, 'debug'),
        info: record(bindings.module, 'info'),
        warn: record(bindings.module, 'warn'),
        error: record(bindings.module, 'error'),
        fatal: record(bindings.module, 'fatal'),
        child: () => logger,
      };
      return logger;
    },
  };
});

vi.mock('../communication-archaeology.js', () => ({
  communicationArchaeology: { getHistory: async () => [], getProfile: async () => null },
}));
vi.mock('../relationship-temperature.js', () => ({
  relationshipTemperature: { get: async () => null },
}));
vi.mock('../unsaid-words-detector.js', () => ({ unsaidWordsDetector: {} }));
vi.mock('../reception-predictor.js', () => ({
  receptionPredictor: {
    predict: async () => ({
      predictedReception: 'neutral',
      confidence: 0.5,
      reasoning: 'Plain and friendly.',
      warningFlags: [],
    }),
  },
}));
vi.mock('../apology-effectiveness.js', () => ({
  apologyEffectiveness: { getRecommendation: async () => 'Start with what you heard.' },
}));
vi.mock('../conflict-replay.js', () => ({ conflictReplay: {} }));
vi.mock('../communication-debt.js', () => ({
  communicationDebt: { getForContact: async () => [] },
}));
vi.mock('../third-party-perspective.js', () => ({
  thirdPartyPerspective: {
    generate: () => ({
      neutralSummary: 'Both of you wanted the evening to go well.',
      userValidPoints: [],
      otherValidPoints: [],
      blindSpots: [],
      pathForward: 'Talk it through.',
    }),
  },
}));
vi.mock('../strategic-silence.js', () => ({
  strategicSilence: {
    getRecommendation: async () => ({
      recommendation: 'wait',
      reason: 'Sleep on it.',
      confidence: 0.5,
    }),
    holdMessage: () => ({ releaseAt: Date.UTC(2026, 0, 2, 9) }),
  },
}));
vi.mock('../unspoken-needs.js', () => ({ unspokenNeeds: { translate: () => null } }));

const { createSuperhumanCommunicationTools } = await import('../llm-tools.js');

/**
 * Fictional. Its length (18) differs from USER's (13), so a stand-in measured from the user id
 * instead of the name fails the length check.
 */
const NAME = 'Quillon Marshbanks';
const USER = 'riley-test-01';
/** No log field may hold any word of the name, in any case ("Quillon", "MARSHBANKS"). */
const NAME_WORDS = NAME.toLowerCase().split(' ');

function holdsAName(fields: unknown): boolean {
  const text = (JSON.stringify(fields) ?? '').toLowerCase();
  return NAME_WORDS.some((word) => text.includes(word));
}

interface Exec {
  execute: (args: object, opts: object) => Promise<string>;
}

async function run(toolId: string, args: object): Promise<void> {
  const tools = createSuperhumanCommunicationTools() as unknown as Record<string, Exec>;
  const tool = tools[toolId];
  if (!tool) throw new Error(`${toolId} is not a superhuman communication tool`);
  await tool.execute({ userId: USER, ...args }, {});
}

beforeEach(() => {
  h.calls.length = 0;
});

describe('superhuman communication tools log no person name', () => {
  it('uses a name whose length differs from the user id, so the length check can tell them apart', () => {
    expect(NAME.length).not.toBe(USER.length);
  });

  it.each([
    ['recallConversation', { contactName: NAME, topic: 'weekend plans' }],
    ['checkRelationshipHealth', { contactName: NAME }],
    ['predictMessageReception', { message: 'See you Friday!', contactName: NAME }],
    ['getApologyAdvice', { contactName: NAME }],
    ['markCommunicationDone', { contactName: NAME }],
    ['getObjectivePerspective', { theirStory: 'We argued about the trip.', otherPersonName: NAME }],
    ['shouldISendThis', { situation: 'I am upset about the trip.', contactName: NAME }],
    ['holdMessageForLater', { message: 'We need to talk.', contactName: NAME, holdHours: 2 }],
    ['translateMyNeed', { complaint: 'They never call back.', aboutPerson: NAME }],
  ])('%s logs that a name was given and its length, not any word of it', async (toolId, args) => {
    await run(toolId, args);

    const fields = h.calls.map((c) => c.fields);
    expect(fields.filter(holdsAName)).toEqual([]);
    expect(fields).toContainEqual(
      expect.objectContaining({ hadName: true, nameLength: NAME.length })
    );
  });

  it.each([
    ['shouldISendThis', { situation: 'I am upset about the trip.' }],
    ['translateMyNeed', { complaint: 'They never call back.' }],
  ])('%s logs no name when none is given', async (toolId, args) => {
    await run(toolId, args);

    expect(h.calls.map((c) => c.fields)).toContainEqual(
      expect.objectContaining({ hadName: false, nameLength: 0 })
    );
  });
});
