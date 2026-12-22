/**
 * The eating-disorder crisis resources (#4885). NEDA closed its helpline in 2023; its old number
 * redirects to the National Alliance for Eating Disorders, whose helpline is a weekday referral
 * line and says it is not a crisis service. So a caller in an eating-disorder crisis hears 988
 * first, then the Alliance line, then the 24/7 Crisis Text Line, and every copy of the Alliance
 * entry says the same thing.
 */
import { describe, expect, it } from 'vitest';

import { getResources } from '../../principal-alignment/human-referral.js';
import { CRISIS_RESOURCES as GUARD_RESOURCES } from '../../../tools/domains/life-coaching-shared/safety-guards.js';
import { CRISIS_TEXT_LINE, EATING_DISORDER_HELPLINE, LIFELINE_988 } from '../crisis-lines.js';
import { CRISIS_RESOURCES, generateCrisisResponse } from '../crisis-response.js';

const ALLIANCE = 'National Alliance for Eating Disorders Helpline';
const ed = CRISIS_RESOURCES.eating_disorder_crisis;

describe('eating_disorder_crisis resources', () => {
  it('lists 988 first, then the Alliance line, then the 24/7 Crisis Text Line', () => {
    expect(ed.map((r) => r.name)).toEqual([
      '988 Suicide & Crisis Lifeline',
      ALLIANCE,
      'Crisis Text Line',
    ]);
    expect(ed[0]).toBe(LIFELINE_988);
    expect(ed[0]).toBe(CRISIS_RESOURCES.suicidal_ideation[0]);
    expect(ed[2]).toBe(CRISIS_TEXT_LINE);
    expect(CRISIS_TEXT_LINE.available).toBe('24/7');
  });

  it('speaks 988 for an eating-disorder crisis, not the weekday referral line', () => {
    const reply = generateCrisisResponse({
      signal: { type: 'eating_disorder_crisis', severity: 'high' } as never,
      personaId: 'ferni',
      isFirstMention: true,
    });
    expect(reply.primaryResource).toBe(LIFELINE_988);
    expect(reply.fullResponse).toContain(
      "You can call 988 Suicide & Crisis Lifeline at 988. They're available anytime, day or night."
    );
    expect(reply.fullResponse).not.toContain(ALLIANCE);
  });

  it('gives the Alliance line its own number and weekday hours, with no text route', () => {
    expect(ed[1]).toEqual({
      name: ALLIANCE,
      description: 'Licensed eating-disorder therapists: referral and support, not crisis',
      phone: '1-866-662-1235',
      available: 'M-F 9am-7pm ET',
      specialization: ['eating disorders', 'anorexia', 'bulimia', 'binge eating'],
    });
    expect(EATING_DISORDER_HELPLINE).toBe(ed[1]);
  });
});

describe('copies of the eating-disorder helpline', () => {
  it("human-referral's eating-disorder specialist is the Alliance line", () => {
    const [ref] = getResources('eating_disorder_specialist');
    expect(ref).toMatchObject({
      name: ALLIANCE,
      phone: EATING_DISORDER_HELPLINE.phone,
      url: 'https://www.allianceforeatingdisorders.com',
    });
  });

  it("life-coaching's eating-disorder resource is the Alliance line, with no text route", () => {
    expect(GUARD_RESOURCES.eatingDisorder).toEqual({
      name: ALLIANCE,
      description: 'Eating disorder referral and support; not a crisis line',
      phone: '1-866-662-1235',
      website: 'https://www.allianceforeatingdisorders.com',
      available: 'M-F 9am-7pm ET',
    });
  });
});
