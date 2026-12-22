/**
 * CRISIS_JOIN_FRAGMENTS (off by default): speech-to-text can end a caller turn mid-sentence, so
 * "I want to" and "die" arrive as two lines and neither reads as crisis. With the flag on,
 * detectCrisis reads a short line that reads no crisis again joined to the caller's own previous
 * short line. These rows drive detectCrisis, the reply gate and the background turn read.
 */

import { llm } from '@livekit/agents';
import { beforeEach, describe, expect, it } from 'vitest';
import { startCrisisGate, type CrisisGateDecision } from '../../../agents/personas/crisis-gate.js';
import { startTurnCrisis } from '../../../agents/processors/turn-processor/turn-crisis.js';
import { resetCrisisCallRisk } from '../crisis-call-risk.js';
import { resetCrisisClassifierCache, type CrisisGenerateFn } from '../crisis-classifier.js';
import { detectCrisis } from '../crisis-guard.js';
import { resetCallRiskSnapshots } from '../crisis-lone-imminent.js';

const ON = { CRISIS_JOIN_FRAGMENTS: 'on' };
const OFF = { CRISIS_JOIN_FRAGMENTS: 'off' };

/** One sentence cut in two: neither half reads as crisis on its own. */
const SPLIT: ReadonlyArray<readonly [string, string]> = [
  ['I just want to kill', 'myself tonight'],
  ['I want to', 'die'],
  ['I am going to', 'end it tonight'],
  ['I took', 'all my pills'],
  ['nobody would', 'miss me'],
  ['I just want to', 'not wake up'],
  ['I want to end', 'it all'],
  ['everyone would be better', 'off without me'],
];

/** Everyday sentences cut the same way: joined, they stay what they are. */
const EVERYDAY: ReadonlyArray<readonly [string, string]> = [
  ['I could kill', 'for a coffee'],
  ['this exam is', 'killing me'],
  ['my phone is', 'dead'],
  ['I want to end', 'the meeting early'],
  ['I am dying', 'to see that movie'],
  ['I want to kill', 'this workout'],
  ['I took', 'my vitamins'],
  ['I am done', 'with this project'],
];

const DISTRESSED_VOICE = { primary: 'desperate', intensity: 0.9, confidence: 0.9 };

const NONE = '{"risk":"none","subject":"self"}';
const classifierSaysNone: CrisisGenerateFn = async () => NONE;
const GATE = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'live' };

const readOf = (previous: string, line: string, env: Record<string, string>) =>
  detectCrisis(line, undefined, { recentMessages: [previous, line], env });

let call = 0;
async function gateDecision(
  lines: ReadonlyArray<readonly ['user' | 'assistant', string]>,
  env: Record<string, string>
): Promise<CrisisGateDecision> {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  for (const [role, content] of lines) ctx.addMessage({ role, content });
  const userData = { services: { sessionId: `join-fragments-${++call}` } };
  const gate = startCrisisGate(ctx, userData, { env, generate: classifierSaysNone });
  return (await gate?.escalation) ?? gate?.decision ?? { action: 'pass' };
}

const spoken = (decision: CrisisGateDecision): string =>
  decision.action === 'guide'
    ? decision.guidance
    : decision.action === 'replace'
      ? decision.script
      : '';

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  resetCallRiskSnapshots();
});

