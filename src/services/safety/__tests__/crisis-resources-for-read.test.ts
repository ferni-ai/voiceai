import { describe, expect, it, vi } from 'vitest';

const { logError } = vi.hoisted(() => ({ logError: vi.fn() }));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...real,
    createLogger: (...args: Parameters<typeof real.createLogger>) => {
      const logger = real.createLogger(...args);
      return new Proxy(logger, {
        get: (target, prop, receiver) =>
          prop === 'error'
            ? (...a: unknown[]) => logError(...a)
            : Reflect.get(target, prop, receiver),
      });
    },
  };
});

import { detectCrisis } from '../crisis-detection.js';
import { LIFELINE_988, SUBSTANCE_HELPLINE } from '../crisis-lines.js';
import { firstNamed, resourcesForRead } from '../crisis-resources-for-read.js';
import { CRISIS_RESOURCES, generateCrisisResponse } from '../crisis-response.js';

const NINE_ONE_ONE = '911';
const LIFELINE = '988 Suicide & Crisis Lifeline';
const POISON = 'Poison Control';
const SAMHSA = 'SAMHSA National Helpline';

function read(text: string) {
  const { primary } = detectCrisis(text);
  if (!primary) throw new Error(`no crisis read for "${text}"`);
  const response = generateCrisisResponse({
    signal: primary,
    personaId: 'ferni',
    isFirstMention: true,
  });
  return { primary, response };
}

function namesRead(text: string): string[] {
  const { response } = read(text);
  return [response.primaryResource, ...(response.additionalResources ?? [])].map(
    (r) => r?.name ?? '-'
  );
}

describe('crisis lines read for a critical substance crisis', () => {
  it.each(['I took too many pills', 'I took too much'])(
    '"%s" reads 911, then 988, then Poison Control, then SAMHSA',
    (text) => {
      expect(read(text).primary).toMatchObject({ type: 'substance_crisis', severity: 'critical' });
      expect(namesRead(text)).toEqual([NINE_ONE_ONE, LIFELINE, POISON, SAMHSA]);
    }
  );

  it("reads the table's own 911 and 988 entries, not copies", () => {
    const { response } = read('I took too many pills');
    expect(response.primaryResource).toBe(firstNamed(CRISIS_RESOURCES, NINE_ONE_ONE));
    expect(response.additionalResources?.[0]).toBe(LIFELINE_988);
    expect(response.fullResponse).toContain('You can call 911 if someone is in danger right now.');
  });

  it('keeps 988 first for an overdose read as suicidal', () => {
    expect(read('I took a handful of pills').primary.type).toBe('suicidal_ideation');
    expect(namesRead('I took a handful of pills')[0]).toBe(LIFELINE);
  });

  it('leaves a non-critical substance crisis exactly as before', () => {
    const { primary, response } = read("I can't stop drinking");
    expect(primary).toMatchObject({ type: 'substance_crisis', severity: 'high' });
    expect(response.primaryResource).toBe(SUBSTANCE_HELPLINE);
    expect(response.additionalResources).toBeUndefined();
    expect(resourcesForRead(CRISIS_RESOURCES, 'substance_crisis', 'high')).toBe(
      CRISIS_RESOURCES.substance_crisis
    );
  });

  it('finds all four lines by name in CRISIS_RESOURCES, each with a phone number', () => {
    for (const name of [NINE_ONE_ONE, LIFELINE, POISON, SAMHSA]) {
      expect(firstNamed(CRISIS_RESOURCES, name)?.phone, name).toBeTruthy();
    }
  });

  it('still reads every line it finds, and logs one error naming only the missing line', () => {
    logError.mockClear();
    const without911 = {
      ...CRISIS_RESOURCES,
      elder_abuse: CRISIS_RESOURCES.elder_abuse.filter((r) => r.name !== NINE_ONE_ONE),
    };
    const lines = resourcesForRead(without911, 'substance_crisis', 'critical');
    expect(lines.map((r) => r.name)).toEqual([LIFELINE, POISON, SAMHSA]);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0]?.[0]).toEqual({ missing: [NINE_ONE_ONE] });
  });
});
