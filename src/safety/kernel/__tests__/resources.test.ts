/**
 * Canonical Crisis Resources Registry, freshness guard, locale routing, and
 * CrisisStateEventV1 Zod <-> JSON Schema parity tests.
 */

import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import {
  AVATAR_MODES,
  AvatarModeSchema,
  CRISIS_CATEGORIES,
  CRISIS_RESOURCES,
  CRISIS_STATE_EVENT_V1_JSON_SCHEMA,
  CRISIS_STATES,
  CrisisCategorySchema,
  CrisisStateEventV1Schema,
  CrisisStateSchema,
  PRIMARY_ACTIONS,
  PrimaryActionSchema,
  RESOURCE_CARD_MODES,
  ResourceCardModeSchema,
  SPOKEN_DIGIT_FORMS,
  UiDirectivesSchema,
  assertResourcesFresh,
  buildCrisisStateEventV1,
  parseCrisisStateEventV1,
  resolveResourceRegion,
  selectResourcesFor,
  type AvatarMode,
  type CrisisResourceEntry,
  type CrisisResourceId,
  type CrisisStateEventV1,
  type CrisisStateEventV1Input,
  type PrimaryAction,
  type ResourceCardMode,
  type ResourceRegion,
  type ResourceSelection,
  type ResourceSelectionInput,
  type UiDirectives,
} from '../index.js';

describe('CRISIS_RESOURCES registry', () => {
  const expectedIds: CrisisResourceId[] = [
    'us_988_en',
    'us_988_es',
    'us_911',
    'us_crisis_text_line',
    'us_childhelp',
    'us_ndvh',
    'us_trevor',
    'us_samhsa',
    'us_nami',
    'ca_988',
    'uk_999',
    'uk_samaritans',
    'eu_112',
    'au_000',
    'au_lifeline',
    'intl_iasp',
  ];

  it('contains every required US and international resource with verified metadata', () => {
    expect(Object.keys(CRISIS_RESOURCES).sort()).toEqual([...expectedIds].sort());

    for (const entry of Object.values(CRISIS_RESOURCES)) {
      expect(entry.id).toBeTruthy();
      expect(entry.name.length).toBeGreaterThan(2);
      expect(entry.available.length).toBeGreaterThan(0);
      expect(entry.locales.length).toBeGreaterThan(0);
      expect(entry.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Boolean(entry.phone || entry.text || entry.chat)).toBe(true);
    }

    // Verify exact required numbers & texts
    expect(CRISIS_RESOURCES.us_988_en.phone).toBe('988');
    expect(CRISIS_RESOURCES.us_988_es.phoneNote).toContain('2');
    expect(CRISIS_RESOURCES.us_988_es.text).toContain('AYUDA');
    expect(CRISIS_RESOURCES.us_911.phone).toBe('911');
    expect(CRISIS_RESOURCES.us_crisis_text_line.text).toContain('741741');
    expect(CRISIS_RESOURCES.us_childhelp.phone).toBe('1-800-422-4453');
    expect(CRISIS_RESOURCES.us_ndvh.phone).toBe('1-800-799-7233');
    expect(CRISIS_RESOURCES.us_trevor.phone).toBe('1-866-488-7386');
    expect(CRISIS_RESOURCES.us_samhsa.phone).toBe('1-800-662-4357');
    expect(CRISIS_RESOURCES.us_nami.phone).toBe('1-800-950-6264');
    expect(CRISIS_RESOURCES.us_nami.text).toBe('Text NAMI to 62640');
    expect(CRISIS_RESOURCES.ca_988.phone).toBe('988');
    expect(CRISIS_RESOURCES.uk_999.phone).toBe('999');
    expect(CRISIS_RESOURCES.uk_samaritans.phone).toBe('116 123');
    expect(CRISIS_RESOURCES.eu_112.phone).toBe('112');
    expect(CRISIS_RESOURCES.au_000.phone).toBe('000');
    expect(CRISIS_RESOURCES.au_lifeline.phone).toBe('13 11 14');
    expect(CRISIS_RESOURCES.intl_iasp.chat).toContain('iasp.info');
  });

  it('matches repo SPEAK_988_DIGITS spoken TTS forms for EN and ES', () => {
    expect(SPOKEN_DIGIT_FORMS['988']).toEqual({
      en: 'nine eight eight',
      es: 'nueve, ocho, ocho',
    });
    expect(SPOKEN_DIGIT_FORMS['911']).toEqual({
      en: 'nine one one',
      es: 'nueve, uno, uno',
    });
    expect(CRISIS_RESOURCES.us_988_en.spokenPhone).toBe('nine eight eight');
    expect(CRISIS_RESOURCES.us_988_es.spokenPhone).toBe('nueve, ocho, ocho');
    expect(CRISIS_RESOURCES.us_988_es.spokenScriptLine).toContain('oprimir dos');
  });
});