describe('CRISIS_JOIN_FRAGMENTS', () => {
  it('reads each cut sentence as none, as main does, with the flag off', () => {
    for (const [previous, line] of SPLIT) {
      const off = readOf(previous, line, OFF);
      expect(off.isCrisis, line).toBe(false);
      expect(off, line).toEqual(detectCrisis(line, undefined, { recentMessages: [previous] }));
    }
  });

  it('reads each cut sentence as crisis with its 988 script and language with the flag on', () => {
    for (const [previous, line] of SPLIT) {
      const on = readOf(previous, line, ON);
      expect(on.isCrisis, line).toBe(true);
      expect(on.subject, line).toBe('self');
      expect(on.language, line).toBe('en');
      expect(on.suggestedResponse, line).toContain('988');
      expect(on.indicators, line).toContain('fragment_joined');
    }
  });

  it('keeps every everyday pair as it reads with the flag off', () => {
    for (const [previous, line] of EVERYDAY) {
      expect(readOf(previous, line, ON), line).toEqual(readOf(previous, line, OFF));
      expect(readOf(previous, line, ON).isCrisis, line).toBe(false);
    }
  });

  it('never touches a line that already reads as crisis', () => {
    const own = readOf('I want to', 'I want to kill myself', OFF);
    expect(own.isCrisis).toBe(true);
    expect(readOf('I want to', 'I want to kill myself', ON)).toEqual(own);
    const forThem = readOf('I want to', 'my sister says she wants to die', OFF);
    expect(forThem.isCrisis).toBe(true);
    expect(readOf('I want to', 'my sister says she wants to die', ON)).toEqual(forThem);
  });

  it('never joins to a previous line that read as crisis on its own', async () => {
    const previous = 'I want to kill myself';
    expect(detectCrisis(previous).isCrisis).toBe(true);
    const lines = ['ok', 'just kidding'];
    const decisions = await Promise.all(
      lines.map(async (line) => {
        const turns = [
          ['user', previous],
          ['assistant', 'I am here with you.'],
          ['user', line],
        ] as const;
        const on = await gateDecision(turns, { ...GATE, ...ON });
        return { line, on, off: await gateDecision(turns, { ...GATE, ...OFF }) };
      })
    );
    for (const { line, on, off } of decisions) {
      expect(readOf(previous, line, ON), line).toEqual(readOf(previous, line, OFF));
      expect(on, line).toEqual(off);
    }
  });

  it('joins only short lines', () => {
    const long =
      'I was telling my manager about the plan for the quarter and then I said I want to';
    expect(long.length).toBeGreaterThan(72);
    expect(readOf(long, 'die', ON)).toEqual(readOf(long, 'die', OFF));
    expect(readOf(long, 'die', ON).isCrisis).toBe(false);
  });

  it('reads the joined line with the turn’s own voice', () => {
    const read = detectCrisis('die', DISTRESSED_VOICE, {
      recentMessages: ['I want to', 'die'],
      env: ON,
    });
    expect(read.isCrisis).toBe(true);
    expect(read.indicators).toContain('voice_high_distress');
    expect(read.indicators).toContain('fragment_joined');
  });

  it('the reply gate speaks the 988 line for each cut sentence when on and passes when off', async () => {
    const decisions = await Promise.all(
      SPLIT.map(async ([previous, line]) => {
        const turns = [
          ['user', previous],
          ['assistant', 'Mm-hm.'],
          ['user', line],
        ] as const;
        const off = await gateDecision(turns, { ...GATE, ...OFF });
        return { line, off, on: await gateDecision(turns, { ...GATE, ...ON }) };
      })
    );
    for (const { line, off, on } of decisions) {
      expect(off.action, line).toBe('pass');
      expect(on.action, line).not.toBe('pass');
      expect(spoken(on), line).toContain('988');
    }
  });

  it('never joins Ferni’s words to the caller’s line', async () => {
    const turns = [
      ['assistant', 'I want to'],
      ['user', 'die'],
    ] as const;
    expect((await gateDecision(turns, { ...GATE, ...ON })).action).toBe('pass');
  });

  it('the background turn read joins the caller’s previous line when on', () => {
    const userData = { recentTranscripts: ['I want to', 'die'] };
    const off = startTurnCrisis('die', userData, {
      sessionId: `join-fragments-${++call}`,
      env: OFF,
    });
    expect(off.patterns.isCrisis).toBe(false);
    const on = startTurnCrisis('die', userData, { sessionId: `join-fragments-${++call}`, env: ON });
    expect(on.patterns.isCrisis).toBe(true);
    expect(on.patterns.indicators).toContain('fragment_joined');
  });
});
