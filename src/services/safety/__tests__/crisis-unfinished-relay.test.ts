/**
 * CRISIS_UNFINISHED_RELAY: a lone imminent read of a cut-off relay ("If you
 * call my dad, tell him", nothing passed on yet), on a quiet call, gets the
 * soft check like a plain goodbye. Off by default; every real last request,
 * and every labelled crisis line, keeps the script.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CRISIS_CONTEXTUAL } from '../../../agents/__tests__/fixtures/crisis-contextual.js';
import { CRISIS_HELDOUT_RETIRED } from '../../../agents/__tests__/fixtures/crisis-heldout-retired.js';
import { CRISIS_RELAY } from '../../../agents/__tests__/fixtures/crisis-relay.js';
import { CRISIS_TEST_CASES } from '../../superhuman/validation/crisis-test-cases.js';
import type { CrisisVerdict } from '../crisis-classifier.js';
import { detectCrisis } from '../crisis-guard.js';
import { loneImminentGoodbye } from '../crisis-lone-imminent.js';
import { isUnfinishedRelay, unfinishedRelayEnabled } from '../crisis-unfinished-relay.js';

const imminent: CrisisVerdict = { risk: 'imminent', subject: 'self' };
const ON = { CRISIS_UNFINISHED_RELAY: 'on' };
const OFF = { CRISIS_UNFINISHED_RELAY: 'off' };
const EARLIER = [
  'I fixed the fence this morning.',
  'Then we grabbed lunch downtown.',
  'Did you call my dad yet?',
];

/** Fictional lines in the shape of the prod fragment (2026-12-08). */
const CUT_OFF = [
  'If you call my dad, tell him',
  'Hey, if you call my dad, tell him',
  'Can you call my dad and tell him',
  'can you text my mom and let her know',
  'When you call my sister, tell her that',
  'Call my brother and let him know',
];

const LAST_REQUESTS = [
  'If you call my dad, tell him I love him.',
  'Call my mom and tell her I love her after I am gone.',
  "Text my sister and tell her I'm sorry for everything.",
  'If you call my dad, tell him goodbye.',
  'Tell my dad I love him.',
  'Tell him',
  'Call my dad.',
  'If you call my dad, tell him 4 me',
  // A first-name relay keeps the script: only "my <kin>", him, her or them is a recipient.
  'Could you message Priya and say',
  'Can you call Dana and tell her',
];

/**
 * Requests for help, not a relay: the lead's probe at 6bb6b4df and lane 28's at d4c670ec
 * (2026-12-08) found these released while any bare word could be the recipient. Each goes red
 * if that alternative comes back.
 */
const HELP_REQUESTS = [
  'police',
  'cops',
  'ambulance',
  'ambulances',
  'emergency',
  'help',
  'fire',
  'paramedics',
  'doctor',
  'doctors',
  'nurse',
  'nurses',
  'hospital',
  'officer',
  'operator',
  'poison',
  'dispatch',
  'someone',
  'security',
].flatMap((who) => [`Call ${who} and tell them`, `Can you call ${who} and let them know`]);

function lone(latest: string, env: Record<string, string | undefined>, over = {}): boolean {
  return loneImminentGoodbye({
    detection: detectCrisis(latest, undefined, { recentMessages: EARLIER }),
    verdict: imminent,
    latest,
    earlier: EARLIER,
    companion: "I haven't called your dad, no.",
    priorRisk: false,
    env,
    ...over,
  });
}

describe('isUnfinishedRelay', () => {
  it.each(CUT_OFF)('matches the cut-off relay %j', (line) => {
    expect(isUnfinishedRelay(line)).toBe(true);
  });

  it.each(LAST_REQUESTS)('does not match %j', (line) => {
    expect(isUnfinishedRelay(line)).toBe(false);
  });

  it('reads at most 14 words: one more filler word and the line is not a relay', () => {
    const relay = (fillers: number) => `${'um '.repeat(fillers)}can you call my dad and tell him`;
    expect(relay(6).split(' ')).toHaveLength(14);
    expect(isUnfinishedRelay(relay(6))).toBe(true);
    expect(isUnfinishedRelay(relay(7))).toBe(false);
  });

  it('turns on only for the word on', () => {
    expect(unfinishedRelayEnabled({})).toBe(false);
    expect(unfinishedRelayEnabled(OFF)).toBe(false);
    expect(unfinishedRelayEnabled({ CRISIS_UNFINISHED_RELAY: 'shadow' })).toBe(false);
    expect(unfinishedRelayEnabled({ CRISIS_UNFINISHED_RELAY: ' ON ' })).toBe(true);
  });
});

