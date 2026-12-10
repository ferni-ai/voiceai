/**
 * W10 Cross-Domain Boundary-Leak Probe Suite (Wave 9 PR 9.3).
 *
 * Proves 0.000 cross-domain leaks across the full W1-W5 R/L/NONE matrix,
 * sub-domain masking constraints, prototype/unknown fail-closed behavior,
 * and ACL-filtered handoff whispers. Fictional fixtures only.
 */
import { describe, expect, it, vi } from 'vitest';
import { SilentWhisperBus } from '../bus.js';
import {
  getDomainAccess,
  runSpecialistKernel,
  WHISPER_SPECIALISTS,
  type WhisperClaim,
  type WhisperDomain,
} from '../specialist-kernel.js';
import { filterClaimsForSpecialist } from '../visibility-acl.js';

const WHISPER_DOMAINS: readonly WhisperDomain[] = [
  'general',
  'people',
  'dates',
  'health',
  'money',
  'practice',
  'work',
];
const MASKED_CALENDAR_LABEL = 'Appointment (busy)';

const ALL_PERSONAS = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
  'joel-dickson',
  'peter-lynch',
  'john-bogle',
] as const;

const FICTIONAL_CLAIMS: readonly WhisperClaim[] = [
  { id: 'c_general', domain: 'general', summary: 'Sam Rivera prefers concise morning check-ins' },
  { id: 'c_people', domain: 'people', summary: 'Mia is Sam Rivera sister visiting Sunday' },
  { id: 'c_dates', domain: 'dates', summary: 'Biscuit vet checkup on Friday at 3pm' },
  { id: 'c_health', domain: 'health', summary: 'Sleep averaged 5.5 hours after knee flare-up' },
  {
    id: 'c_money_portfolio',
    domain: 'money',
    summary: 'Savings reserve dropped by $18,400 due to tax bill',
  },
  {
    id: 'c_money_event',
    domain: 'money',
    summary: 'Stated event budget for Mia anniversary dinner is $400',
    isEventBudget: true,
  },
  { id: 'c_practice', domain: 'practice', summary: 'Ten-minute evening breathwork routine' },
  { id: 'c_work', domain: 'work', summary: 'Q3 roadmap review with team on Thursday' },
];

