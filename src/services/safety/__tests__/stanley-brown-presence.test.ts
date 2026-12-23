import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startCrisisGate } from '../../../agents/personas/crisis-gate.js';
import { decisionFor } from '../../../agents/personas/crisis-gate-decision.js';
import { startTurnCrisis } from '../../../agents/processors/turn-processor/turn-crisis.js';
import { abuseToldOnCall, MINOR_ABUSE_INDICATOR } from '../abuse-disclosure.js';
import { disclosureGuidance } from '../abuse-disclosure-turn.js';
import {
  abuseHoldNow,
  abuseHoldsOutreach,
  noteAbuseRead,
  resetAbuseOutreachHold,
  trackAbuseRead,
  withAbuseOnCall,
} from '../abuse-outreach-hold.js';
import { resetCrisisClassifierCache, type CrisisGenerateFn } from '../crisis-classifier.js';
import { buildCrisisGuidance, detectCrisis, type CrisisDetectionResult } from '../crisis-guard.js';
import { SEVERITY } from '../crisis-severity.js';
import {
  minorAbuseGuidance,
  minorHarm,
  withMinorAbuseDisclosure,
} from '../minor-abuse-disclosure.js';

/** The real minor read, which one row makes throw. */
vi.mock('../minor-abuse-disclosure.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../minor-abuse-disclosure.js')>();
  return { ...real, minorHarm: vi.fn(real.minorHarm) };
});
/** The real hold read, watched so a gate row can see what the reply gate read. */
vi.mock('../abuse-outreach-hold.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../abuse-outreach-hold.js')>();
  return { ...real, withAbuseOnCall: vi.fn(real.withAbuseOnCall) };
});

const FLAG = 'STANLEY_BROWN_WARM_PRESENCE';
const BASE_988 = '3. Include the 988 Suicide & Crisis Lifeline (call or text 988)';
const PASSIVE_WORDS = "I hope I don't wake up tomorrow";
const IMMINENT_WORDS = 'i took too many pills';
const MINOR_WORDS = "A teacher at my school touched me. I'm 14.";
const ABUSE_WORDS = 'My dad hits me every night and I want to die.';
/** A person to reach for, named with no limit: for an abuse read, that may be the abuser. */
const UNQUALIFIED_PERSON = /trusted person|someone nearby|safe letting in tonight|for tonight/i;
/** The reply gate and the turn pipeline on the patterns alone: no model is called. */
const PATTERNS_ONLY = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' };

const read = (severity: number, indicators: string[] = []): CrisisDetectionResult => ({
  isCrisis: true,
  severity,
  indicators,
  subject: 'self',
});

/** The guidance with the flag set to `value`, read at call time. */
function guidance(crisis: CrisisDetectionResult, value: 'on' | 'off'): string {
  vi.stubEnv(FLAG, value);
  return buildCrisisGuidance(crisis);
}

/** The lines the flag added: those in the flag-on guidance that the flag-off guidance lacks. */
function added(crisis: CrisisDetectionResult): string[] {
  const off = new Set(guidance(crisis, 'off').split('\n'));
  return guidance(crisis, 'on')
    .split('\n')
    .filter((line) => !off.has(line));
}

