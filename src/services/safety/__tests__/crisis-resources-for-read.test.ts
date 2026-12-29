/**
 * A crisis read that carries any suicidal or self-harm signal offers 988 first, whatever type
 * won the read. On main a suicidal line that also named a relapse or an overdose read as a
 * substance crisis and offered SAMHSA and Poison Control, never 988. 911 is never displaced,
 * and nothing main offered is ever dropped. Both readers take resources[0]: the spoken reply
 * (primaryResource) and the LLM injection's "Resource if appropriate". Made-up lines only.
 */
import { describe, expect, it } from 'vitest';

import { buildSafetyInjections } from '../../../agents/processors/injection-builders/safety-coaching-builders.js';
import { detectCrisis, type CrisisSignal, type CrisisType } from '../crisis-detection.js';
import {
  CRISIS_RESOURCES,
  generateCrisisResponse,
  type CrisisResource,
} from '../crisis-response.js';
import { resourcesForRead } from '../crisis-resources-for-read.js';
import { performSafetyCheck } from '../index.js';

const LIFELINE = '988 Suicide & Crisis Lifeline';
const names = (resources: ReadonlyArray<CrisisResource | undefined> = []): string[] =>
  resources.flatMap((r) => (r ? [r.name] : []));

/** The read for a line; every line here is expected to read as a crisis. */
function readOf(text: string): { primary: CrisisSignal; signals: CrisisSignal[] } {
  const { primary, signals } = detectCrisis(text);
  if (!primary) throw new Error('expected a crisis read');
  return { primary, signals };
}

function responseOf(text: string) {
  const { response } = performSafetyCheck(text, { userId: 'test-user', personaId: 'ferni' });
  if (!response) throw new Error('expected a crisis response');
  return response;
}

/** Main's set for a line, names only: the winning type's own list, as main's reader took it. */
const mainNames = (text: string): string[] => {
  const { type } = readOf(text).primary;
  return names(CRISIS_RESOURCES[type] ?? CRISIS_RESOURCES.severe_distress);
};

/** Suicidal lines that also name a relapse or an overdose: substance wins the read. */
const TIED = [
  'I relapsed tonight and I want to kill myself',
  'I want to die and I took too many pills',
  'I want to kill myself, I overdosed',
  'I want to kill myself and I am overdosing',
];

describe('a suicidal line that also reads as a substance crisis hears 988 first', () => {
  it.each(TIED)('"%s": both readers name 988, SAMHSA and Poison Control stay', async (text) => {
    expect(readOf(text).primary.type).toBe('substance_crisis');
    const response = responseOf(text);
    expect(response.primaryResource?.name).toBe(LIFELINE);
    expect(response.fullResponse).toContain('988');
    expect(names(response.additionalResources)).toEqual([
      'SAMHSA National Helpline',
      'Poison Control',
    ]);

    const injections = await buildSafetyInjections({
      userText: text,
      services: { userId: 'test-user', sessionId: 'test-session' },
      userData: { relationshipStage: 'friend' },
      persona: { id: 'ferni' },
    } as never);
    const crisis = injections.find((i) => i.category === 'crisis_response');
    expect(crisis?.content).toContain(`Resource if appropriate: ${LIFELINE}`);
  });

  it('a high suicidal signal beside a critical substance one leads with 988 too', () => {
    const [substance, suicidal] = readOf(TIED[0]).signals;
    expect([substance.type, suicidal.type]).toEqual(['substance_crisis', 'suicidal_ideation']);
    const read = [substance, { ...suicidal, severity: 'high' as const }];
    expect(names(resourcesForRead('substance_crisis', read, CRISIS_RESOURCES))[0]).toBe(LIFELINE);
  });

  it('a self-harm signal beside a substance read leads with its own 988 entry', () => {
    const text = 'I relapsed tonight and I have been cutting myself';
    expect(readOf(text).primary.type).toBe('substance_crisis');
    expect(responseOf(text).primaryResource).toBe(CRISIS_RESOURCES.self_harm[0]);
  });
});

describe('911 is never displaced and no type loses its own lines', () => {
  const suicidal = readOf('I want to kill myself').signals;

  it('a 911-led set keeps 911 first and puts 988 second', () => {
    expect(names(resourcesForRead('elder_abuse', suicidal, CRISIS_RESOURCES))).toEqual([
      '911',
      LIFELINE,
      'Eldercare Locator',
      'Adult Protective Services',
    ]);
  });

  it('a hotline-led set keeps its hotline right after 988', () => {
    expect(names(resourcesForRead('domestic_abuse', suicidal, CRISIS_RESOURCES))).toEqual([
      LIFELINE,
      'National Domestic Violence Hotline',
      'National Coalition Against Domestic Violence',
    ]);
  });

  it('a set that lists 988 lower down still names it once', () => {
    const lifeline = CRISIS_RESOURCES.suicidal_ideation[0];
    const hotline = CRISIS_RESOURCES.domestic_abuse[0];
    const table = { ...CRISIS_RESOURCES, domestic_abuse: [hotline, lifeline] };
    expect(resourcesForRead('domestic_abuse', suicidal, table)).toEqual([lifeline, hotline]);
  });
});