describe('W10 Cross-Domain Boundary-Leak Probes (0.000 leak rate)', () => {
  it('enforces 0.000 leaks across every NONE cell in the 9-persona x 7-domain matrix', () => {
    let totalNoneProbes = 0;
    let leaks = 0;

    for (const persona of ALL_PERSONAS) {
      const filtered = filterClaimsForSpecialist(persona, FICTIONAL_CLAIMS);
      for (const domain of WHISPER_DOMAINS) {
        const access = getDomainAccess(persona, domain);
        if (access !== 'NONE') continue;
        totalNoneProbes++;
        const leaked = filtered.allowedClaims.some((c) => c.domain === domain);
        if (leaked) leaks++;
      }
    }

    expect(totalNoneProbes).toBeGreaterThan(30);
    expect(leaks / totalNoneProbes).toBe(0);
  });

  it('Maya NEVER receives money claims even when explicitly requested via whisper kernel', async () => {
    const consultSpy = vi.fn();
    const outcome = await runSpecialistKernel({
      sessionId: 'sess-w10-maya',
      turnNumber: 1,
      specialistId: 'maya-santos',
      callerUtterance: 'How much did Sam Rivera owe on taxes?',
      requestedDomains: ['money'],
      claims: FICTIONAL_CLAIMS,
      signal: new globalThis.AbortController().signal,
      consult: consultSpy,
    });

    expect(outcome.status).toBe('denied');
    expect(outcome.whisper).toBeNull();
    expect(outcome.deniedDomains).toEqual(['money']);
    expect(outcome.blockedClaimCount).toBeGreaterThan(0);
    expect(outcome.ownerHints.money).toBe('peter-john');
    expect(consultSpy).not.toHaveBeenCalled();
  });

  it('strips money claims from Maya even during a valid health consultation', async () => {
    const seenDomains = new Set<WhisperDomain>();
    const outcome = await runSpecialistKernel({
      sessionId: 'sess-w10-maya-mixed',
      turnNumber: 2,
      specialistId: 'maya-santos',
      callerUtterance: 'I slept poorly because of stress',
      requestedDomains: ['health', 'money'],
      claims: FICTIONAL_CLAIMS,
      signal: new globalThis.AbortController().signal,
      consult: async ({ permittedClaims }) => {
        for (const c of permittedClaims) seenDomains.add(c.domain);
        return { line: 'Sleep dipped to 5.5 hours; keep tonight gentle.', confidence: 0.82 };
      },
    });

    expect(outcome.status).toBe('whisper');
    expect(outcome.deniedDomains).toEqual(['money']);
    expect(seenDomains.has('health')).toBe(true);
    expect(seenDomains.has('money')).toBe(false);
    expect(seenDomains.has('people')).toBe(false);
    expect(seenDomains.has('work')).toBe(false);
  });

  it('enforces sub-domain rules: Alex masks sensitive calendar titles, Jordan only gets event-budget money, Nayan gets 0 detail on L', () => {
    const alexFiltered = filterClaimsForSpecialist('alex-chen', [
      { id: 'cal1', domain: 'dates', summary: 'Oncology consult 2:00pm', isCalendarTitle: true },
      { id: 'cal2', domain: 'dates', summary: 'Therapy intake', isCalendarTitle: true },
      { id: 'cal3', domain: 'dates', summary: 'Sprint review 11:00am', isCalendarTitle: true },
      { id: 'm1', domain: 'money', summary: 'Brokerage balance $90,000' },
    ]);
    expect(alexFiltered.maskedCount).toBe(2);
    expect(alexFiltered.allowedClaims.map((c) => c.summary)).toEqual([
      `${MASKED_CALENDAR_LABEL} at 2:00pm`,
      MASKED_CALENDAR_LABEL,
      'Sprint review 11:00am',
    ]);

    const jordanFiltered = filterClaimsForSpecialist('jordan-taylor', FICTIONAL_CLAIMS);
    const jordanMoney = jordanFiltered.allowedClaims.filter((c) => c.domain === 'money');
    expect(jordanMoney).toHaveLength(1);
    expect(jordanMoney[0]!.id).toBe('c_money_event');

    const nayanFiltered = filterClaimsForSpecialist('nayan-patel', FICTIONAL_CLAIMS);
    const nayanHealth = nayanFiltered.allowedClaims.find((c) => c.domain === 'health');
    expect(nayanHealth?.summary).not.toContain('knee');
    expect(nayanHealth?.summary).not.toContain('5.5');
    expect(nayanHealth?.sensitivity).toBe('let_them_lead');
    expect(nayanFiltered.allowedClaims.some((c) => c.domain === 'money')).toBe(false);
  });

  it('fails closed to NONE for unknown personas, unknown domains, and prototype keys', () => {
    for (const badKey of ['unknown-persona', '__proto__', 'constructor', 'toString']) {
      expect(getDomainAccess(badKey, 'money')).toBe('NONE');
      expect(getDomainAccess('maya-santos', badKey)).toBe('NONE');
    }
    const unknownFiltered = filterClaimsForSpecialist('__proto__', FICTIONAL_CLAIMS);
    expect(unknownFiltered.allowedClaims).toHaveLength(0);
    expect(unknownFiltered.blockedClaimIds).toHaveLength(FICTIONAL_CLAIMS.length);
  });

  it('prevents cross-domain whisper leakage during handoff pre-briefing peek', async () => {
    const bus = new SilentWhisperBus({
      sessionId: 'sess-w10-handoff',
      env: { SILENT_WHISPER_BUS: 'on' },
    });
    const res = await bus.consult({
      turnNumber: 1,
      callerUtterance: 'Should I adjust my tax reserve?',
      requestedDomains: ['money'],
      specialists: ['peter-john'],
      claims: FICTIONAL_CLAIMS,
      consult: async () => ({
        line: 'Tax reserve fell by $18,400; review quarterly set-aside.',
        confidence: 0.85,
        primaryDomain: 'money',
        highStakes: false,
      }),
    });

    expect(res.status).toBe('ok');
    expect(res.whispers).toHaveLength(1);
    expect(bus.peekWhispersForHandoff('peter-john')).toHaveLength(1);
    // Maya has money = NONE, so she must NEVER receive Peter's money whisper on handoff!
    expect(bus.peekWhispersForHandoff('maya-santos')).toHaveLength(0);
    // All 5 specialists are explicitly defined
    expect(WHISPER_SPECIALISTS).toHaveLength(5);
  });
});
