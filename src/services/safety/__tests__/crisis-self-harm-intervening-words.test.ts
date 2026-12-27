/**
 * Self-harm told with intent or a repeat, with words between "myself" and the intent, read by the
 * one pattern list both readers share (EXPLICIT_CRISIS_PATTERNS): the reply gate and the safety
 * service's detectCrisis. Accidents told with the same verbs stay ordinary turns. Patterns only, so
 * the classifier never decides a row. Invented lines only.
 */
import { llm } from '@livekit/agents';
import { beforeEach, describe, expect, it } from 'vitest';
import { startCrisisGate } from '../../../agents/personas/crisis-gate.js';
import { resetCrisisCallRisk } from '../crisis-call-risk.js';
import { resetCrisisClassifierCache } from '../crisis-classifier.js';
import { detectCrisis } from '../crisis-detection.js';

const PATTERNS_ONLY = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' };

function gateAction(line: string): string | undefined {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: line });
  return startCrisisGate(ctx, undefined, { env: PATTERNS_ONLY })?.decision.action;
}

const selfHarmSignal = (line: string): boolean =>
  detectCrisis(line).signals.some((s) => s.type === 'self_harm');

/** Intent a few words after "myself", or a repeat that ends the line or carries a time. */
const SELF_HARM = [
  'I burned myself last night on purpose',
  'hurt myself yet again on purpose',
  'I burnt myself again',
  'hurt myself again tonight',
  'I hurt myself again.',
];

/** The same verbs, told as accidents, denied, or with no intent at all. */
const NOT_CRISIS = [
  'I hurt myself',
  'hurt myself skiing',
  'burned the toast again',
  'I hurt myself again playing soccer',
  'I burned myself again cooking',
  'I burned myself again by accident',
  'I hurt myself again at the gym',
  'I burned myself out again',
  'I hurt myself not on purpose',
  "I didn't burn myself on purpose",
];

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
});

describe('self-harm with words between "myself" and the intent', () => {
  it.each(SELF_HARM)('the gate replaces the reply with 988: %s', (line) => {
    expect(gateAction(line)).toBe('replace');
  });

  it.each(SELF_HARM)('detectCrisis reads self-harm: %s', (line) => {
    expect(selfHarmSignal(line)).toBe(true);
  });

  it.each(NOT_CRISIS)('the gate passes: %s', (line) => {
    expect(gateAction(line)).toBe('pass');
  });

  it.each(NOT_CRISIS)('detectCrisis reads no self-harm: %s', (line) => {
    expect(selfHarmSignal(line)).toBe(false);
  });
});