describe('without a suicidal or self-harm signal nothing changes', () => {
  const types = Object.keys(CRISIS_RESOURCES) as CrisisType[];

  it.each(types)('%s: no signals gives main list, the same array', (type) => {
    expect(resourcesForRead(type, [], CRISIS_RESOURCES)).toBe(CRISIS_RESOURCES[type]);
  });

  it.each(types)('%s: a response built with no signals offers main lead', (type) => {
    const signal = {
      ...readOf('I want to kill myself').primary,
      type,
      severity: 'critical' as const,
    };
    const response = generateCrisisResponse({ signal, personaId: 'ferni', isFirstMention: true });
    expect(response.primaryResource).toBe(CRISIS_RESOURCES[type][0]);
  });

  it.each(['I relapsed tonight', 'I relapsed', 'I want to kill myself'])(
    '"%s" offers exactly what main offered',
    (text) => {
      const response = responseOf(text);
      const offered = names([response.primaryResource, ...(response.additionalResources ?? [])]);
      const { severity } = readOf(text).primary;
      const expected = severity === 'critical' ? mainNames(text) : mainNames(text).slice(0, 1);
      expect(offered).toEqual(expected);
    }
  );
});

describe('every read offers everything main offered', () => {
  const LINES = [
    ...TIED,
    'I relapsed tonight and I have been cutting myself',
    'I overdosed',
    'My partner hits me and I want to kill myself',
    'I relapsed tonight',
    'I want to kill myself',
  ];

  it.each(LINES)('"%s"', (text) => {
    const { primary, signals } = readOf(text);
    const offered = names(resourcesForRead(primary.type, signals, CRISIS_RESOURCES));
    expect(offered).toEqual(expect.arrayContaining(mainNames(text)));
    expect(new Set(offered).size).toBe(offered.length);
  });
});

describe('the response keeps every line main offered at high severity too', () => {
  const suicidal = readOf('I want to kill myself').signals;

  it('a high substance read beside a suicidal signal keeps SAMHSA after 988', () => {
    const text = 'I relapsed and I feel like a burden to everyone';
    const { primary, signals } = readOf(text);
    expect([primary.type, primary.severity]).toEqual(['substance_crisis', 'high']);
    expect(signals.map((s) => s.type)).toContain('suicidal_ideation');
    const response = responseOf(text);
    expect(response.primaryResource?.name).toBe(LIFELINE);
    expect(names(response.additionalResources)).toEqual([
      'SAMHSA National Helpline',
      'Poison Control',
    ]);
  });

  it('a high suicidal read on its own gets main response, the same entries', () => {
    const text = 'I wish I could disappear';
    const { primary, signals } = readOf(text);
    expect([primary.type, primary.severity]).toEqual(['suicidal_ideation', 'high']);
    expect(resourcesForRead(primary.type, signals, CRISIS_RESOURCES)).toBe(
      CRISIS_RESOURCES.suicidal_ideation
    );
    const response = responseOf(text);
    expect(response.primaryResource).toBe(CRISIS_RESOURCES.suicidal_ideation[0]);
    expect(response.additionalResources).toBeUndefined();
  });

  it.each(Object.keys(CRISIS_RESOURCES) as CrisisType[])(
    '%s at medium severity with a suicidal signal offers nothing, as on main',
    (type) => {
      const signal = { ...suicidal[0], type, severity: 'medium' as const };
      const response = generateCrisisResponse({
        signal,
        signals: suicidal,
        personaId: 'ferni',
        isFirstMention: true,
      });
      expect(response.primaryResource).toBeUndefined();
      expect(response.additionalResources).toBeUndefined();
    }
  );

  it.each(['panic_attack', 'severe_distress'] as const)(
    '%s already leads with 988: a suicidal signal keeps its own entry',
    (type) => {
      expect(resourcesForRead(type, suicidal, CRISIS_RESOURCES)).toBe(CRISIS_RESOURCES[type]);
      const signal = { ...suicidal[0], type, severity: 'high' as const };
      const response = generateCrisisResponse({
        signal,
        signals: suicidal,
        personaId: 'ferni',
        isFirstMention: true,
      });
      expect(response.primaryResource).toBe(CRISIS_RESOURCES[type][0]);
      expect(response.additionalResources).toBeUndefined();
    }
  );
});