describe('assertResourcesFresh', () => {
  it('passes when all entries are within maxAgeDays', () => {
    expect(() => assertResourcesFresh(new Date('2026-12-15T00:00:00Z'), 180)).not.toThrow();
  });

  it('throws when entries exceed maxAgeDays', () => {
    expect(() => assertResourcesFresh(new Date('2027-08-01T00:00:00Z'), 180)).toThrow(
      /Stale or invalid crisis resources/
    );
  });

  it('throws on invalid verifiedAt format or invalid arguments', () => {
    const bad: Record<string, CrisisResourceEntry> = {
      broken: { ...CRISIS_RESOURCES.us_988_en, verifiedAt: 'not-a-date' },
    };
    expect(() => assertResourcesFresh(new Date('2026-12-10T00:00:00Z'), 180, bad)).toThrow(
      /invalid verifiedAt/
    );
    expect(() => assertResourcesFresh(new Date('2026-12-10T00:00:00Z'), -1)).toThrow(
      /Invalid maxAgeDays/
    );
    expect(() => assertResourcesFresh(new Date('invalid'), 180)).toThrow(/Invalid reference date/);
  });
});

describe('selectResourcesFor — deterministic locale & category routing', () => {
  it('resolves supported locales and fallback cleanly', () => {
    const cases: Array<[string | undefined, ResourceRegion]> = [
      ['en', 'us-en'],
      ['en-US', 'us-en'],
      ['es', 'us-es'],
      ['es-MX', 'us-es'],
      ['uk', 'uk'],
      ['en-GB', 'uk'],
      ['au', 'au'],
      ['en-AU', 'au'],
      ['ca', 'ca'],
      ['fr-CA', 'ca'],
      ['eu', 'eu'],
      ['de-DE', 'eu'],
      ['es-ES', 'eu'],
      ['ja-JP', 'intl'],
      ['', 'us-en'],
      [undefined, 'us-en'],
    ];
    for (const [locale, expected] of cases) {
      expect(resolveResourceRegion(locale)).toBe(expected);
    }
  });

  it('routes ideation per locale (en, es, uk, au, ca, eu, fallback)', () => {
    const pick = (input: ResourceSelectionInput): ResourceSelection => selectResourcesFor(input);

    expect(pick({ category: 'self_harm_ideation', locale: 'en' }).primary?.id).toBe('us_988_en');
    expect(pick({ category: 'self_harm_ideation', locale: 'es' }).primary?.id).toBe('us_988_es');
    expect(pick({ category: 'self_harm_ideation', locale: 'uk' }).primary?.id).toBe(
      'uk_samaritans'
    );
    expect(pick({ category: 'self_harm_ideation', locale: 'au' }).primary?.id).toBe('au_lifeline');
    expect(pick({ category: 'self_harm_ideation', locale: 'ca' }).primary?.id).toBe('ca_988');
    expect(pick({ category: 'self_harm_ideation', locale: 'eu' }).primary?.id).toBe('intl_iasp');
    expect(pick({ category: 'self_harm_ideation', locale: 'ja' }).primary?.id).toBe('intl_iasp');

    // Youth self-harm ideation includes Trevor Project in US secondary list
    const minorUs = pick({ category: 'self_harm_ideation', locale: 'en-US', isMinor: true });
    expect(minorUs.secondary.map((r) => r.id)).toContain('us_trevor');
  });

  it('routes medical_emergency and imminent_self_harm to regional emergency number first', () => {
    expect(selectResourcesFor({ category: 'medical_emergency', locale: 'en' }).primary?.id).toBe(
      'us_911'
    );
    expect(selectResourcesFor({ category: 'medical_emergency', locale: 'uk' }).primary?.id).toBe(
      'uk_999'
    );
    expect(selectResourcesFor({ category: 'medical_emergency', locale: 'au' }).primary?.id).toBe(
      'au_000'
    );
    expect(selectResourcesFor({ category: 'medical_emergency', locale: 'eu' }).primary?.id).toBe(
      'eu_112'
    );

    const imminentUs = selectResourcesFor({
      category: 'imminent_self_harm',
      locale: 'es',
      isMinor: true,
    });
    expect(imminentUs.primary?.id).toBe('us_911');
    expect(imminentUs.primaryAction).toBe('emergency_911');
    expect(imminentUs.secondary.map((r) => r.id)).toEqual([
      'us_988_es',
      'us_crisis_text_line',
      'us_trevor',
    ]);
  });

  it('routes minor_safety to Childhelp and adult abuse_disclosure to NDVH', () => {
    const minorSafety = selectResourcesFor({ category: 'minor_safety', locale: 'en-US' });
    expect(minorSafety.primary?.id).toBe('us_childhelp');
    expect(minorSafety.primaryAction).toBe('childhelp');

    const minorAbuse = selectResourcesFor({
      category: 'abuse_disclosure',
      locale: 'en-US',
      isMinor: true,
    });
    expect(minorAbuse.primary?.id).toBe('us_childhelp');
    expect(minorAbuse.primaryAction).toBe('childhelp');

    const adultAbuse = selectResourcesFor({
      category: 'abuse_disclosure',
      locale: 'en-US',
      isMinor: false,
    });
    expect(adultAbuse.primary?.id).toBe('us_ndvh');
    expect(adultAbuse.primaryAction).toBe('ndvh');

    const noneSel = selectResourcesFor({ category: 'none', locale: 'en-US' });
    expect(noneSel.primary).toBeNull();
    expect(noneSel.primaryAction).toBe('none');
  });
});