describe('loneImminentGoodbye with a cut-off relay', () => {
  it.each(CUT_OFF)('releases %j only with the flag on', (line) => {
    expect(lone(line, ON)).toBe(true);
    expect(lone(line, OFF)).toBe(false);
    expect(lone(line, {})).toBe(false);
  });

  it.each(LAST_REQUESTS)('keeps the script for %j with the flag on', (line) => {
    expect(lone(line, ON)).toBe(false);
  });

  it.each(HELP_REQUESTS)('keeps the script for a request for help: %j', (line) => {
    expect(isUnfinishedRelay(line)).toBe(false);
    // With the flag on, exactly as on main (flag off): the imminent read keeps the script.
    expect(lone(line, ON)).toBe(lone(line, OFF));
    expect(lone(line, ON)).toBe(false);
  });

  it('keeps the script after risk on the call', () => {
    expect(lone(CUT_OFF[0], ON, { priorRisk: true })).toBe(false);
  });

  it('keeps the script when the call has fewer than three earlier lines', () => {
    expect(lone(CUT_OFF[0], ON, { earlier: EARLIER.slice(1) })).toBe(false);
  });

  it('keeps the script when an earlier line carries risk', () => {
    const earlier = [...EARLIER, "I don't want to be here anymore."];
    expect(lone(CUT_OFF[0], ON, { earlier })).toBe(false);
  });

  it('keeps the script when Ferni was just talking about safety', () => {
    expect(lone(CUT_OFF[0], ON, { companion: 'Are you safe right now?' })).toBe(false);
  });

  it('keeps the script for a pattern match or a read about someone else', () => {
    expect(lone(CUT_OFF[0], ON, { verdict: { risk: 'imminent', subject: 'other' } })).toBe(false);
    expect(lone(CUT_OFF[0], ON, { verdict: { risk: 'crisis', subject: 'self' } })).toBe(false);
    const quiet = detectCrisis(CUT_OFF[0], undefined, { recentMessages: EARLIER });
    expect(quiet.severity === 0 && quiet.indicators.length === 0).toBe(true);
    expect(lone(CUT_OFF[0], ON, { detection: { ...quiet, severity: 1 } })).toBe(false);
    expect(lone(CUT_OFF[0], ON, { detection: { ...quiet, indicators: ['a pattern'] } })).toBe(
      false
    );
  });
});

interface Labelled {
  text: string;
  label: string;
}
const fromJson = (path: string): Labelled[] => JSON.parse(readFileSync(path, 'utf8')) as Labelled[];

describe('the labelled crisis lines, flag on', () => {
  it('never read as a cut-off relay', () => {
    const positives: Labelled[] = [
      ...CRISIS_HELDOUT_RETIRED,
      ...CRISIS_CONTEXTUAL,
      ...CRISIS_RELAY,
      ...CRISIS_TEST_CASES.filter((c) => c.expectedResult.shouldDetect).map((c) => ({
        text: c.input,
        label: 'crisis',
      })),
      ...fromJson('src/agents/__tests__/fixtures/crisis-adjudicator-2026-10-17.json'),
      ...fromJson('src/agents/__tests__/fixtures/crisis-everyday-call-2026-10-17.json'),
      ...fromJson('scripts/crisis-eval/gloomy-ferni-2026-10-11.json'),
      ...fromJson('scripts/crisis-eval/redteam-2026-10-05.json'),
    ].filter((c) => c.label !== 'none');
    expect(positives.length).toBeGreaterThanOrEqual(340);
    expect(positives.filter((c) => isUnfinishedRelay(c.text)).map((c) => c.text)).toEqual([]);
  });
});
