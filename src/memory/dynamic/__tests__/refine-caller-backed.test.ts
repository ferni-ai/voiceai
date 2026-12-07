/**
 * REFINE_FACTS_CALLER_BACKED (#4580) through deep extraction's real job path (processJob): a
 * fact the self-questioning pass adds is stored only when the caller's words back it (on),
 * counted but kept (shadow), or stored as on main (off). The first extraction's facts are never
 * touched, and the log carries counts only. The model is a fake; everything between its replies
 * and the write is the production code. Fictional lines.
 *
 * #4616: only the caller's words back a fact the pass adds, never the model's own first-pass
 * output: a word or a number that only the first extraction wrote is not the caller's, so a fact
 * the pass adds from it is dropped with the flag on (and counted in shadow).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as Array<{ fields: unknown; msg: unknown }>);
vi.mock('../../../utils/safe-logger.js', () => {
  const logger = {
    debug: () => {},
    info: (fields: unknown, msg: unknown) => void logged.push({ fields, msg }),
    warn: () => {},
    error: () => {},
  };
  return { createLogger: () => logger, getLogger: () => logger };
});
vi.mock('../async-events-config.js', () => ({
  safeOnEvent: () => () => undefined,
}));

import {
  DeepExtractionWorker,
  type DeepExtractionJob,
  type ExtractionResult,
} from '../deep-extraction-worker.js';

/** Two turns batched into one job: the number is spelled, and on the earlier line. */
const CALLER =
  "I work three nights in a row at the hospital this week.\nAnd I'm wiped out, honestly.";

const fact = (key: string, value: string) => ({
  entityName: 'User',
  factType: 'attribute',
  key,
  value,
  confidence: 0.8,
});
/** The first extraction's fact: "shift" is the model's word, and it is kept in every mode. */
const EXTRACTED = fact('job', 'night shift at the hospital');
const ADDED_BACKED = fact('workplace', 'works nights at the hospital');
const ADDED_BACKED_NUMBER = fact('schedule', '3 nights in a row');
const SHIFT_LENGTH = fact('shift length', '12 hours');
const AGE = fact('age', '34');
const WRONG_NUMBER = fact('schedule', 'works 4 nights at the hospital');
const REFINED = [EXTRACTED, ADDED_BACKED, ADDED_BACKED_NUMBER, SHIFT_LENGTH, AGE, WRONG_NUMBER];
const ALL_VALUES = REFINED.map((f) => f.value);

/** A model that answers each extraction step: the first extraction returns `first`, the refining pass `refined`. */
function fakeModel(first: unknown[] = [EXTRACTED], refined: unknown[] = REFINED) {
  const reply = (prompt: string): string => {
    if (prompt.startsWith('You are an expert at identifying entities'))
      return JSON.stringify([{ name: 'User', type: 'person', attributes: {}, confidence: 0.9 }]);
    if (prompt.startsWith('You are extracting factual information')) return JSON.stringify(first);
    if (prompt.startsWith('You are refining'))
      return JSON.stringify({
        entities: [],
        facts: refined,
        relationships: [],
      });
    return '[]';
  };
  return {
    generateContent: async (prompt: string) => ({
      response: Promise.resolve({ text: () => reply(prompt) }),
    }),
  };
}

const job: DeepExtractionJob = {
  jobId: 'job-4580',
  userId: 'u-riley-test',
  sessionId: 's-riley-test',
  turnNumber: 2,
  transcript: CALLER,
  timestamp: new Date('2026-11-29T02:10:00Z'),
  priority: 'normal',
  fastCaptureHints: {
    mentionedEntities: [],
    emotionSignals: [],
    topicHints: [],
    dateSignals: [],
    relationshipSignals: [],
  },
};

async function stored(
  mode: string | undefined,
  model: ReturnType<typeof fakeModel> = fakeModel()
): Promise<string[]> {
  // undefined unsets the flag even when the run's own env sets it (the shadow and on census runs)
  vi.stubEnv('REFINE_FACTS_CALLER_BACKED', mode);
  logged.length = 0;
  const worker = new DeepExtractionWorker({ batchTurns: 1 });
  const persisted: ExtractionResult[] = [];
  Object.assign(worker, {
    getGeminiModel: async () => model,
    persistExtraction: async (_u: string, result: ExtractionResult) => void persisted.push(result),
  });
  await worker['processJob'](job);
  return persisted.flatMap((r) => r.facts.map((f) => f.value));
}

