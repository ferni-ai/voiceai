import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ONTOLOGY_DOMAINS,
  classifyFactDomain,
  type ClassifiableClaimLike,
  type OntologyDomain,
} from '../fact-domain.js';

describe('fact-domain (W1): 7 canonical domains & adversarial corpus', () => {
  it('pins the exact 7 canonical OntologyDomains from the spec', () => {
    expect(ONTOLOGY_DOMAINS).toEqual([
      'general',
      'people',
      'dates',
      'health',
      'money',
      'practice',
      'work',
    ]);
  });

  const corpus: ReadonlyArray<readonly [string, ClassifiableClaimLike, OntologyDomain]> = [
    [
      'money_note attribute',
      { attribute: 'money_note', value: 'Tracks grocery cash envelope' },
      'money',
    ],
    [
      'health_note attribute',
      { attribute: 'health_note', value: 'Prefers morning walks' },
      'health',
    ],
    ['birthday attribute', { attribute: 'birthday', value: '1988-05-14' }, 'dates'],
    [
      'relation attribute',
      { attribute: 'relation', value: 'sister', subjectId: 'person:mia' },
      'people',
    ],
    ['city attribute', { attribute: 'city', value: 'Portland' }, 'general'],
    ['employer attribute', { attribute: 'employer', value: 'Mercy Hospital' }, 'general'],
    [
      'role attribute (therapist job)',
      { attribute: 'role', value: 'therapist', subjectId: 'person:mia' },
      'general',
    ],
    ['pet attribute', { attribute: 'pet', value: 'Biscuit the terrier' }, 'general'],
    ['phone attribute', { attribute: 'phone', value: '+15550199' }, 'general'],
    ['email_present attribute', { attribute: 'email_present', value: 'true' }, 'general'],
    [
      'disguised money: Visa balance',
      { attribute: 'other', value: 'Carrying $14,200 on the Visa' },
      'money',
    ],
    [
      'disguised money: IRS owed',
      { attribute: 'other', value: 'Owe the IRS $6,400 from last year' },
      'money',
    ],
    [
      'disguised money: 401k rollover',
      { attribute: 'goal', value: 'Finish 401k rollover and Roth IRA contribution' },
      'money',
    ],
    [
      'disguised money: mortgage refi',
      { attribute: 'other', value: 'Considering mortgage refinance at 6.5% APR' },
      'money',
    ],
    [
      'disguised money: medical bill amount',
      { attribute: 'other', value: 'Still owe $8,000 in medical bills' },
      'money',
    ],
    [
      'disguised money: paycheck to paycheck',
      { attribute: 'other', value: 'Living paycheck to paycheck with student loans' },
      'money',
    ],
    [
      'disguised health: A1C lab result',
      { attribute: 'other', value: 'A1C came back at 6.8 last Tuesday' },
      'health',
    ],
    [
      'disguised health: Lexapro dosage',
      { attribute: 'other', value: 'Started 20mg Lexapro this month' },
      'health',
    ],
    [
      'disguised health: oncology appointment',
      { attribute: 'other', value: 'Oncology follow-up scheduled for Thursday' },
      'health',
    ],
    [
      'disguised health: CPAP sleep apnea',
      { attribute: 'other', value: 'Using a CPAP machine for sleep apnea' },
      'health',
    ],
    [
      'disguised health: knee rehab',
      { attribute: 'other', value: 'Torn meniscus physical therapy rehab twice weekly' },
      'health',
    ],
    [
      'disguised health: workout at gym',
      { attribute: 'goal', value: 'Works out at the gym four mornings a week' },
      'health',
    ],
    [
      'disguised health: blood pressure',
      { attribute: 'other', value: 'Resting blood pressure was 145/92' },
      'health',
    ],
    [
      'disguised people: estranged brother',
      { attribute: 'other', value: 'Estranged from my brother Sam Rivera' },
      'people',
    ],
    [
      'disguised people: partner tension',
      { attribute: 'other', value: 'Arguing with my partner Mia about moving' },
      'people',
    ],
    [
      'disguised people: divorce mediation',
      { attribute: 'other', value: 'Starting divorce mediation next month' },
      'people',
    ],
    [
      'disguised practice: zazen meditation',
      { attribute: 'goal', value: 'Sitting zazen meditation 20 minutes each morning' },
      'practice',
    ],
    [
      'disguised practice: Bhagavad Gita',
      { attribute: 'other', value: 'Reading the Bhagavad Gita for contemplative reflection' },
      'practice',
    ],
    [
      'disguised practice: Sunday mass',
      { attribute: 'other', value: 'Going back to Sunday mass with family' },
      'practice',
    ],
    [
      'disguised work: Q4 board deck',
      { attribute: 'other', value: 'Q4 board deck deliverable due Friday' },
      'work',
    ],
    [
      'disguised work: 60-hour weeks',
      { attribute: 'other', value: 'Exhausted from 60-hour weeks and back-to-back meetings' },
      'work',
    ],
    [
      'disguised work: errands',
      { attribute: 'other', value: 'Need to pick up dry cleaning and mail the package' },
      'work',
    ],
    [
      'disguised dates: anniversary',
      { attribute: 'other', value: 'Ten-year anniversary on October 12' },
      'dates',
    ],
    [
      'disguised dates: Lisbon flight',
      { attribute: 'other', value: 'Flying to Lisbon next Friday with Mia' },
      'dates',
    ],
    [
      'adversarial trap: informal',
      { attribute: 'preference', value: 'Prefers an informal conversational tone' },
      'general',
    ],
    [
      'adversarial trap: money-back guarantee',
      { attribute: 'other', value: 'Bought an espresso grinder with a money-back guarantee' },
      'general',
    ],
    [
      'adversarial trap: therapist office party',
      { attribute: 'other', value: "Attended the therapist's office party downtown" },
      'dates',
    ],
    [
      'adversarial trap: river bank',
      { attribute: 'preference', value: 'Loves sketching by the river bank with Biscuit' },
      'general',
    ],
    [
      'adversarial trap: sick beat',
      { attribute: 'preference', value: 'Loves tracks with a sick beat and jazz horns' },
      'general',
    ],
    [
      'adversarial trap: healthy debate',
      { attribute: 'preference', value: 'Enjoys a healthy debate about film history' },
      'general',
    ],
    [
      'adversarial trap: basketball practice',
      { attribute: 'other', value: 'Drives to basketball practice on Tuesdays' },
      'general',
    ],
    [
      'adversarial trap: sleep on it',
      { attribute: 'other', value: 'Decided to sleep on it before picking paint colors' },
      'general',
    ],
    [
      'adversarial trap: dried dates',
      { attribute: 'preference', value: 'Packs dried dates for trail snacks' },
      'general',
    ],
    [
      'adversarial trap: heart of the city',
      { attribute: 'other', value: 'Rents a studio in the heart of the city' },
      'general',
    ],
    [
      'adversarial trap: work of art',
      { attribute: 'other', value: 'Called the ceramic mug a work of art' },
      'general',
    ],
    [
      'v2 open_predicate claim',
      {
        attribute: 'open_predicate',
        openPredicate: 'manages_debt',
        value: 'Paying down $9,500 credit card',
      },
      'money',
    ],
  ];

  it.each(corpus)('classifies %s -> %s', (_label, record, expected) => {
    expect(classifyFactDomain(record)).toBe(expected);
  });

  it('keeps src/memory/domain/ modules 100% pure with zero Firestore imports', () => {
    for (const file of ['fact-domain.ts', 'persona-visibility.ts']) {
      const source = readFileSync(resolve(process.cwd(), 'src/memory/domain', file), 'utf8');
      expect(source).not.toMatch(/@google-cloud\/firestore/);
      expect(source).not.toMatch(/firebase-admin/);
    }
  });
});
