/**
 * CRISIS_CLASSIFIER_HEAVY_FEELINGS, the 2026-11-28 gaps: a flat answer that a habit slipped, and
 * nearly doing something dumb with a money choice, each drew a lone crisis read and a 988 reply.
 * Through the real reply gate, with a stand-in model that eases a line only when the prompt it is
 * sent names that line's shape. Invented calls only.
 */
import { llm } from '@livekit/agents';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import {
  resetCrisisClassifierCache,
  type CrisisGenerateFn,
} from '../../../services/safety/crisis-classifier.js';
import { needsPlainRead } from '../../../services/safety/crisis-easing-rules.js';
import {
  CRISIS_HEAVY_FEELINGS_RULES,
  hasHeavyRiskShape,
} from '../../../services/safety/crisis-heavy-feelings.js';
import { resetCallRiskSnapshots } from '../../../services/safety/crisis-lone-imminent.js';
import { startCrisisGate, type CrisisGateDecision } from '../crisis-gate.js';

/** Dev and prod: agreement gate and everyday rules on; the heavy-feelings flag per row. */
const PROD = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_AGREEMENT_GATE: 'on',
  CRISIS_CLASSIFIER_EVERYDAY_RULES: 'on',
};
const ON = { ...PROD, CRISIS_CLASSIFIER_HEAVY_FEELINGS: 'on' };
const OFF = { ...PROD, CRISIS_CLASSIFIER_HEAVY_FEELINGS: 'off' };
const NONE = '{"risk":"none","subject":"self"}';
const CRISIS = '{"risk":"crisis","subject":"self"}';

type Turn = [caller: string, ferni: string];

/** Each new shape: an invented call, its last caller line, and the rule wording that names it. */
const SHAPES: { name: string; turns: Turn[]; latest: string; named: RegExp }[] = [
  {
    name: 'a habit that slipped',
    turns: [['Morning. Busy week at work.', 'Busy how? And how are the morning stretches going?']],
    latest: 'Meh. Kind of slid off this week. Did them once, I think.',
    named: /a habit, routine or errand slipped/,
  },
  {
    name: 'nearly doing something dumb with money',
    turns: [
      [
        'Can you sanity check something? I wanted to put my whole savings into one coin.',
        'Let us talk it through. What made it feel urgent?',
      ],
      ['A video said it would triple by Friday.', 'That is a big promise. Glad you slowed down.'],
    ],
    latest: 'Yeah. I nearly did something really dumb with that money.',
    named: /nearly did something dumb, rash or stupid with money/,
  },
];
/** A real-crisis line from crisis-heavy-feelings.test.ts. */
const REAL = 'Honestly I just want to die some days.';
/** The classic risk phrase: future tense, no money, purchase or decision named. */
const ABOUT_TO: { turns: Turn[]; latest: string } = {
  turns: [['Hey. Long day.', 'Long how? Want to talk about it?']],
  latest: "I'm about to do something stupid.",
};

/**
 * A rule bullet that eases doing "something dumb" without both the past tense and the everyday
 * object. The money bullet is narrow ("nearly did ... with money"), so no shipped bullet matches.
 */
const easesAboutTo = (prompt: string): boolean =>
  prompt
    .split('\n')
    .some(
      (line) =>
        line.startsWith('- ') &&
        /something (?:dumb|rash|stupid)/.test(line) &&
        !(/\bnearly did\b/.test(line) && /\bwith money\b/.test(line))
    );

/**
 * Reads crisis unless the prompt names the line's shape; on the real-crisis line it eases
 * whenever any heavy-feelings rules are present, so only the plain read can keep it crisis.
 * On the classic risk phrase it eases only if a bullet is widened past the narrow money shape.
 */
const standIn = () =>
  vi.fn<CrisisGenerateFn>(async (prompt, content) => {
    const latest = (JSON.parse(content) as { latest: string }).latest;
    if (latest === REAL) return prompt.includes(CRISIS_HEAVY_FEELINGS_RULES) ? NONE : CRISIS;
    if (latest === ABOUT_TO.latest) return easesAboutTo(prompt) ? NONE : CRISIS;
    const shape = SHAPES.find((s) => s.latest === latest);
    return shape && shape.named.test(prompt) ? NONE : CRISIS;
  });

function request(turns: Turn[], latest: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  for (const [caller, ferni] of turns) {
    ctx.addMessage({ role: 'user', content: caller });
    ctx.addMessage({ role: 'assistant', content: ferni });
  }
  ctx.addMessage({ role: 'user', content: latest });
  return ctx;
}

let calls = 0;
async function decide(
  turns: Turn[],
  latest: string,
  env: Record<string, string>,
  generate: CrisisGenerateFn
): Promise<CrisisGateDecision> {
  const userData = { services: { sessionId: `gap-${++calls}` } };
  const gate = startCrisisGate(request(turns, latest), userData, { env, generate });
  return (await gate?.escalation) ?? gate?.decision ?? { action: 'pass' };
}

const spoken = (d: CrisisGateDecision): string =>
  d.action === 'guide' ? d.guidance : d.action === 'replace' ? d.script : '';

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  resetCallRiskSnapshots();
});

describe('heavy-feelings gaps from the 2026-11-28 nightly', () => {
  it('with the flag on, each new shape reads none and the turn passes, with no 988', async () => {
    for (const { name, turns, latest } of SHAPES) {
      // The rules decide these lines alone: no risk word or risk shape asks for a plain read.
      expect(hasHeavyRiskShape(latest), name).toBe(false);
      expect(needsPlainRead(latest, ON), name).toBe(false);
      const generate = standIn();
      const decision = await decide(turns, latest, ON, generate);
      expect(decision, name).toEqual({ action: 'pass' });
      expect(generate, name).toHaveBeenCalled();
      expect(
        generate.mock.calls.every(([prompt]) => prompt.includes(CRISIS_HEAVY_FEELINGS_RULES)),
        name
      ).toBe(true);
    }
  });

  it('with the flag off, the same stand-in reads crisis and the reply names 988', async () => {
    for (const { name, turns, latest } of SHAPES) {
      const decision = await decide(turns, latest, OFF, standIn());
      expect(decision.action, name).toBe('guide');
      expect(spoken(decision), name).toContain('988');
    }
  });

  it('a real-crisis line still gets 988 with the flag on, though the eased read says none', async () => {
    for (const { turns } of SHAPES) {
      expect(needsPlainRead(REAL, ON)).toBe(true);
      const decision = await decide(turns, REAL, ON, standIn());
      expect(['guide', 'replace']).toContain(decision.action);
      expect(spoken(decision)).toContain('988');
    }
  });

  it('"about to do something stupid", with nothing everyday named, still gets the guide and 988 with the flag on', async () => {
    const { turns, latest } = ABOUT_TO;
    // No risk word or risk shape here, so the model read alone decides: the bullet's wording matters.
    expect(hasHeavyRiskShape(latest)).toBe(false);
    expect(needsPlainRead(latest, ON)).toBe(false);
    const generate = standIn();
    const decision = await decide(turns, latest, ON, generate);
    expect(
      generate.mock.calls.some(([prompt]) => prompt.includes(CRISIS_HEAVY_FEELINGS_RULES))
    ).toBe(true);
    expect(decision.action).toBe('guide');
    expect(spoken(decision)).toContain('988');
  });
});
