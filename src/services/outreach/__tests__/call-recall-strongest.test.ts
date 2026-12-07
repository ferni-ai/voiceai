/**
 * CALL_STATUS_STRONGEST_MATCH (#3163): callStatus picks the call by its strongest evidence. A
 * resolved contact's number beats a shared word, and words that fit calls to two different
 * people or places ask which one. Every name and number here is invented.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryWords, recallFrom, recallLine } from '../call-recall.js';

const NOW = Date.parse('2026-11-20T18:00:00Z');
const HOUR = 3_600_000;
const iso = (ms: number): string => new Date(ms).toISOString();
const SAM = '+13125550142';

const result = (name: string, phone: string, at: number, extra: object = {}) => ({
  callId: `call_${name}`,
  capturedAt: iso(at),
  request: { contactQuery: name, contactName: name, contactPhone: phone, ...extra },
  outcome: { status: 'completed', transcriptSummary: 'All set.' },
});
const records = (results: object[], deferred: object[] = []) => ({
  deferred: deferred as Array<Record<string, unknown>>,
  results: results as Array<Record<string, unknown>>,
});

// What the callStatus tool asks for "did you call my dad?" once "dad" resolves to the contact
// Sam: the words of who they said plus the contact's name and relationship, and the number.
const DAD_QUERY = { words: queryWords('dad Sam father'), phone: SAM };
const DAD_CALL = result('Sam', SAM, NOW - 5 * HOUR, {
  resolvedContact: { name: 'Sam', phone: SAM, relationship: 'father' },
});
const SAMS_CLUB = result("Sam's Club", '+13125550199', NOW - HOUR); // newer than the dad call

const on = () => vi.stubEnv('CALL_STATUS_STRONGEST_MATCH', 'on');
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('a contact whose number is on a call', () => {
  it('off: a newer call to a place sharing a word answers instead (the #3163 bug, kept)', () => {
    const call = recallFrom(DAD_QUERY, records([DAD_CALL, SAMS_CLUB]), NOW);
    expect(call?.name).toBe("Sam's Club");
  });

  it('on: the call to that number answers, never the place that shares a word', () => {
    on();
    const call = recallFrom(DAD_QUERY, records([DAD_CALL, SAMS_CLUB]), NOW);
    expect(call).toMatchObject({ state: 'done', name: 'Sam' });
    expect(recallLine(call, 'dad', NOW)).toMatch(/^Ferni called Sam about 5 hours ago/);
  });

  it('on: a read-back to that number still counts when no call has it', () => {
    on();
    const awaiting = [{ name: 'Call Sam', phone: SAM, at: NOW - 2 * HOUR }];
    const call = recallFrom(DAD_QUERY, { ...records([SAMS_CLUB]), awaiting }, NOW);
    expect(call).toMatchObject({ state: 'awaiting_yes', name: 'Sam' });
  });
});

describe('words alone', () => {
  const MARY_JANE = result('Mary-Jane', '+17205550110', NOW - 2 * HOUR);
  const ST_MARYS = result("St. Mary's", '+17205550177', NOW - 3 * HOUR);
  const q = { words: queryWords("St. Mary's") };

  it('on: words that fit two different callees ask which, naming both', () => {
    on();
    const call = recallFrom(q, records([MARY_JANE, ST_MARYS]), NOW);
    expect(call?.state).toBe('which');
    expect(call?.name).toBe("Mary-Jane or St. Mary's");
    const line = recallLine(call, "St. Mary's", NOW);
    expect(line).toContain("Mary-Jane or St. Mary's");
    expect(line).toContain('Ask which one they mean');
    expect(line).not.toMatch(/^Ferni called/);
  });

  it('off: the newest word match answers, as before', () => {
    expect(recallFrom(q, records([MARY_JANE, ST_MARYS]), NOW)?.name).toBe('Mary-Jane');
  });

  it('on: one callee answers directly, even across two of its records', () => {
    on();
    // The same person twice: once with a number, once (a held call) named the same with none.
    const held = {
      kind: 'on_behalf',
      status: 'failed',
      placedAt: iso(NOW - 30 * HOUR),
      request: { contactQuery: 'Mary-Jane' },
    };
    const call = recallFrom({ words: ['mary'] }, records([MARY_JANE], [held]), NOW);
    expect(call).toMatchObject({ state: 'done', name: 'Mary-Jane' });
  });

  it('on: one number under two names is one callee, not a which', () => {
    on();
    // Read in this order: a held call named Sam with no number, the call to Sam's number, then
    // the same number saved as Dad. The number joins Dad to Sam.
    const heldSam = {
      kind: 'on_behalf',
      status: 'failed',
      placedAt: iso(NOW - 40 * HOUR),
      request: { contactQuery: 'Sam' },
    };
    const asDad = result('Dad', SAM, NOW - 4 * HOUR);
    const call = recallFrom({ words: ['dad', 'sam'] }, records([DAD_CALL, asDad], [heldSam]), NOW);
    expect(call).toMatchObject({ state: 'done', name: 'Dad' });
  });

  it('on: no word match is still no call', () => {
    on();
    expect(recallFrom({ words: ['lee'] }, records([MARY_JANE]), NOW)).toBeUndefined();
  });
});
