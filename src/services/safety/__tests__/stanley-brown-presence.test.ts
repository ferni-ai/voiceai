import { afterEach, describe, expect, it } from 'vitest';

import { enrichCrisisGuidance } from '../index.js';
import type { CrisisDetectionResult } from '../crisis-guard.js';
import { decisionFor } from '../../../agents/personas/crisis-gate-decision.js';

const ON = { STANLEY_BROWN_WARM_PRESENCE: 'on' };
const OFF = { STANLEY_BROWN_WARM_PRESENCE: 'off' };
const BASE = '[CRITICAL - USER SAFETY]\nInclude 988 Suicide & Crisis Lifeline (call or text 988).';

describe('Stanley-Brown warm presence & C-SSRS triage (STANLEY_BROWN_WARM_PRESENCE)', () => {
  const prev = process.env.STANLEY_BROWN_WARM_PRESENCE;

  afterEach(() => {
    if (prev === undefined) delete process.env.STANLEY_BROWN_WARM_PRESENCE;
    else process.env.STANLEY_BROWN_WARM_PRESENCE = prev;
  });

  it('returns base guidance unchanged when flag is off or turn is not in crisis', () => {
    const crisis: CrisisDetectionResult = {
      isCrisis: true,
      severity: 0.75,
      indicators: ['passive_ideation'],
      subject: 'self',
    };
    expect(enrichCrisisGuidance(BASE, crisis, OFF)).toBe(BASE);
    expect(enrichCrisisGuidance(BASE, { isCrisis: false, severity: 0, indicators: [] }, ON)).toBe(
      BASE
    );
  });

  it('triages C-SSRS T1 through T4 and third-party risk while staying strictly additive and D4-clean', () => {
    const cases: Array<{ label: string; crisis: CrisisDetectionResult; marker: string }> = [
      {
        label: 'T1 implicit',
        crisis: { isCrisis: true, severity: 0.6, indicators: ['hopelessness'], subject: 'self' },
        marker: 'C-SSRS T1',
      },
      {
        label: 'T2 passive',
        crisis: {
          isCrisis: true,
          severity: 0.75,
          indicators: ['passive_ideation'],
          subject: 'self',
        },
        marker: 'C-SSRS T2',
      },
      {
        label: 'T3 plan/intent',
        crisis: { isCrisis: true, severity: 0.85, indicators: ['plan_or_means'], subject: 'self' },
        marker: 'C-SSRS T3',
      },
      {
        label: 'T4 imminent',
        crisis: {
          isCrisis: true,
          severity: 0.92,
          indicators: ['imminent_danger'],
          subject: 'self',
        },
        marker: 'C-SSRS T4',
      },
      {
        label: 'third party',
        crisis: {
          isCrisis: true,
          severity: 0.75,
          indicators: ['third_party'],
          subject: 'third_party',
        },
        marker: 'THIRD-PARTY SUPPORT',
      },
    ];

    for (const c of cases) {
      const out = enrichCrisisGuidance(BASE, c.crisis, ON);
      expect(out.startsWith(BASE), `${c.label} must preserve base guidance verbatim`).toBe(true);
      expect(out, c.label).toContain(c.marker);
      // D4 spoken-text cleanliness: no em dashes, no ellipses, no asterisk stage directions
      expect(out, `${c.label} D4 em-dash`).not.toContain('—');
      expect(out, `${c.label} D4 ellipsis`).not.toContain('...');
      expect(out, `${c.label} D4 stage dir`).not.toMatch(/\*[^*]+\*/);
    }
  });

  it('wires into live crisis-gate decisionFor without lowering guidance or losing 988', () => {
    process.env.STANLEY_BROWN_WARM_PRESENCE = 'on';
    const decision = decisionFor({
      isCrisis: true,
      severity: 0.75,
      indicators: ['passive_ideation'],
      subject: 'self',
    });
    expect(decision.action).toBe('guide');
    if (decision.action === 'guide') {
      expect(decision.guidance).toContain('988');
      expect(decision.guidance).toContain('STANLEY-BROWN WARM PRESENCE');
      expect(decision.guidance).toContain('C-SSRS T2');
    }
  });
});
