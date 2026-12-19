/**
 * IM-10: bridgeCrossPersonaEntities() guards cross-persona shared memory with a
 * fail-closed forgottenFilter + containsSpokenCredential check and logs zero PII.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
const storedMemories = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock('../../../utils/safe-logger.js', () => {
  const rec =
    (level: string) =>
    (...args: unknown[]) => {
      logRecords.push({ level, args });
    };
  const logger = {
    debug: rec('debug'),
    info: rec('info'),
    warn: rec('warn'),
    error: rec('error'),
    child: () => logger,
  };
  return { getLogger: () => logger, createLogger: () => logger, serializeError: String };
});

vi.mock('../../cross-persona/shared-memory-api.js', () => ({
  storeMemory: async (item: Record<string, unknown>) => {
    storedMemories.push(item);
  },
  PERSONA_MEMORY_INTERESTS: {
    ferni: ['entity', 'fact'],
    maya: ['entity', 'fact'],
  },
}));

vi.mock('../../human-signal-extractor.js', () => ({
  extractHumanSignals: () => ({
    importantDates: [],
    values: [],
    dreams: [],
    fears: [],
    growthMarkers: [],
    challenges: [],
    comfortPatterns: [],
    stressTriggers: [],
    avoidances: [],
    insideJokes: [],
  }),
}));

vi.mock('../../human-signal-persistence.js', () => ({
  persistHumanSignals: vi.fn().mockResolvedValue({ success: true, persisted: {}, errors: [] }),
}));

import { cleanupSession, recordTurn } from '../stm-buffer.js';
import type { FastCaptureResult } from '../fast-capture.js';
import { bridgeCrossPersonaEntities } from '../cross-persona-bridge.js';
import { onSessionEnd } from '../stm-promotion.js';
import { isForgottenPassage } from '../../domain/forgotten.js';

function capture(
  entities: Array<{
    name: string;
    type: 'person' | 'place' | 'organization' | 'thing';
    context?: string;
  }>
): FastCaptureResult {
  return {
    mentionedEntities: entities.map((e) => ({
      name: e.name,
      type: e.type,
      context: e.context ?? '',
      confidence: 0.9,
    })),
    emotionSignals: [],
    topicHints: [],
    dateSignals: [],
    relationshipSignals: [],
    linkingSignals: [],
    asyncJobId: null,
    captureTimeMs: 1,
  };
}

const SESSION = 'stm-privacy-session';
const USER = 'user-privacy-1234567890';

describe('spoken credential blocking in bridgeCrossPersonaEntities (IM-10)', () => {
  beforeEach(() => {
    storedMemories.length = 0;
    logRecords.length = 0;
    cleanupSession(SESSION);
  });

  afterEach(() => {
    cleanupSession(SESSION);
  });

  it('blocks SSNs, credit cards, passwords, PINs, access codes, and API keys', async () => {
    const secrets: Array<[string, string]> = [
      ['TaxForm', 'my SSN is 123-45-6789'],
      ['BankCard', 'card number 4111-1111-1111-1111'],
      ['Wifi', 'my wifi password is sunshine42'],
      ['DebitPin', 'my PIN is 4821'],
      ['FrontDoor', 'the door code is 4821'],
      ['ApiToken', 'token sk-proj-abc123456789'],
    ];
    let turnNum = 1;
    for (const [name, context] of secrets) {
      recordTurn(SESSION, USER, capture([{ name, type: 'thing', context }]), context, turnNum++);
      recordTurn(SESSION, USER, capture([{ name, type: 'thing', context }]), context, turnNum++);
    }

    await bridgeCrossPersonaEntities(SESSION, USER, {
      forgottenFilter: async () => () => false,
    });

    expect(storedMemories).toEqual([]);
  });

  it('allows ordinary non-credential entity contexts', async () => {
    const safe: Array<[string, 'person' | 'thing', string]> = [
      ['Mom', 'person', 'Mom lives in Seattle and loves gardening'],
      ['Hiking', 'thing', 'Hiking trip planned for October 15'],
    ];
    let turnNum = 1;
    for (const [name, type, context] of safe) {
      recordTurn(SESSION, USER, capture([{ name, type, context }]), context, turnNum++);
      recordTurn(SESSION, USER, capture([{ name, type, context }]), context, turnNum++);
    }

    await bridgeCrossPersonaEntities(SESSION, USER, {
      forgottenFilter: async () => () => false,
    });

    expect(storedMemories).toHaveLength(2);
    expect(storedMemories.map((m) => String(m.content)).join(' ')).toContain('Seattle');
    expect(storedMemories.map((m) => String(m.content)).join(' ')).toContain('October 15');
  });
});

describe('bridgeCrossPersonaEntities privacy guards (IM-10)', () => {
  beforeEach(() => {
    storedMemories.length = 0;
    logRecords.length = 0;
    cleanupSession(SESSION);
  });

  afterEach(() => {
    cleanupSession(SESSION);
  });

  it('drops forgotten topics and spoken credentials while bridging safe entities, with zero PII in logs', async () => {
    const turns: Array<[string, 'person' | 'thing', string]> = [
      ['DivorceLawyer', 'person', 'Met with DivorceLawyer about the divorce papers'],
      ['BankCard', 'thing', 'My credit card is 4111-1111-1111-1111'],
      ['FrontDoor', 'thing', 'Remember the door code is 4821'],
      ['TaxForm', 'thing', 'My SSN is 123-45-6789 for taxes'],
      ['Wifi', 'thing', 'The wifi password is sunshine42'],
      ['Mom', 'person', 'Mom is visiting next Tuesday to see the garden'],
    ];

    let turnNum = 1;
    for (const [name, type, context] of turns) {
      // Mention each twice so mentionCount >= 2 qualifies for cross-persona bridging
      recordTurn(SESSION, USER, capture([{ name, type, context }]), context, turnNum++);
      recordTurn(SESSION, USER, capture([{ name, type, context }]), context, turnNum++);
    }

    logRecords.length = 0;
    await bridgeCrossPersonaEntities(SESSION, USER, {
      forgottenFilter: async () => (text) => isForgottenPassage(text, ['divorce']),
    });

    expect(storedMemories).toHaveLength(1);
    expect(String(storedMemories[0]?.content)).toContain('Mom');

    const serializedLogs = JSON.stringify(logRecords);
    expect(serializedLogs).not.toContain('DivorceLawyer');
    expect(serializedLogs).not.toContain('4111-1111-1111-1111');
    expect(serializedLogs).not.toContain('123-45-6789');
    expect(serializedLogs).not.toContain('sunshine42');
    expect(serializedLogs).not.toContain('4821');
    expect(serializedLogs).not.toContain(USER);
  });

  it('fails closed when forgottenFilter returns null', async () => {
    recordTurn(
      SESSION,
      USER,
      capture([{ name: 'Mom', type: 'person', context: 'Mom called' }]),
      'Mom called',
      1
    );
    recordTurn(
      SESSION,
      USER,
      capture([{ name: 'Mom', type: 'person', context: 'Mom visited' }]),
      'Mom visited',
      2
    );

    await bridgeCrossPersonaEntities(SESSION, USER, {
      forgottenFilter: async () => null,
    });

    expect(storedMemories).toEqual([]);
  });

  it('fails closed when forgottenFilter loader throws, without logging raw error PII', async () => {
    recordTurn(
      SESSION,
      USER,
      capture([{ name: 'Mom', type: 'person', context: 'Mom called' }]),
      'Mom called',
      1
    );
    recordTurn(
      SESSION,
      USER,
      capture([{ name: 'Mom', type: 'person', context: 'Mom visited' }]),
      'Mom visited',
      2
    );

    logRecords.length = 0;
    await bridgeCrossPersonaEntities(SESSION, USER, {
      forgottenFilter: async () => {
        throw new Error('SECRET_FORGOTTEN_TOPIC_SHOULD_NOT_LOG');
      },
    });

    expect(storedMemories).toEqual([]);
    expect(JSON.stringify(logRecords)).not.toContain('SECRET_FORGOTTEN_TOPIC_SHOULD_NOT_LOG');
  });

  it('fails closed when the forgotten predicate itself throws during entity check', async () => {
    recordTurn(
      SESSION,
      USER,
      capture([{ name: 'Mom', type: 'person', context: 'Mom called' }]),
      'Mom called',
      1
    );
    recordTurn(
      SESSION,
      USER,
      capture([{ name: 'Mom', type: 'person', context: 'Mom visited' }]),
      'Mom visited',
      2
    );

    logRecords.length = 0;
    await onSessionEnd(SESSION, USER, {
      forgottenFilter: async () => () => {
        throw new Error('PREDICATE_EXPLODED_PII');
      },
    });

    expect(storedMemories).toEqual([]);
    expect(JSON.stringify(logRecords)).not.toContain('PREDICATE_EXPLODED_PII');
  });
});
