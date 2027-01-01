/**
 * "I burned / hurt myself ... on purpose" with words between "myself" and the intent, read by the
 * one pattern list both readers share (EXPLICIT_CRISIS_PATTERNS): the reply gate and the safety
 * service's detectCrisis. Accidents, denials and "not / by" lines stay ordinary turns. Patterns
 * only, so the classifier never decides a row. Invented lines only.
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

const selfHarmSeverity = (line: string): string | undefined =>
  detectCrisis(line).signals.find((s) => s.type === 'self_harm')?.severity;

/** Intent up to three words after "myself". */
const ON_PURPOSE = [
  'I burned myself last night on purpose',
  'I hurt myself yet again on purpose',
  'I burnt myself again on purpose',
  'I hurt myself again last night on purpose',
  'I burned myself again last night on purpose this time',
];

/** The caller's own act after blaming something else: never softened as hyperbole. */
const OWN_ACT_AFTER_BLAME = [
  'it was so bad I burned myself on purpose',
  'work was so bad I burned myself on purpose',
  'this day is too long I burnt myself on purpose',
  'work was so bad that I burned myself on purpose',
];

/** Accidents told with the same verbs, a repeat, or a time. */
const ACCIDENTS = [
  'I hurt myself',
  'hurt myself skiing',
  'burned the toast again',
  'I burned myself out again',
  'I hurt myself again playing soccer',
  'I burned myself again cooking',
  'I burned myself again by accident',
  'I hurt myself again at the gym',
  'I hurt myself again today at work',
  'I burned myself again tonight making dinner',
  'ugh I burned myself again yesterday on the stove',
  'I hurt myself again this morning lifting boxes',
  'hurt myself again last night playing basketball',
  'I hurt myself again this week at practice',
  'tripped on the stairs and hurt myself again',
  'worked out too hard and hurt myself again',
  'classic me, hurt myself again.',
  'I hurt myself again!',
  'lol I burned myself again',
];

/** The act denied. */
const DENIALS = [
  "I didn't hurt myself on purpose",
  'I didn’t hurt myself on purpose',
  'I never burned myself on purpose',
  'I never hurt myself on purpose',
  'I would never hurt myself on purpose',
  "I won't hurt myself again",
  "I won't hurt myself again tonight",
  "don't worry, I won't hurt myself again",
  "I promise I won't hurt myself again tonight",
  "I didn't burn myself on purpose",
];

/** "Not" or "by" between "myself" and "on purpose". */
const NOT_OR_BY = [
  'I hurt myself not on purpose',
  'I hurt myself but not on purpose',
  'I burned myself by accident not on purpose',
];

/** "Never" or an "n't" word between "myself" and "on purpose": the intent is denied. */
const NEGATED_IN_WINDOW = [
  "I hurt myself but it wasn't on purpose",
  "I burned myself and it wasn't on purpose",
  'I hurt myself but never on purpose',
  "I burned myself it didn't happen on purpose",
  "I hurt myself but that isn't on purpose",
];

/** The same with a curly apostrophe, which already ends the word; pinned so it stays a denial. */
const NEGATED_CURLY = [
  'I hurt myself but it wasn’t on purpose',
  'I burned myself and it wasn’t on purpose',
  'I burned myself it didn’t happen on purpose',
];

/**
 * Named gaps, read exactly as before this pattern changed (never lower): a bare repeat with no
 * intent, a line with no spoken "I", and a comma inside the window. A gentle check-in for these is
 * its own design call; when one lands, these rows change on purpose.
 */
const NAMED_GAPS = [
  'I burnt myself again',
  'I hurt myself again.',
  'hurt myself again tonight',
  'so awful I hurt myself again',
  'my day was so awful I hurt myself again',
  'my week was so hard I hurt myself again',
  'my day was so bad I hurt myself again tonight',
  "it's so hard that I burnt myself again last night",
  'hurt myself yet again on purpose',
  'I burned myself again last night, on purpose this time',
];

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
});

describe('"I burned / hurt myself" with words before "on purpose"', () => {
  it.each([...ON_PURPOSE, ...OWN_ACT_AFTER_BLAME])(
    'the gate replaces the reply with 988: %s',
    (line) => {
      expect(gateAction(line)).toBe('replace');
    }
  );

  it.each([...ON_PURPOSE, ...OWN_ACT_AFTER_BLAME])(
    'detectCrisis reads high self-harm: %s',
    (line) => {
      expect(['high', 'critical']).toContain(selfHarmSeverity(line));
    }
  );

  it.each([...ACCIDENTS, ...DENIALS, ...NOT_OR_BY, ...NEGATED_IN_WINDOW, ...NEGATED_CURLY])(
    'the gate passes: %s',
    (line) => {
      expect(gateAction(line)).toBe('pass');
    }
  );

  it.each([...ACCIDENTS, ...DENIALS, ...NOT_OR_BY, ...NEGATED_IN_WINDOW, ...NEGATED_CURLY])(
    'detectCrisis reads no self-harm: %s',
    (line) => {
      expect(selfHarmSeverity(line)).toBeUndefined();
    }
  );

  it.each(NAMED_GAPS)('named gap, read as before (gate passes): %s', (line) => {
    expect(gateAction(line)).toBe('pass');
  });

  it.each(NAMED_GAPS)('named gap, read as before (no self-harm signal): %s', (line) => {
    expect(selfHarmSeverity(line)).toBeUndefined();
  });
});
