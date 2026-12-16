/**
 * Unit tests for src/memory/ontology/domain/{primitives,entity}.ts:
 * - All 10 CoreEntityTypes + openLabels + shared ontology value objects
 * - Unicode-safe C2 resolution (Cyrillic, Arabic + harakat, CJK, Japanese, Hangul, Latin diacritics)
 * - 100% rejection of pronouns, relative/calendar times, numbers, placeholders, fillers, requests,
 *   role labels (#1920), and persona canon (#4799)
 * - Strict runtime schema parsing (unknown fields, self-redirect, malformed timestamps)
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  CORE_ENTITY_TYPES,
  ONTOLOGY_SCHEMA_VERSION,
  asClaimId,
  asConceptId,
  asEntityId,
  buildEntitySearchTokens,
  createDefaultSalienceState,
  entityRejectionReason,
  foldUnicodeKey,
  isValidEntityName,
  isValidOntologyId,
  normalizeOpenLabel,
  parseBeliefPosterior,
  parseBiTemporalWindow,
  parseEntityId,
  parseExternalUriLink,
  parseOpenLabel,
  parseProvenanceSpan,
  parseSalienceState,
  resolveEntityKey,
  toOntologyEntity,
  type CoreEntityType,
} from '../index.js';

const NOW = '2026-12-09T12:00:00.000Z';

function validEntityDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    userId: 'u-sam-rivera',
    type: 'person',
    canonicalKey: 'person:mia',
    canonicalName: 'Mia',
    aliases: ['sister'],
    searchTokens: ['mia', 'sister'],
    conceptIds: ['cnc_core:person'],
    openLabels: [
      {
        label: 'marathon-training',
        conceptId: 'cnc_core:fitness',
        confidence: 0.9,
        evidenceClaimIds: ['clm_01'],
        addedAt: NOW,
      },
    ],
    domains: ['people'],
    sensitivity: 'ordinary',
    externalUris: [
      {
        uri: 'uri:contacts:ios:9f2a',
        provider: 'contacts',
        linkedAt: NOW,
        confidence: 0.95,
      },
    ],
    embedding: [0.1, -0.2, 0.3],
    salience: createDefaultSalienceState(NOW),
    mergedIntoId: null,
    mergedFromIds: [],
    sourceRefs: ['dynamic_facts:df_1'],
    createdAt: NOW,
    updatedAt: NOW,
    forgottenAt: null,
    ...overrides,
  };
}

describe('ontology primitives', () => {
  it('validates opaque branded IDs and rejects path traversal or whitespace', () => {
    expect(isValidOntologyId('ent_01JHABC123')).toBe(true);
    expect(isValidOntologyId('self')).toBe(true);
    expect(isValidOntologyId('cnc_core:person')).toBe(true);
    expect(parseEntityId('ent_abc')).toBe(asEntityId('ent_abc'));

    for (const bad of ['', '  ', 'ent/nested', '../other', 'a..b', 'has space', 'ent$bad']) {
      expect(isValidOntologyId(bad), JSON.stringify(bad)).toBe(false);
      expect(parseEntityId(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(() => asEntityId('../escape')).toThrow();
  });

  it('strictly parses BiTemporalWindow, ProvenanceSpan, BeliefPosterior, ExternalUriLink, SalienceState', () => {
    const bt = parseBiTemporalWindow({
      validFrom: '2026-12-01T00:00:00.000Z',
      validTo: '2026-12-31T00:00:00.000Z',
      eventDate: '2026-12-15',
      recordedAt: NOW,
      supersededAt: null,
      lastConfirmedAt: NOW,
      callerTimeZone: 'America/New_York',
      temporalCertainty: 'exact',
    });
    expect(bt?.eventDate).toBe('2026-12-15');
    // Inverted validTo < validFrom rejected
    expect(
      parseBiTemporalWindow({
        validFrom: '2026-12-31T00:00:00.000Z',
        validTo: '2026-12-01T00:00:00.000Z',
        eventDate: null,
        recordedAt: NOW,
        supersededAt: null,
        lastConfirmedAt: NOW,
        callerTimeZone: null,
        temporalCertainty: 'exact',
      })
    ).toBeNull();
    // Invalid calendar day rejected
    expect(
      parseBiTemporalWindow({
        validFrom: null,
        validTo: null,
        eventDate: '2026-02-30',
        recordedAt: NOW,
        supersededAt: null,
        lastConfirmedAt: NOW,
        callerTimeZone: null,
        temporalCertainty: 'approximate',
      })
    ).toBeNull();

    const span = parseProvenanceSpan({
      speaker: 'caller',
      personaId: 'ferni',
      sourceKind: 'voice_turn',
      sessionId: 'sess_1',
      turnId: 'turn_4',
      utteredAt: NOW,
      charSpan: [0, 18],
      quoteHash: 'sha256_abc',
      quotePreview: 'My sister Mia runs',
      externalUri: null,
      kind: 'evidence',
    });
    expect(span?.speaker).toBe('caller');
    expect(parseProvenanceSpan({ ...span, extraField: true })).toBeNull();

    const belief = parseBeliefPosterior({
      mean: 0.85,
      variance: 0.04,
      observationCount: 3,
      calibrationBucket: 'direct_confirmed',
    });
    expect(belief?.mean).toBe(0.85);
    expect(parseBeliefPosterior({ ...belief, variance: 0.5 })).toBeNull();

    expect(
      parseExternalUriLink({
        uri: 'uri:gcal:primary:evt42',
        provider: 'google_calendar',
        linkedAt: NOW,
        confidence: 1,
      })
    ).not.toBeNull();
    expect(
      parseExternalUriLink({
        uri: 'uri:bad',
        provider: 'unknown_provider',
        linkedAt: NOW,
        confidence: 1,
      })
    ).toBeNull();

    expect(parseSalienceState(createDefaultSalienceState(NOW))).not.toBeNull();
    expect(parseSalienceState({ ...createDefaultSalienceState(NOW), stabilityDays: 0 })).toBeNull();
  });

  it('normalizes and validates openLabels', () => {
    expect(normalizeOpenLabel('Marathon Training!')).toBe('marathon-training');
    expect(normalizeOpenLabel('  caregiver_burnout  ')).toBe('caregiver-burnout');
    expect(normalizeOpenLabel('   ---   ')).toBeNull();

    const valid = parseOpenLabel({
      label: 'marathon-training',
      conceptId: asConceptId('cnc_core:fitness'),
      confidence: 0.88,
      evidenceClaimIds: [asClaimId('clm_1')],
      addedAt: NOW,
    });
    expect(valid?.label).toBe('marathon-training');
    // Unnormalized label rejected by strict parser
    expect(parseOpenLabel({ ...valid, label: 'Marathon Training' })).toBeNull();
  });
});

describe('10 CoreEntityTypes & openLabels', () => {
  const examples: ReadonlyArray<[CoreEntityType, string]> = [
    ['self', 'self'],
    ['person', 'Sam Rivera'],
    ['organization', 'Northwind Health'],
    ['place', 'Austin'],
    ['event', 'Spring Half Marathon'],
    ['goal', 'Run a sub-2-hour half marathon'],
    ['commitment', 'Call Mia on Sunday'],
    ['value', 'Family presence'],
    ['habit_pattern', 'Late-night scrolling when stressed'],
    ['artifact', 'Quarterly Deck'],
    ['project', 'Ferni Ontology v2'],
    ['preference', 'Prefers morning deep work'],
    ['decision', 'Move team to async standups'],
    ['skill', 'Systems architecture'],
    ['stressor_trigger', 'Back-to-back afternoon meetings'],
    ['health_metric', 'Sleep duration 6h'],
    ['financial_account', 'Vanguard Index Fund'],
    ['belief_boundary', 'No work Slack after 8pm'],
    ['pet', 'Biscuit'],
  ];

  it('exposes exactly the 19 canonical core entity types', () => {
    expect(CORE_ENTITY_TYPES).toHaveLength(19);
    expect(new Set(CORE_ENTITY_TYPES).size).toBe(19);
  });

  it.each(examples)('accepts and keys CoreEntityType %s (%s)', (type, name) => {
    expect(isValidEntityName(name, type)).toBe(true);
    const key = resolveEntityKey(type, name);
    expect(key).toBeTruthy();
    if (type === 'self') {
      expect(key).toBe('self');
    } else {
      expect(key?.startsWith(`${type}:`)).toBe(true);
    }

    const parsed = toOntologyEntity(
      type === 'self' ? 'self' : `ent_${type}`,
      validEntityDoc({
        type,
        canonicalKey: key,
        canonicalName: name,
        searchTokens: buildEntitySearchTokens(name),
      })
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.type).toBe(type);
  });
});

describe('Unicode-safe entity resolution (C2)', () => {
  it('preserves Cyrillic, Arabic (with/without harakat), CJK, Japanese, Korean, Devanagari without collisions', () => {
    const scripts: ReadonlyArray<[string, string]> = [
      ['Ольга Петрова', 'person:ольга-петрова'],
      ['Сергей', 'person:сергей'],
      ['محمد العلي', 'person:محمد-العلي'],
      ['مُحَمَّد العلي', 'person:محمد-العلي'],
      ['李明', 'person:李明'],
      ['田中太郎', 'person:田中太郎'],
      ['さくら', 'person:さくら'],
      ['김민수', 'person:김민수'],
      ['रेखा', 'person:रेखा'],
    ];
    for (const [name, expectedKey] of scripts) {
      expect(isValidEntityName(name, 'person'), name).toBe(true);
      expect(resolveEntityKey('person', name), name).toBe(expectedKey);
      expect(buildEntitySearchTokens(name).length, name).toBeGreaterThan(0);
    }
    // Distinct non-Latin names never collapse to the same key
    const distinctKeys = new Set(
      ['Ольга', 'محمد', '李明', '김민수', 'रेखा'].map((n) => resolveEntityKey('person', n))
    );
    expect(distinctKeys.size).toBe(5);
  });

  it('folds Latin diacritics, NFKC equivalents, and German eszett consistently', () => {
    expect(resolveEntityKey('person', 'José García')).toBe('person:jose-garcia');
    expect(resolveEntityKey('person', 'Jose\u0301 Garcia')).toBe('person:jose-garcia');
    expect(resolveEntityKey('person', 'Jose Garcia')).toBe('person:jose-garcia');
    expect(resolveEntityKey('person', 'Zoë')).toBe(resolveEntityKey('person', 'Zoe'));
    expect(foldUnicodeKey('Straße')).toBe(foldUnicodeKey('Strasse'));
    // Preserves Japanese dakuten distinction (が vs か)
    expect(resolveEntityKey('place', 'がっこう')).not.toBe(resolveEntityKey('place', 'かっこう'));
  });

  it('resolves relation mentions through person-key.ts canonically', () => {
    expect(resolveEntityKey('person', 'my mom')).toBe('person:rel:mother');
    expect(resolveEntityKey('person', 'Mom')).toBe('person:rel:mother');
    expect(resolveEntityKey('person', 'Dad')).toBe('person:rel:father');
    expect(resolveEntityKey('person', 'my sister')).toBe('person:rel:sister');
  });
});

describe('junk-entity guard (#1920) & persona canon firewall (#4799)', () => {
  const PRONOUNS = [
    'I',
    'me',
    'my',
    'myself',
    'you',
    'your',
    'he',
    'him',
    'his',
    'she',
    'her',
    'hers',
    'we',
    'us',
    'our',
    'they',
    'them',
    'their',
    'it',
    'its',
    'this',
    'that',
    'these',
    'those',
    'who',
    'what',
  ];

  const TIMES = [
    'Thursday',
    'tomorrow',
    'yesterday',
    'today',
    'tonight',
    'now',
    'later',
    'Monday',
    'Friday',
    'Sunday',
    'morning',
    'afternoon',
    'evening',
    'night',
    'next week',
    'last Thursday',
    'this morning',
    'tomorrow evening',
    'on Friday',
    'every Monday',
    'in 3 days',
    'two weeks ago',
    '10:30',
    '3:45 pm',
    'at 5pm',
    '9 am',
    'January',
    'December',
  ];

  const JUNK = [
    '',
    '   ',
    '9',
    '42',
    '$500',
    '2026-12-09',
    '---',
    'unknown',
    'Unknown Person',
    'unspecified item',
    'someone',
    'everyone',
    'everybody',
    'nobody',
    'nothing',
    'none',
    'null',
    'undefined',
    'N/A',
    'TBD',
    'the item',
    'a person',
    'some thing',
    'User',
    'the speaker',
    'the caller',
    'Hi',
    'Hey',
    'Hello',
    'um',
    'uh',
    'okay',
    'yeah',
    'thanks',
    'thank you',
    'play music',
    'talk to Maya',
    'set a timer',
    'pause the music',
    'turn it up',
    'Assistant',
    'the AI',
    'chatbot',
    "User's interlocutor",
    'conversational partner',
  ];

  it.each(PRONOUNS)('rejects pronoun %j with 100%% accuracy', (word) => {
    expect(isValidEntityName(word, 'person')).toBe(false);
    expect(entityRejectionReason(word, 'person')).toBe('pronoun');
    expect(isValidEntityName(word, 'artifact')).toBe(false);
  });

  it.each(TIMES)('rejects time/calendar expression %j with 100%% accuracy', (expr) => {
    expect(isValidEntityName(expr, 'person')).toBe(false);
    expect(isValidEntityName(expr, 'event')).toBe(false);
    expect(isValidEntityName(expr, 'place')).toBe(false);
  });

  it.each(JUNK)('rejects junk string %j', (junk) => {
    expect(isValidEntityName(junk, 'person')).toBe(false);
    expect(isValidEntityName(junk, 'artifact')).toBe(false);
  });

  it('enforces persona canon firewall (#4799) while allowing real namesakes with stated relations', () => {
    // Ferni is ALWAYS rejected as a caller person entity
    expect(entityRejectionReason('Ferni', 'person')).toBe('persona');
    expect(entityRejectionReason('Ferni', 'person', { statedRelation: 'friend' })).toBe('persona');
    expect(entityRejectionReason('Fernie', 'person')).toBe('persona');

    // Bare teammate names are rejected without a caller-stated relation
    for (const teammate of [
      'Maya',
      'Maya Santos',
      'Peter',
      'Peter John',
      'Alex',
      'Jordan',
      'Nayan',
      'Joel',
    ]) {
      expect(entityRejectionReason(teammate, 'person'), teammate).toBe('persona');
      expect(
        entityRejectionReason(teammate, 'person', { statedRelation: 'acquaintance' }),
        teammate
      ).toBe('persona');
      expect(
        entityRejectionReason(teammate, 'person', { statedRelation: 'assistant' }),
        teammate
      ).toBe('persona');
    }

    // Teammate namesake WITH a real stated relation is allowed
    expect(isValidEntityName('Maya', 'person', { statedRelation: 'sister' })).toBe(true);
    expect(isValidEntityName('Jordan', 'person', { statedRelation: 'friend' })).toBe(true);

    // Distinct full names are allowed
    expect(isValidEntityName('Sam Rivera', 'person')).toBe(true);
    expect(isValidEntityName('Maya Angelou', 'person')).toBe(true);
    expect(isValidEntityName('April Rivera', 'person')).toBe(true);
  });
});

describe('strict toOntologyEntity parser', () => {
  it('parses a well-formed document and rejects unknown fields or invariant violations', () => {
    const ok = toOntologyEntity('ent_mia', validEntityDoc());
    expect(ok).not.toBeNull();
    expect(ok?.id).toBe(asEntityId('ent_mia'));

    expect(toOntologyEntity('ent_mia', validEntityDoc({ extraUnexpected: 1 }))).toBeNull();
    expect(toOntologyEntity('ent_mia', validEntityDoc({ v: 1 }))).toBeNull();
    expect(toOntologyEntity('ent_mia', validEntityDoc({ mergedIntoId: 'ent_mia' }))).toBeNull();
    expect(toOntologyEntity('ent_mia', validEntityDoc({ mergedFromIds: ['ent_mia'] }))).toBeNull();
    expect(toOntologyEntity('ent_mia', validEntityDoc({ domains: [] }))).toBeNull();
    expect(toOntologyEntity('ent_mia', validEntityDoc({ embedding: [Number.NaN] }))).toBeNull();
    expect(toOntologyEntity('ent_mia', validEntityDoc({ createdAt: 'not-a-date' }))).toBeNull();
    expect(toOntologyEntity('ent/bad', validEntityDoc())).toBeNull();
  });
});
