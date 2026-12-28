import { describe, expect, it } from 'vitest';
import {
  getDomainAccess,
  isSensitiveCalendarTitle,
  maskSensitiveCalendarTitle,
  releasesContent,
  resolveDomainOwnerHint,
  type DomainAccess,
} from '../persona-visibility.js';

const DOMAINS = ['general', 'people', 'dates', 'health', 'money', 'practice', 'work'] as const;

// Every cell, written out so a change to any one of them fails here.
const EXPECTED: Record<string, readonly DomainAccess[]> = {
  ferni: ['R', 'R', 'R', 'L', 'L', 'R', 'R'],
  'maya-santos': ['R', 'NONE', 'NONE', 'R', 'NONE', 'R', 'NONE'],
  'peter-john': ['R', 'NONE', 'NONE', 'NONE', 'R', 'NONE', 'R'],
  'alex-chen': ['R', 'R', 'R', 'NONE', 'NONE', 'NONE', 'R'],
  'jordan-taylor': ['R', 'R', 'R', 'NONE', 'R', 'NONE', 'R'],
  'nayan-patel': ['R', 'L', 'NONE', 'L', 'NONE', 'R', 'NONE'],
  'joel-dickson': ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
  'peter-lynch': ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
  'john-bogle': ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
};

describe('the persona x domain visibility matrix', () => {
  for (const [persona, row] of Object.entries(EXPECTED)) {
    it(`pins every domain for ${persona}`, () => {
      expect(DOMAINS.map((d) => getDomainAccess(persona, d))).toEqual(row);
    });
  }

  it('fails closed for unknown personas, unknown domains and prototype keys', () => {
    for (const persona of ['someone-new', '__proto__', 'constructor', 'toString', '']) {
      for (const d of DOMAINS) expect(getDomainAccess(persona, d)).toBe('NONE');
    }
    for (const d of ['finance', '__proto__', 'toString', 'HEALTH', '']) {
      expect(getDomainAccess('ferni', d)).toBe('NONE');
    }
  });

  it('releases content only for R: let-them-lead and NONE release nothing', () => {
    expect(releasesContent('ferni', 'general')).toBe(true);
    expect(releasesContent('ferni', 'health')).toBe(false); // L
    expect(releasesContent('nayan-patel', 'people')).toBe(false); // L
    expect(releasesContent('peter-john', 'health')).toBe(false); // NONE
    expect(releasesContent('someone-new', 'general')).toBe(false);
  });

  it('points each domain to its owner', () => {
    expect(DOMAINS.map((d) => resolveDomainOwnerHint(d))).toEqual([
      'maya-santos',
      'jordan-taylor',
      'alex-chen',
      'maya-santos',
      'peter-john',
      'nayan-patel',
      'alex-chen',
    ]);
  });
});

describe('sensitive calendar titles', () => {
  it.each([
    'Oncology follow-up',
    'Therapist',
    'Couples counseling',
    'Dr. Okafor',
    'Bankruptcy consult',
    'Meet the lawyer',
    'Attorney call',
    'Debt payoff review',
    'Colonoscopy prep',
    'Dentist cleaning',
    'IRS letter',
    'Custody hearing',
    'Support group',
  ])('masks "%s"', (title) => {
    expect(isSensitiveCalendarTitle(title)).toBe(true);
    expect(maskSensitiveCalendarTitle(title)).toBe('Appointment (busy)');
  });

  it('keeps the time window in the masked label', () => {
    expect(maskSensitiveCalendarTitle('Cardiology 2:30pm-3:15pm')).toBe(
      'Appointment (busy) at 2:30pm-3:15pm'
    );
  });

  it.each([
    'Team standup',
    'Lunch with Priya',
    'Surge pricing review',
    'Stitching class',
    'Apr planning',
  ])('leaves "%s" alone', (title) => {
    expect(isSensitiveCalendarTitle(title)).toBe(false);
    expect(maskSensitiveCalendarTitle(title)).toBe(title);
  });
});
