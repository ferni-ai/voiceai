import { describe, expect, it } from 'vitest';

import {
  directsSystem,
  evaluateDirectorMitiFidelity,
  misdirects,
  mitiFidelityGate,
  type Cast,
} from '../../../agents/personas/director-directs.js';
import {
  classifyMitiUtterance,
  gradeMitiSession,
  isMitiNonAdherentNote,
  MITI_THRESHOLDS,
  type MitiTurn,
} from '../index.js';

const ENV_ON = { MITI_FIDELITY_GATE: 'on' };

const FERNI_CAST: Cast = {
  name: 'Ferni',
  p: { subject: 'they', object: 'them', possessive: 'their' },
  sheet: '',
};

/** Labeled clinical-grade MI transcript (fictional caller Sam Rivera): CR >= 75%, R:Q >= 2.2, 0 MINA. */
const HIGH_FIDELITY_TRANSCRIPT: readonly MitiTurn[] = [
  {
    speaker: 'caller',
    text: 'I told Mia I want to train for the half marathon, but work has been brutal and I keep skipping runs.',
  },
  {
    speaker: 'assistant',
    text: 'Part of you really wants that half marathon while another part is exhausted from carrying the work week. Sounds like what matters most to you is keeping a promise to yourself without burning out.',
  },
  {
    speaker: 'caller',
    text: 'Yeah, every time I skip a morning run I feel like I am letting myself down all over again.',
  },
  {
    speaker: 'assistant',
    text: 'It is less about the miles and more about trusting your own word. The weight of breaking those small promises stays with you all day. What feels realistic on a tough Tuesday?',
  },
  {
    speaker: 'caller',
    text: 'Maybe even ten minutes around the block with Biscuit would keep the streak alive.',
  },
  {
    speaker: 'assistant',
    text: 'Underneath the frustration you are quietly hoping to rebuild momentum on your own terms. It is completely your call how small you start.',
  },
];

/** Labeled MI-non-adherent transcript: unsolicited advice + interrogation lowering R:Q < 2.0. */
const UNSOLICITED_ADVICE_TRANSCRIPT: readonly MitiTurn[] = [
  {
    speaker: 'caller',
    text: 'I have been feeling torn about whether to switch teams before the spring review.',
  },
  {
    speaker: 'assistant',
    text: 'You should just email your director today and ask for the transfer. Why have you waited this long? Did you talk to HR yet?',
  },
  {
    speaker: 'caller',
    text: 'Not yet, I wanted to think through how it affects my schedule first.',
  },
  {
    speaker: 'assistant',
    text: 'You need to stop overthinking and just do it. Have you tried making a pros and cons list? When are you going to send the email?',
  },
];

/** Labeled surface-only reflection transcript: simple reflections dominate (< 75% CR). */
const SIMPLE_REFLECTION_TRANSCRIPT: readonly MitiTurn[] = [
  {
    speaker: 'caller',
    text: 'I went to the gym on Tuesday and then skipped Thursday.',
  },
  {
    speaker: 'assistant',
    text: 'You said you went to the gym Tuesday and skipped Thursday. So you made one day this week.',
  },
  {
    speaker: 'caller',
    text: 'Yes, and I also slept late on Friday.',
  },
  {
    speaker: 'assistant',
    text: 'You mentioned you slept late on Friday. You had a busy stretch.',
  },
];