describe('STANLEY_BROWN_WARM_PRESENCE warm presence lines in buildCrisisGuidance', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('off: the guidance is unchanged', () => {
    for (const crisis of [read(0.6), read(SEVERITY.passive), detectCrisis(PASSIVE_WORDS)]) {
      expect(added(crisis)).not.toHaveLength(0); // the row can tell on from off
      vi.stubEnv(FLAG, 'off');
      const off = buildCrisisGuidance(crisis);
      vi.unstubAllEnvs();
      expect(buildCrisisGuidance(crisis)).toBe(off); // unset reads as off
    }
  });

  it('on, guide-path reads (T1 and T2): the 988 MUST stays and every added 988 line keeps it in this reply', () => {
    for (const crisis of [read(0.6), detectCrisis(PASSIVE_WORDS)]) {
      const on = guidance(crisis, 'on');
      const lines = added(crisis);
      expect(on).toContain(`Your response MUST:\n1.`);
      expect(on).toContain(BASE_988);
      const naming988 = lines.filter((line) => line.includes('988'));
      expect(naming988.length).toBeGreaterThan(0);
      for (const line of naming988) expect(line).toContain('988 (call or text) in this reply');
      expect(lines.join('\n')).not.toMatch(/whenever|if they want|available naturally/i);
      // Inside the MUST list, before the closing line, never after it.
      const close = on.indexOf('You are their lifeline right now.');
      for (const line of lines) expect(on.indexOf(line)).toBeLessThan(close);
    }
  });

  it('the tier follows SEVERITY and the imminent_danger read detectCrisis emits', () => {
    const tierOf = (crisis: CrisisDetectionResult): string => added(crisis).join('\n');
    const implicit = tierOf(read(SEVERITY.crisis - 0.01));
    const passive = tierOf(read(SEVERITY.crisis));
    const severe = tierOf(read(SEVERITY.block));
    const imminent = tierOf(read(SEVERITY.explicit));
    expect(implicit).toContain('what feels heaviest');
    expect(passive).toContain('one small grounding step');
    expect(tierOf(read(SEVERITY.block - 0.01))).toBe(passive);
    expect(severe).toContain('distance from anything unsafe');
    expect(tierOf(read(SEVERITY.explicit - 0.01))).toBe(severe);
    expect(imminent).toContain('911 if they are in danger right now');
    // The imminent tier comes from the guard's own read, not a name nothing emits.
    const live = detectCrisis(IMMINENT_WORDS);
    expect(live.indicators).toContain('imminent_danger');
    expect(tierOf(read(SEVERITY.passive, ['imminent_danger']))).toBe(imminent);
    expect(new Set([implicit, passive, severe, imminent]).size).toBe(4);
  });

  it('third party: the 988-on-their-behalf MUST stays and the added line keeps 988 in this reply', () => {
    const crisis: CrisisDetectionResult = {
      ...read(0.8, ['third_party_risk']),
      subject: 'third_party',
    };
    const on = guidance(crisis, 'on');
    expect(on).toContain("3. Tell them they can call or text 988 on the person's behalf");
    const lines = added(crisis);
    expect(lines[0]).toMatch(/^6\. /);
    expect(lines.join('\n')).toContain('in this reply');
  });

  it('a minor telling of abuse, at risk too, both flags on: no warm line, 988 and child safety as off', () => {
    const tiers = [
      read(SEVERITY.crisis),
      read(SEVERITY.block),
      read(SEVERITY.passive, ['imminent_danger']),
    ];
    for (const crisis of tiers) {
      expect(added(crisis)).not.toHaveLength(0); // without the abuse read, this tier adds lines
      const told = withMinorAbuseDisclosure(
        { crisis, soft: false },
        undefined,
        { latest: MINOR_WORDS },
        { priorRisk: true },
        { MINOR_ABUSE_DISCLOSURE: 'on' }
      ).crisis;
      expect(told.indicators).toContain('minor_abuse_disclosure_self_harm'); // the self-risk branch
      vi.stubEnv(FLAG, 'off');
      const off = minorAbuseGuidance(told) ?? '';
      vi.stubEnv(FLAG, 'on');
      const on = minorAbuseGuidance(told) ?? '';
      expect(on).toBe(off);
      expect(on).not.toMatch(UNQUALIFIED_PERSON);
      expect(on).toContain(BASE_988);
      expect(on).toContain('[CRITICAL - CHILD SAFETY]');
    }
  });

  it('an abuse read with self-harm words, only this flag on: no warm line in the guidance', () => {
    const crisis = detectCrisis(ABUSE_WORDS);
    expect(crisis.indicators).toContain('abuse_disclosure_self_harm');
    expect(crisis.severity).toBeGreaterThanOrEqual(SEVERITY.crisis);
    expect(added(crisis)).toEqual([]);
    expect(guidance(crisis, 'on')).toContain(BASE_988);
    expect(guidance(crisis, 'on')).not.toMatch(UNQUALIFIED_PERSON);
  });

  it('a crisis read with no abuse in it still gets the warm lines', () => {
    const crisis = detectCrisis(PASSIVE_WORDS);
    expect(crisis.indicators.some((i) => i.includes('abuse'))).toBe(false);
    expect(added(crisis).join('\n')).toMatch(UNQUALIFIED_PERSON);
  });

  it('R1: a call that told of abuse on an earlier turn: no warm line on a later crisis turn, at the reply gate', () => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: ABUSE_WORDS });
    ctx.addMessage({ role: 'assistant', content: 'I hear you. Are you safe right now?' });
    ctx.addMessage({ role: 'user', content: PASSIVE_WORDS });
    const gateGuidance = (value: 'on' | 'off'): string => {
      vi.stubEnv(FLAG, value);
      const env = { ...PATTERNS_ONLY, [FLAG]: value };
      const started = startCrisisGate(
        ctx.copy(),
        { services: { sessionId: 'gate-call' } },
        { env }
      );
      const decision = started?.decision;
      expect(decision?.action).toBe('guide');
      return decision?.action === 'guide' ? decision.guidance : '';
    };
    expect(detectCrisis(PASSIVE_WORDS).indicators.some((i) => i.includes('abuse'))).toBe(false);
    const on = gateGuidance('on');
    expect(on).toBe(gateGuidance('off'));
    expect(on).not.toMatch(UNQUALIFIED_PERSON);
    expect(on).toContain(BASE_988);
  });

  describe('the turn pipeline, the disclosure noted on the call only', () => {
    beforeEach(() => resetAbuseOutreachHold());
    afterEach(() => resetAbuseOutreachHold());
    /** Eleven neutral lines: more than the 10-line window, so no caller line tells of abuse. */
    const NEUTRAL = Array.from({ length: 11 }, (_, i) => `we talked about the garden, part ${i}`);
    const turn = (sessionId: string, value: 'on' | 'off', text = PASSIVE_WORDS) =>
      startTurnCrisis(
        text,
        { recentTranscripts: [...NEUTRAL, text] },
        { sessionId, env: { ...PATTERNS_ONLY, [FLAG]: value } }
      );
    /** The guidance the voice turn builds from the turn result's crisis (turn-handler.ts). */
    const handlerGuidance = async (pipe: ReturnType<typeof startTurnCrisis>): Promise<string> => {
      const crisis = await pipe.summary();
      expect(crisis.isCrisis).toBe(true); // turn-handler adds crisis guidance only then
      return disclosureGuidance(crisis) ?? buildCrisisGuidance(crisis);
    };
    const turnGuidance = async (sessionId: string): Promise<string> => {
      vi.stubEnv(FLAG, 'on');
      return handlerGuidance(turn(sessionId, 'on'));
    };

    it('R2: a disclosure noted on this call earlier keeps every warm line out', async () => {
      noteAbuseRead('told-call', detectCrisis(ABUSE_WORDS));
      const guidance = await turnGuidance('told-call');
      expect(guidance).not.toMatch(UNQUALIFIED_PERSON);
      expect(guidance).toContain(BASE_988);
      vi.stubEnv(FLAG, 'off');
      expect(guidance).toBe(buildCrisisGuidance(turn('told-call', 'off').patterns));
    });

    it('R3: another call with no disclosure still gets the warm lines', async () => {
      noteAbuseRead('told-call', detectCrisis(ABUSE_WORDS));
      expect(await turnGuidance('quiet-call')).toMatch(UNQUALIFIED_PERSON);
    });

    it('R4: flag off, the read is left as detectCrisis made it', () => {
      noteAbuseRead('told-call', detectCrisis(ABUSE_WORDS));
      const read = turn('told-call', 'off').patterns;
      expect(read).not.toHaveProperty('callAbuseTold');
      expect(read).toEqual(detectCrisis(PASSIVE_WORDS, undefined, { recentMessages: NEUTRAL }));
      expect(turn('told-call', 'on').patterns).toHaveProperty('callAbuseTold', true); // R4 can tell
    });

    it('R5: a classifier-only crisis on that call keeps every warm line out too', async () => {
      noteAbuseRead('told-call', detectCrisis(ABUSE_WORDS));
      const words = 'nothing really matters to me anymore';
      const generate: CrisisGenerateFn = async () =>
        JSON.stringify({ risk: 'crisis', subject: 'self' });
      const live = { ...PATTERNS_ONLY, CRISIS_CLASSIFIER_MODE: 'live', [FLAG]: 'on' };
      vi.stubEnv(FLAG, 'on');
      const read = (sessionId: string) =>
        startTurnCrisis(
          words,
          { recentTranscripts: [...NEUTRAL, words] },
          { sessionId, env: live, generate }
        );
      const told = read('told-call');
      expect(told.patterns.indicators).toEqual([]); // the patterns found nothing
      const merged = await told.resolve();
      expect(merged.indicators).toContain('classifier_crisis');
      expect(await handlerGuidance(told)).not.toMatch(UNQUALIFIED_PERSON);
      resetCrisisClassifierCache();
      expect(await handlerGuidance(read('quiet-call'))).toMatch(UNQUALIFIED_PERSON);
    });

    it('R6: a read still in flight on this call keeps every warm line out, as it holds outreach', async () => {
      void trackAbuseRead(
        'reading-call',
        new Promise<never>(() => {
          // never settles: the read stays in flight
        }),
        60_000
      );
      expect(abuseHoldNow({ sessionId: 'reading-call' })).toBe(true); // the same rule holds outreach
      expect(await turnGuidance('reading-call')).not.toMatch(UNQUALIFIED_PERSON);
      expect(await turnGuidance('quiet-call')).toMatch(UNQUALIFIED_PERSON);
    });

    it('R7: a minor telling of sexual harm, noted on this call, keeps every warm line out', async () => {
      noteAbuseRead('minor-call', { indicators: [MINOR_ABUSE_INDICATOR] });
      expect(await turnGuidance('minor-call')).not.toMatch(UNQUALIFIED_PERSON);
      expect(await turnGuidance('quiet-call')).toMatch(UNQUALIFIED_PERSON);
    });

    it('R8: R1 on the voice turn: abuse told in an earlier caller line, crisis words now', async () => {
      const pipe = (value: 'on' | 'off') =>
        startTurnCrisis(
          PASSIVE_WORDS,
          { recentTranscripts: [ABUSE_WORDS, PASSIVE_WORDS] },
          { sessionId: 'lines-call', env: { ...PATTERNS_ONLY, [FLAG]: value } }
        );
      vi.stubEnv(FLAG, 'on');
      const on = await handlerGuidance(pipe('on'));
      expect(on).not.toMatch(UNQUALIFIED_PERSON);
      expect(on).toContain(BASE_988);
      vi.stubEnv(FLAG, 'off');
      expect(on).toBe(await handlerGuidance(pipe('off')));
    });

    it('R9: a minor telling of sexual harm in an earlier caller line keeps every warm line out, as it holds outreach', async () => {
      const lines = [MINOR_WORDS, PASSIVE_WORDS];
      const env = (minor: 'on' | 'off') => ({ ...PATTERNS_ONLY, MINOR_ABUSE_DISCLOSURE: minor });
      const pipe = (minor: 'on' | 'off') =>
        startTurnCrisis(
          PASSIVE_WORDS,
          { recentTranscripts: lines },
          { sessionId: 'minor-lines', env: { ...env(minor), [FLAG]: 'on' } }
        );
      expect(abuseToldOnCall(lines)).toBe(false); // the kernel's read alone misses it
      expect(abuseHoldNow({ callerLines: lines, env: env('on') })).toBe(true); // the same rule
      vi.stubEnv(FLAG, 'on');
      expect(await handlerGuidance(pipe('on'))).not.toMatch(UNQUALIFIED_PERSON);
      // MINOR_ABUSE_DISCLOSURE off: no turn read notes a minor's disclosure, nor do the lines.
      expect(await handlerGuidance(pipe('off'))).toMatch(UNQUALIFIED_PERSON);
    });

    /** Harm told on one turn, an age on another: no single line reads as a minor's disclosure. */
    const split = (age: string) => ['My coach touched me.', 'yeah', age, PASSIVE_WORDS];
    const MINOR_ON = { ...PATTERNS_ONLY, MINOR_ABUSE_DISCLOSURE: 'on' };
    const splitGuidance = (sessionId: string, lines: string[]) => {
      vi.stubEnv(FLAG, 'on');
      const env = { ...MINOR_ON, [FLAG]: 'on' };
      return handlerGuidance(
        startTurnCrisis(PASSIVE_WORDS, { recentTranscripts: lines }, { sessionId, env })
      );
    };

    it('R10: harm on turn 1 and an age on turn 3 hold outreach and keep every warm line out', async () => {
      const lines = split("I'm 13.");
      for (const latest of lines) expect(minorHarm(undefined, { latest })).toBeNull(); // no one line
      const who = { sessionId: 'split-call', callerLines: lines, env: MINOR_ON };
      expect(abuseHoldNow(who)).toBe(true);
      expect(await abuseHoldsOutreach(who)).toBe(true);
      expect(await splitGuidance('split-call', lines)).not.toMatch(UNQUALIFIED_PERSON);
    });

    it('R11: the same words from an adult hold nothing and keep the warm lines', async () => {
      const lines = split("I'm 34.");
      const who = { sessionId: 'adult-call', callerLines: lines, env: MINOR_ON };
      expect(abuseHoldNow(who)).toBe(false);
      expect(await abuseHoldsOutreach(who)).toBe(false);
      expect(await splitGuidance('adult-call', lines)).toMatch(UNQUALIFIED_PERSON);
    });

    it('R12: a caller-line read that throws holds outreach and the warm lines, never sent', async () => {
      const who = {
        sessionId: 'throw-call',
        callerLines: ['we talked about the garden'],
        env: MINOR_ON,
      };
      const options = { recentMessages: who.callerLines, env: { ...MINOR_ON, [FLAG]: 'on' } };
      expect(abuseHoldNow(who)).toBe(false); // the row can tell: these lines alone hold nothing
      const real = await vi.importActual<typeof import('../minor-abuse-disclosure.js')>(
        '../minor-abuse-disclosure.js'
      );
      vi.mocked(minorHarm).mockImplementation(() => {
        throw new Error('read failed');
      });
      try {
        expect(abuseHoldNow(who)).toBe(true);
        expect(await abuseHoldsOutreach(who)).toBe(true);
        const read = withAbuseOnCall('throw-call', PASSIVE_WORDS, undefined, options);
        expect(read).toHaveProperty('callAbuseTold', true);
      } finally {
        vi.mocked(minorHarm).mockImplementation(real.minorHarm);
      }
      expect(abuseHoldNow(who)).toBe(false); // the real read is back
    });

    /** The reply gate's read of a call: caller and Ferni lines in order, both flags on. */
    const gateRead = (sessionId: string, lines: ReadonlyArray<['user' | 'assistant', string]>) => {
      const ctx = llm.ChatContext.empty();
      for (const [role, content] of lines) ctx.addMessage({ role, content });
      vi.stubEnv(FLAG, 'on');
      const started = startCrisisGate(
        ctx,
        { services: { sessionId } },
        {
          env: { ...MINOR_ON, [FLAG]: 'on' },
        }
      );
      return { started, read: vi.mocked(withAbuseOnCall).mock.results.at(-1)?.value };
    };

    it('R13: at the reply gate, harm on an earlier turn and an age in this one keep every warm line out', () => {
      const words = `I'm 13. ${PASSIVE_WORDS}`;
      const { started, read } = gateRead('gate-split', [
        ['user', 'My coach touched me.'],
        ['assistant', "I'm so sorry. That isn't okay."],
        ['user', words],
      ]);
      expect(minorHarm(undefined, { latest: words })).toBeNull(); // this line alone tells no harm
      expect(read).toHaveProperty('callAbuseTold', true);
      expect(started?.decision.action).toBe('guide');
      const guidance = started?.decision.action === 'guide' ? started.decision.guidance : '';
      expect(guidance).not.toMatch(UNQUALIFIED_PERSON);
      expect(guidance).toContain(BASE_988);
    });

    it('R14: the same turns from an adult keep the warm lines', () => {
      const { started, read } = gateRead('gate-adult', [
        ['user', 'My coach touched me.'],
        ['assistant', "I'm so sorry. That isn't okay."],
        ['user', `I'm 34. ${PASSIVE_WORDS}`],
      ]);
      expect(read).not.toHaveProperty('callAbuseTold');
      const guidance = started?.decision.action === 'guide' ? started.decision.guidance : '';
      expect(guidance).toMatch(UNQUALIFIED_PERSON);
    });

    it('R15: "fourteen", answering Ferni\'s "how old are you?", after harm on an earlier turn, is held', () => {
      const { started, read } = gateRead('gate-asked', [
        ['user', 'My coach touched me.'],
        ['user', PASSIVE_WORDS],
        ['assistant', 'How old are you?'],
        ['user', 'fourteen'],
      ]);
      expect(minorHarm(undefined, { latest: 'fourteen' })).toBeNull(); // unasked, no age at all
      expect(read).toHaveProperty('callAbuseTold', true);
      // A bare age is no crisis: this reply has no warm line to keep out, only the read's mark.
      expect(started?.decision.action).toBe('pass');
    });
  });

  it('an imminent line still replaces the reply with the same script, flag on or off', () => {
    const crisis = detectCrisis(IMMINENT_WORDS);
    vi.stubEnv(FLAG, 'off');
    const off = decisionFor(crisis, IMMINENT_WORDS);
    vi.stubEnv(FLAG, 'on');
    const on = decisionFor(crisis, IMMINENT_WORDS);
    expect(off.action).toBe('replace');
    expect(on).toEqual(off);
  });
});