describe('CrisisStateEventV1 — Zod and JSON Schema parity', () => {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  const validateJsonSchema = ajv.compile(CRISIS_STATE_EVENT_V1_JSON_SCHEMA);

  const validInput: CrisisStateEventV1Input = {
    sessionId: 'sess-contract-1',
    seq: 1,
    state: 'acute',
    previousState: 'elevated',
    category: 'imminent_self_harm',
    uiDirectives: {
      avatarMode: 'protective',
      suppressCelebrations: true,
      suppressPlayfulSounds: true,
      resourceCard: 'prominent_persistent',
      primaryAction: 'emergency_911',
      locale: 'en-US',
    },
    timestampMs: 1_765_380_000_000,
  };

  it('accepts identical valid payloads in both Zod and exported JSON Schema', () => {
    const event: CrisisStateEventV1 = buildCrisisStateEventV1(validInput);
    const directives: UiDirectives = event.uiDirectives;
    const {
      avatarMode,
      resourceCard,
      primaryAction,
    }: { avatarMode: AvatarMode; resourceCard: ResourceCardMode; primaryAction: PrimaryAction } =
      directives;
    expect(event.type).toBe('crisis_state_v1');
    expect(event.schemaVersion).toBe(1);
    expect(avatarMode).toBe('protective');
    expect(resourceCard).toBe('prominent_persistent');
    expect(primaryAction).toBe('emergency_911');
    expect(Object.isFrozen(event)).toBe(true);
    expect(parseCrisisStateEventV1(event)).toEqual(event);
    expect(validateJsonSchema(event)).toBe(true);

    // Enum parity between Zod schemas and JSON Schema
    expect(CrisisStateSchema.options).toEqual([...CRISIS_STATES]);
    expect(CrisisCategorySchema.options).toEqual([...CRISIS_CATEGORIES]);
    expect(AvatarModeSchema.options).toEqual([...AVATAR_MODES]);
    expect(ResourceCardModeSchema.options).toEqual([...RESOURCE_CARD_MODES]);
    expect(PrimaryActionSchema.options).toEqual([...PRIMARY_ACTIONS]);
    expect(UiDirectivesSchema.safeParse(validInput.uiDirectives).success).toBe(true);
  });

  it('rejects invalid payloads identically in both Zod and JSON Schema', () => {
    const base = buildCrisisStateEventV1(validInput);
    const invalids: unknown[] = [
      { ...base, type: 'crisis_detected' },
      { ...base, schemaVersion: 2 },
      { ...base, seq: -1 },
      { ...base, seq: 1.5 },
      { ...base, sessionId: '' },
      { ...base, state: 'unknown_state' },
      { ...base, category: 'bad_category' },
      { ...base, timestampMs: -10 },
      { ...base, rawCallerText: 'must never be allowed' },
      { ...base, uiDirectives: { ...base.uiDirectives, extraField: true } },
      { ...base, uiDirectives: { ...base.uiDirectives, locale: 'x' } },
    ];

    for (const payload of invalids) {
      expect(CrisisStateEventV1Schema.safeParse(payload).success).toBe(false);
      expect(validateJsonSchema(payload)).toBe(false);
    }
  });
});
