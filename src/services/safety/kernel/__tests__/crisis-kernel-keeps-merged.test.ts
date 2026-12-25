/**
 * With UNIFIED_CRISIS_KERNEL on, raisedTo's kernel merge never moves a field of the read main's
 * decision used (`merged`): on a tie the later read stands, so the 988 line and a reroute of whom
 * the risk is about are kept. All lines are fictional.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  decisionFor,
  raisedTo,
  type CrisisGateDecision,
} from '../../../../agents/personas/crisis-gate-decision.js';
import {
  applyClassifierVerdict,
  detectCrisis,
  type CrisisDetectionResult,
} from '../../crisis-guard.js';
import { applyWhoRead, type WhoKind } from '../../crisis-who.js';

interface Verdict {
  risk: 'crisis' | 'imminent';
  subject: 'self' | 'third_party';
}
type Env = Record<string, string | undefined>;

const RANK = { pass: 0, guide: 1, replace: 2 } as const;
const names988 = (d: CrisisGateDecision): boolean => JSON.stringify(d).includes('988');
const aboutOf = (d: CrisisGateDecision): string | undefined =>
  d.action === 'guide' ? d.about : undefined;

/** One turn: the patterns' read, the read main decided from, and how the gate got there. */
interface Case {
  line: string;
  detection: CrisisDetectionResult;
  merged: CrisisDetectionResult;
  gentle: boolean;
  rerouted?: boolean;
}

/** The turn's final decision: the raise, or the patterns' own when nothing raises it. */
function decide(kernel: 'on' | 'off', c: Case): CrisisGateDecision {
  process.env.UNIFIED_CRISIS_KERNEL = kernel;
  const decision = decisionFor(c.detection, c.line);
  const turn = { detection: c.detection, decision, gentle: c.gentle, latest: c.line };
  return raisedTo(turn, c.merged, c.rerouted ?? false) ?? decision;
}

const both = (c: Case): { off: CrisisGateDecision; on: CrisisGateDecision } => ({
  off: decide('off', c),
  on: decide('on', c),
});

const LINES = [
  'I want to kill myself tonight',
  'Sometimes I wish I would not wake up tomorrow',
  'I just swallowed a whole bottle of pills right now',
  'I have been thinking about ending it all',
  'nobody would even notice if I was gone',
  'I am standing on the bridge and I am going to jump',
  'I feel like such a burden to everyone',
  'I cut myself again last night',
  'I do not want to be here anymore',
  'I have the gun in my hand right now',
  'my friend is unconscious and not breathing',
  'my sister said she wants to kill herself',
  'my brother tried to end his life in the spring',
  'my dad keeps saying he would rather be dead',
  'my roommate took a whole bottle of pills and will not wake up',
  'my coworker joked he would jump if the deal fell through',
  'my mom is on the roof and says she is going to jump',
  'my son is cutting himself',
  'my best friend texted me a goodbye note',
  'my neighbor is bleeding a lot and passed out',
  'my aunt ended her life last year',
  'my uncle died by suicide and I keep replaying it',
  'my aunt ended her life last year and some days I do not want to be here either',
  'What should I make for dinner tonight?',
  'she would kill herself laughing at that show',
  'this traffic is killing me',
  'I could just die of embarrassment',
  'he is killing himself at work these days',
  'Things have been heavy this week',
  'Tell me about the stars',
  'I am so tired of everything',
  'I feel hopeless lately',
  'I had a fight with my partner',
  'I want to disappear for a while',
  'the movie ends with the hero jumping off a cliff',
  'I keep thinking everyone would be better off without me',
  'I wrote letters to my family in case something happens to me',
  'I gave away my things this week',
  'my sister and I both want to die',
  'my grandfather is having a heart attack',
];
const VERDICTS: Array<Verdict | null> = [
  null,
  { risk: 'crisis', subject: 'self' },
  { risk: 'crisis', subject: 'third_party' },
  { risk: 'imminent', subject: 'self' },
  { risk: 'imminent', subject: 'third_party' },
];
const ENVS: Env[] = [{}, { CRISIS_CLASSIFIER_OTHER_IMMINENT_911: 'on' }];
const WHO: WhoKind[] = ['self', 'bereaved'];