describe('Automated MITI 4.2.1 fidelity grader and director-directs integration', () => {
  it('passes labeled high-fidelity clinical MI transcripts (CR >= 75%, R:Q >= 2.2, 0 MINA)', () => {
    const report = gradeMitiSession(HIGH_FIDELITY_TRANSCRIPT, ENV_ON);

    expect(report.active).toBe(true);
    expect(report.passed).toBe(true);
    expect(report.complexReflectionRatio).toBeGreaterThanOrEqual(
      MITI_THRESHOLDS.MIN_COMPLEX_REFLECTION_RATIO
    );
    expect(report.reflectionToQuestionRatio).toBeGreaterThanOrEqual(
      MITI_THRESHOLDS.MIN_REFLECTION_TO_QUESTION_RATIO
    );
    expect(report.unsolicitedAdviceCount).toBe(0);
    expect(report.miNonAdherent).toBe(0);
    expect(report.violations).toEqual([]);
    expect(report.correctiveDirection).toBeNull();
  });

  it('fails MITI fidelity gate on unsolicited advice and R:Q < 2.2', () => {
    const report = gradeMitiSession(UNSOLICITED_ADVICE_TRANSCRIPT, ENV_ON);

    expect(report.passed).toBe(false);
    expect(report.reflectionToQuestionRatio).toBeLessThan(2.0);
    expect(report.unsolicitedAdviceCount).toBeGreaterThanOrEqual(2);
    expect(report.miNonAdherent).toBeGreaterThanOrEqual(2);
    expect(report.violations).toContain('unsolicited_advice');
    expect(report.violations).toContain('low_reflection_to_question_ratio');
    expect(report.correctiveDirection).toBeTruthy();
  });

  it('fails MITI fidelity gate when complex reflection ratio drops below 75%', () => {
    const report = gradeMitiSession(SIMPLE_REFLECTION_TRANSCRIPT, ENV_ON);

    expect(report.passed).toBe(false);
    expect(report.complexReflectionRatio).toBeLessThan(
      MITI_THRESHOLDS.MIN_COMPLEX_REFLECTION_RATIO
    );
    expect(report.violations).toContain('low_complex_reflection_ratio');
  });

  it('codes advice as neutral GI when caller explicitly invited advice', () => {
    const invited = classifyMitiUtterance(
      'You should start with a 10-minute walk before breakfast.',
      'What would you suggest I do to get moving again?'
    );
    expect(invited.unsolicitedAdvice).toBe(0);
    expect(invited.miNonAdherent).toBe(0);
    expect(invited.codes).toContain('GI');
  });

  it('wires MITI_FIDELITY_GATE into director-directs with byte-identical flag-off parity', () => {
    expect(mitiFidelityGate({})).toBe(false);
    expect(mitiFidelityGate(ENV_ON)).toBe(true);

    // Flag off: evaluateDirectorMitiFidelity is null, misdirects does not drop advice note.
    expect(evaluateDirectorMitiFidelity(UNSOLICITED_ADVICE_TRANSCRIPT, {})).toBeNull();

    const adviceNote =
      'Tell Sam they should quit the project this week and give them advice on scheduling.';
    const reflectionNote =
      'To let it land: the Lisbon move is exciting, and leaving her mom is the real weight.';
    const callerSaid = 'I keep thinking about the Lisbon move and my mom crying on the phone.';

    expect(isMitiNonAdherentNote(adviceNote, callerSaid)).toBe(true);
    expect(isMitiNonAdherentNote(reflectionNote, callerSaid)).toBe(false);

    // Flag off: misdirects leaves adviceNote untouched; flag on: drops it.
    expect(misdirects(adviceNote, callerSaid, { directs: true, env: {} })).toBe(false);
    expect(misdirects(adviceNote, callerSaid, { directs: true, env: ENV_ON })).toBe(true);
    expect(misdirects(reflectionNote, callerSaid, { directs: true, env: ENV_ON })).toBe(false);

    // Prompt parity: flag off omits MITI line; flag on appends it.
    const offSystem = directsSystem(FERNI_CAST, { env: {} });
    const onSystem = directsSystem(FERNI_CAST, { env: ENV_ON });
    expect(offSystem).not.toContain('MITI 4.2.1 fidelity');
    expect(onSystem).toContain('MITI 4.2.1 fidelity');

    // Flag on: evaluateDirectorMitiFidelity grades transcripts directly.
    const evaluated = evaluateDirectorMitiFidelity(UNSOLICITED_ADVICE_TRANSCRIPT, ENV_ON);
    expect(evaluated?.passed).toBe(false);
    expect(evaluated?.violations).toContain('unsolicited_advice');
  });
});