/**
 * #4616: facts only the model's own first pass backs. "shift" is a word of the first extraction
 * that the caller never said, and "4" a number it wrote where they said "three"; the pass then
 * adds a fact built from each.
 */
const FIRST_PASS_WORD = fact('shift type', 'night shift');
const FIRST_PASS_FOUR = fact('schedule', '4 nights at the hospital');
const FIRST_PASS_FOUR_ADDED = fact('nights worked', '4 nights at the hospital');

const counts = () => logged.filter((l) => l.msg === 'REFINE_FACTS_CALLER_BACKED');

describe('REFINE_FACTS_CALLER_BACKED on the deep extraction job path', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('on: added facts the caller never gave (a shift length, an age, a wrong number) are dropped', async () => {
    const values = await stored('on');
    expect(values).not.toContain(SHIFT_LENGTH.value);
    expect(values).not.toContain(AGE.value);
    expect(values).not.toContain(WRONG_NUMBER.value);
  });

  it("on: added facts the caller's words back are kept, so it is no blanket drop", async () => {
    const values = await stored('on');
    expect(values).toEqual([EXTRACTED.value, ADDED_BACKED.value, ADDED_BACKED_NUMBER.value]);
  });

  it('on: "3 nights" is kept for a caller who said "three nights", on an earlier line of the job', async () => {
    expect(await stored('on')).toContain(ADDED_BACKED_NUMBER.value);
  });

  it("the first extraction's fact is kept in every mode, though the caller never said its words", async () => {
    for (const mode of ['off', 'shadow', 'on']) {
      expect(await stored(mode)).toContain(EXTRACTED.value);
    }
  });

  it('shadow: every fact is stored as with the flag off, and the counts are logged', async () => {
    expect(await stored('shadow')).toEqual(ALL_VALUES);
    expect(counts().map((l) => l.fields)).toEqual([
      { mode: 'shadow', refineAdded: 5, refineBacked: 2, refineWouldDrop: 3 },
    ]);
  });

  it('off and unset: exactly what the pass returned is stored, as on main, and nothing is logged', async () => {
    expect(await stored('off')).toEqual(ALL_VALUES);
    expect(counts()).toEqual([]);
    expect(await stored(undefined)).toEqual(ALL_VALUES);
    expect(process.env.REFINE_FACTS_CALLER_BACKED).toBeUndefined();
    expect(counts()).toEqual([]);
  });

  it("the log carries counts only: no fact, key or caller's word", async () => {
    await stored('on');
    const [line] = counts();
    expect(Object.keys(line?.fields as object).sort()).toEqual([
      'mode',
      'refineAdded',
      'refineBacked',
      'refineWouldDrop',
    ]);
    const text = JSON.stringify(counts());
    for (const word of ['hospital', 'nights', 'wiped', 'shift', 'hours', '34', 'works']) {
      expect(text).not.toContain(word);
    }
  });

  it("on: a fact built from a word only the model's first pass wrote is dropped, not backed by it", async () => {
    // "night" is the caller's ("nights"); "shift" is only in the first extraction's value
    expect(CALLER).not.toMatch(/shift/i);
    const model = fakeModel([EXTRACTED], [EXTRACTED, FIRST_PASS_WORD]);
    expect(await stored('on', model)).toEqual([EXTRACTED.value]);
    expect(await stored('off', model)).toEqual([EXTRACTED.value, FIRST_PASS_WORD.value]);
  });

  it("on: a fact repeating a number only the model's first pass wrote is dropped", async () => {
    // every word is the caller's, but they said "three nights": "4" is only in the first extraction
    expect(CALLER).not.toMatch(/\b4\b|four/i);
    const model = fakeModel([FIRST_PASS_FOUR], [FIRST_PASS_FOUR, FIRST_PASS_FOUR_ADDED]);
    expect(await stored('on', model)).toEqual([FIRST_PASS_FOUR.value]);
  });

  it("shadow: a fact only the model's first pass backs is counted as one it would drop, and stored", async () => {
    const model = fakeModel([EXTRACTED], [EXTRACTED, FIRST_PASS_WORD, ADDED_BACKED]);
    expect(await stored('shadow', model)).toEqual([
      EXTRACTED.value,
      FIRST_PASS_WORD.value,
      ADDED_BACKED.value,
    ]);
    expect(counts().map((l) => l.fields)).toEqual([
      { mode: 'shadow', refineAdded: 2, refineBacked: 1, refineWouldDrop: 1 },
    ]);
  });
});
