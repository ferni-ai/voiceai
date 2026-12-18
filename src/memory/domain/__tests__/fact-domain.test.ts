import { describe, expect, it } from 'vitest';
import { classifyFactDomain, isFactDomain } from '../fact-domain.js';

const UNCLASSIFIED = 'unclassified';

const other = (value: string) => classifyFactDomain({ attribute: 'other', value });

describe('classifyFactDomain: structured attributes', () => {
  it.each([
    ['city', 'Lisbon', 'general'],
    ['employer', 'Northwind Bakery', 'general'],
    ['relation', 'sister', 'people'],
    ['relationship_status', 'engaged', 'people'],
    ['birthday', '03-14', 'dates'],
    ['health_note', 'sleeps badly', 'health'],
    ['money_note', 'saving for a car', 'money'],
  ])('%s → %s', (attribute, value, domain) => {
    expect(classifyFactDomain({ attribute, value })).toBe(domain);
  });

  it('a structured attribute wins over the words in its value', () => {
    expect(classifyFactDomain({ attribute: 'employer', value: 'Mercy Hospital' })).toBe('general');
  });

  it('value and coping_pattern have a home when no keyword matches', () => {
    expect(classifyFactDomain({ attribute: 'value', value: 'honesty' })).toBe('practice');
    expect(classifyFactDomain({ attribute: 'coping_pattern', value: 'goes quiet' })).toBe('health');
  });
});

describe('classifyFactDomain: sensitive domains win', () => {
  it.each([
    ["she's pregnant", 'health'],
    ['my sister is pregnant', 'health'],
    ['had a miscarriage last spring', 'health'],
    ['her dad owes $4,000 on a credit card', 'money'],
  ])('%s → %s, never people', (value, domain) => {
    expect(other(value)).toBe(domain);
  });
});

describe('classifyFactDomain: legal matters fail closed, never people', () => {
  it.each([
    ['going through a divorce with her husband', UNCLASSIFIED],
    ['the custody hearing for her son', UNCLASSIFIED],
    ['has a court date next week', UNCLASSIFIED],
    ['the lawsuit against her landlord', UNCLASSIFIED],
    ['talked to an attorney about his dad', UNCLASSIFIED],
    // money words still place a legal matter first
    ['pays alimony after the divorce', 'money'],
    // a place, not a court of law
    ['meets her sister at the food court', 'people'],
  ])('%s → %s', (value, domain) => {
    expect(other(value)).toBe(domain);
  });
});

describe('classifyFactDomain: fails closed', () => {
  it('an unplaced fact is unclassified, never general ("she finally told him")', () => {
    expect(other('she finally told him')).toBe(UNCLASSIFIED);
    expect(classifyFactDomain({ attribute: 'preference', value: 'she finally told him' })).toBe(
      UNCLASSIFIED
    );
  });

  it('free text with no keyword stays unclassified for every free-text attribute', () => {
    for (const attribute of ['other', 'preference', 'goal', 'habit', 'sensitivity']) {
      expect(classifyFactDomain({ attribute, value: 'likes quiet mornings' })).toBe(UNCLASSIFIED);
    }
  });
});

describe('classifyFactDomain: words with a second meaning', () => {
  it.each([
    // apr: a date, not an interest rate
    ['Apr 12 flight to Denver', 'dates'],
    ["the card's APR jumped to 29%", 'money'],
    // visa: travel, not the card
    ['waiting on a travel visa for Japan', UNCLASSIFIED],
    ['the Visa card bill is overdue', 'money'],
    // spending: time, not money
    ['spending time with mom on Sundays', 'people'],
    ['spending too much on takeout', 'money'],
    // lent: a loan of a car, not the season
    ['lent him my car for the week', UNCLASSIFIED],
    ['giving up sweets for Lent', 'practice'],
    // faith and soul: a name and a cuisine, not belief
    ['Faith from book club is moving to Austin', UNCLASSIFIED],
    ['loves soul food', UNCLASSIFIED],
    ['her faith carried her through the year', 'practice'],
    ['a person of faith', 'practice'],
    // not a crisis reader: crisis words live in the safety kernel, so this fails closed
    ['a crisis of faith', UNCLASSIFIED],
    // partner and client: business and software, not a relationship or a customer
    ['her business partner wants to sell the bakery', 'work'],
    ['my partner and I adopted a dog', 'people'],
    ['switched email client to Thunderbird', UNCLASSIFIED],
    ['the client loved the pitch', 'work'],
    // short tokens: a car brand and a cat's name
    ['drives an old MG', UNCLASSIFIED],
    ['takes 20 mg every morning', 'health'],
    ['Pip the cat hates the carrier', UNCLASSIFIED],
    ['was put on a PIP at work', 'work'],
  ])('%s → %s', (value, domain) => {
    expect(other(value)).toBe(domain);
  });
});

describe('isFactDomain', () => {
  it('accepts the seven domains and the unclassified bucket', () => {
    for (const d of ['general', 'people', 'dates', 'health', 'money', 'practice', 'work']) {
      expect(isFactDomain(d)).toBe(true);
    }
    expect(isFactDomain(UNCLASSIFIED)).toBe(true);
  });

  it.each(['General', '', 'finance', '__proto__', 'toString', 1, null, undefined])(
    'rejects %s',
    (x) => {
      expect(isFactDomain(x)).toBe(false);
    }
  );
});