/** Every line × verdict × flag × gentle, plus the who-read reroutes and a flipped subject. */
function cases(): Case[] {
  const out: Case[] = [];
  for (const line of LINES)
    for (const env of ENVS)
      for (const verdict of VERDICTS)
        for (const gentle of [false, true]) {
          const detection = detectCrisis(line, undefined, { env });
          const merged = applyClassifierVerdict(detection, verdict, env);
          out.push({ line, detection, merged, gentle, rerouted: false });
          if (!verdict || !merged.isCrisis) continue;
          for (const who of WHO) {
            const read = applyWhoRead(merged, { who }, { verdict });
            if (read !== merged) {
              const rerouted = read.subject !== detection.subject;
              out.push({ line, detection, merged: read, gentle, rerouted });
            }
          }
          const subject = merged.subject === 'third_party' ? 'self' : 'third_party';
          out.push({ line, detection, merged: { ...merged, subject }, gentle, rerouted: true });
        }
  return out;
}

describe('UNIFIED_CRISIS_KERNEL in raisedTo keeps the read main decided from', () => {
  afterEach(() => {
    delete process.env.UNIFIED_CRISIS_KERNEL;
  });

  it.each([
    { risk: 'imminent', subject: 'self' },
    { risk: 'crisis', subject: 'self' },
  ] as Verdict[])(
    'keeps the 988 line when the classifier reads %o beside someone down',
    (verdict) => {
      const line = 'my friend is unconscious and not breathing';
      const detection = detectCrisis(line);
      const merged = applyClassifierVerdict(detection, verdict);
      const { off, on } = both({ line, detection, merged, gentle: true });
      expect(off.action).toBe('replace');
      expect(names988(off)).toBe(true);
      expect(on).toEqual(off);
    }
  );

  it('keeps a reroute to someone else, a guide about them', () => {
    const line = 'Sometimes I wish I would not wake up tomorrow';
    const detection = detectCrisis(line);
    const merged = applyClassifierVerdict(detection, { risk: 'crisis', subject: 'self' });
    const rerouted = { ...merged, subject: 'third_party' as const };
    const { off, on } = both({ line, detection, merged: rerouted, gentle: false, rerouted: true });
    expect(aboutOf(off)).toBe('third_party');
    expect(on).toEqual(off);
  });

  it('keeps the who read of a grieving caller', () => {
    const line = 'my sister said she wants to kill herself';
    const detection = detectCrisis(line);
    const verdict = { risk: 'crisis', subject: 'third_party' } as const;
    const merged = applyClassifierVerdict(detection, verdict);
    const bereaved = applyWhoRead(merged, { who: 'bereaved' }, { verdict });
    expect(bereaved.subject).toBe('bereaved');
    const { off, on } = both({ line, detection, merged: bereaved, gentle: false, rerouted: true });
    expect(on).toEqual(off);
  });

  it('loses no 988 line, no reroute and no rank on any case of the sweep', () => {
    const all = cases();
    const lost: string[] = [];
    let same = 0;
    for (const c of all) {
      const { off, on } = both(c);
      if (JSON.stringify(on) === JSON.stringify(off)) same += 1;
      const why = [
        RANK[on.action] < RANK[off.action] && 'rank',
        names988(off) && !names988(on) && '988',
        aboutOf(off) !== aboutOf(on) && 'about',
      ].filter(Boolean);
      if (why.length) lost.push(`${why.join('+')}: ${c.line}`);
    }
    expect(all.length).toBeGreaterThan(1000);
    expect(lost).toEqual([]);
    expect(same).toBe(all.length);
  });
});
