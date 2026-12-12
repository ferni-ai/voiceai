/**
 * MEMORY_VALIDITY in recall (#4664): a dated event reads as coming up before
 * it and as already happened after it; a closed fact is left out unless the
 * turn asks about the past; flag off, recall is unchanged. The real loader,
 * picker and note. Fictional caller (Riley Test) and invented lines.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asksAboutPast } from '../fact-validity-recall.js';
import {
  formatRecall,
  loadRecallSnapshot,
  recallForTurn,
  type RecallStore,
} from '../session-recall.js';

/** "Interview Thursday", told Monday Dec 7 2026 in Tokyo, as extraction stores it. */
const interviewDoc = {
  entityName: 'User',
  factType: 'event',
  key: 'job_interview',
  value: 'Job interview at Larkspur Labs',
  confidence: 0.9,
  temporalContext: 'Thursday',
  extractedAt: '2026-12-07T01:05:00.000Z',
  validAt: '2026-12-09T15:00:00.000Z',
  invalidAt: '2026-12-10T15:00:00.000Z',
};
/** "Staying with her sister until May". */
const stayDoc = {
  entityName: 'User',
  factType: 'state',
  key: 'living_situation',
  value: 'Staying with her sister on Juniper Street',
  confidence: 0.9,
  temporalContext: 'until May',
  extractedAt: '2026-12-07T01:05:00.000Z',
  invalidAt: '2027-04-30T15:00:00.000Z',
};

const TUESDAY = Date.parse('2026-12-08T03:00:00Z'); // Tue noon in Tokyo
const THURSDAY = Date.parse('2026-12-10T03:00:00Z'); // Thu noon in Tokyo (event window)
const FRIDAY = Date.parse('2026-12-11T03:00:00Z'); // Fri noon in Tokyo
const JUNE = Date.parse('2027-06-01T03:00:00Z');

const store = (docs: Array<Record<string, unknown>>): RecallStore => ({
  facts: async () => docs,
  summaries: async () => [],
});

/** The note recall would add to this turn, at `now`. */
async function noteFor(docs: Array<Record<string, unknown>>, text: string, now: number) {
  vi.setSystemTime(now);
  const snapshot = await loadRecallSnapshot(store(docs), 'riley-test');
  return formatRecall(recallForTurn(snapshot, text), [], 'Riley', now);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('"interview Thursday" stored Monday', () => {
  it('Tuesday: recalled as coming up', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const note = await noteFor([interviewDoc], "I'm nervous about the interview", TUESDAY);
    expect(note).toContain('Job interview at Larkspur Labs');
    expect(note).toContain('[coming up, not happened yet]');
  });

  it('Friday, asked how it went: recalled as already happened', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const note = await noteFor([interviewDoc], 'how did the interview go?', FRIDAY);
    expect(note).toContain('Job interview at Larkspur Labs');
    expect(note).toContain('[already happened]');
    expect(note).not.toContain('coming up');
  });

  it('Thursday (day of the event): recalled as under way now', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const note = await noteFor([interviewDoc], "I'm nervous about the interview", THURSDAY);
    expect(note).toContain('Job interview at Larkspur Labs');
    expect(note).toContain('[under way now]');
  });

  it('Friday, after the nightly transition job sets validityState=past and pastDateLabel: includes caller-zone day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const transitioned = {
      ...interviewDoc,
      validityState: 'past',
      pastAt: '2026-12-11T03:00:00.000Z',
      pastDateLabel: 'Thursday (Dec 10)',
    };
    const pastNote = await noteFor([transitioned], 'how did the interview go?', FRIDAY);
    expect(pastNote).toContain('[already happened] (on Thursday (Dec 10))');
    expect(
      await noteFor([transitioned], 'anything I should prep for the interview?', FRIDAY)
    ).toBeNull();
  });

  it('Friday, a turn about now: left out (the same turn on Tuesday recalls it)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const turn = 'anything I should prep for the interview?';
    expect(await noteFor([interviewDoc], turn, TUESDAY)).toContain('Larkspur');
    expect(await noteFor([interviewDoc], turn, FRIDAY)).toBeNull();
  });
});

describe('"until May"', () => {
  it('recalled before May; after it, only for a turn about how things were', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const now = 'how is it staying with my sister?';
    expect(await noteFor([stayDoc], now, TUESDAY)).toContain('Juniper Street');
    expect(await noteFor([stayDoc], now, JUNE)).toBeNull();
    const before = 'where was I staying before, with my sister?';
    expect(await noteFor([stayDoc], before, JUNE)).toContain('[no longer true]');
  });
});

describe('MEMORY_VALIDITY off', () => {
  it('stored fields change nothing: the note equals the one for the fact without them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'off');
    const bare = (d: Record<string, unknown>) => {
      const { validAt: _v, invalidAt: _i, validityState: _s, pastDateLabel: _l, ...rest } = d;
      return rest;
    };
    for (const [doc, turn] of [
      [interviewDoc, 'anything I should prep for the interview?'],
      [
        { ...interviewDoc, validityState: 'past', pastDateLabel: 'Thursday (Dec 10)' },
        'anything I should prep for the interview?',
      ],
      [stayDoc, 'how is it staying with my sister?'],
      [{ ...stayDoc, validityState: 'past' }, 'how is it staying with my sister?'],
    ] as const) {
      for (const now of [TUESDAY, FRIDAY, JUNE]) {
        const withFields = await noteFor([doc], turn, now);
        expect(withFields).not.toBeNull();
        expect(withFields).toBe(await noteFor([bare(doc)], turn, now));
      }
    }
  });
});

describe('asksAboutPast: the tense helper and whole words only', () => {
  it.each([
    ['how did the interview go?', true],
    ['where did I live before?', true],
    ['I used to run every morning', true],
    ['is she still there anymore', true],
    ['what should I prep for the interview?', false],
    ['the beforehand jitters are real', false], // not the word "before"
    ['agony aunt advice please', false], // not the word "ago"
  ])('%s → %s', (text, past) => expect(asksAboutPast(text)).toBe(past));
});
