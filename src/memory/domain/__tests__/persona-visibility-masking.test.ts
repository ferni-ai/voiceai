import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as unknown[]);

vi.mock('../../../utils/safe-logger.js', () => {
  const capture = (...args: unknown[]) => {
    logCalls.push(args);
  };
  const logger = {
    debug: capture,
    info: capture,
    warn: capture,
    error: capture,
    child: () => logger,
  };
  return {
    createLogger: () => logger,
    getLogger: () => logger,
  };
});

vi.mock('../../adapters/firestore/forgotten-store.js', () => ({
  firestoreForgottenStore: () => ({
    readForgotten: async () => ({ topics: [] }),
  }),
}));

import type { OntologyDomain } from '../fact-domain.js';
import {
  DEFAULT_BUSY_CALENDAR_LABEL,
  isSensitiveCalendarTitle,
  maskCalendarEventForPersona,
  maskCalendarTitleForPersona,
} from '../persona-visibility.js';
import { FACT_VERSION, type Fact } from '../../facts/fact.js';
import { filterFactsForPersona } from '../../facts/facts-store.js';
import { proposeFact } from '../../writer/memory-writer.js';

const NOW = '2026-12-09T14:00:00.000Z';

function makeFact(
  id: string,
  attribute: Fact['attribute'],
  value: string,
  domain?: OntologyDomain
): Fact {
  return {
    v: FACT_VERSION,
    id,
    subjectId: 'self',
    attribute,
    value,
    validFrom: null,
    validTo: null,
    learnedAt: NOW,
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: null,
    source: 'after_call',
    provenance: 'user_said',
    confidence: 0.9,
    sensitive: false,
    forgottenAt: null,
    lastConfirmedAt: NOW,
    ...(domain ? { domain } : {}),
  };
}

describe('persona-visibility (W2): Alex sensitive calendar title masking', () => {
  const sensitiveTitles = [
    'Oncology follow-up at Mercy Clinic',
    'Therapy session with Dr. Rivera',
    'IRS tax audit call',
    'Bankruptcy attorney consultation',
    'Couples counseling with Mia',
    'Psychiatrist med check',
    'MRI scan at Northside Hospital',
    'Divorce mediation session',
  ];

  it.each(sensitiveTitles)(
    'masks sensitive title "%s" for Alex while keeping time window',
    (title) => {
      expect(isSensitiveCalendarTitle(title)).toBe(true);
      const event = {
        title,
        start: '2026-12-10T15:00:00-05:00',
        end: '2026-12-10T16:00:00-05:00',
        allDay: false,
      };
      const masked = maskCalendarEventForPersona('alex-chen', event);
      expect(masked.titleMasked).toBe(true);
      expect(masked.title).toBe(DEFAULT_BUSY_CALENDAR_LABEL);
      expect(masked.start).toBe(event.start);
      expect(masked.end).toBe(event.end);
      expect(masked.allDay).toBe(false);
      expect(masked.title).not.toContain('Oncology');
      expect(masked.title).not.toContain('Therapy');
      expect(masked.title).not.toContain('IRS');
      expect(masked.title).not.toContain('Bankruptcy');
      expect(masked.title).not.toContain('Divorce');
    }
  );

  it('preserves ordinary calendar titles for Alex and masks unknown personas fail-closed', () => {
    const ordinary = [
      'Q4 roadmap sync',
      'Coffee with Mia',
      'Pick up dry cleaning',
      'Flight to Austin',
    ];
    for (const title of ordinary) {
      expect(maskCalendarTitleForPersona('alex-chen', title)).toEqual({ title, masked: false });
    }
    expect(maskCalendarTitleForPersona('unknown-persona', 'Therapy session')).toEqual({
      title: DEFAULT_BUSY_CALENDAR_LABEL,
      masked: true,
    });
    expect(maskCalendarTitleForPersona('ferni', 'Therapy session')).toEqual({
      title: 'Therapy session',
      masked: false,
    });
  });
});

describe('persona-visibility (W2): flag-off parity and module-load logger privacy', () => {
  it('is byte-identical when PERSONA_VISIBILITY is off and filters strictly when on', () => {
    const facts = [
      makeFact('f_general', 'pet', 'Biscuit the terrier', 'general'),
      makeFact('f_health', 'health_note', 'A1C came back at 6.8', 'health'),
      makeFact('f_money', 'money_note', 'Carrying $14,200 on the Visa', 'money'),
      makeFact('f_work', 'other', 'Q4 board deck due Friday', 'work'),
    ];

    const offResult = filterFactsForPersona('alex-chen', facts, { PERSONA_VISIBILITY: 'off' });
    expect(offResult.visible).toBe(facts);
    expect(offResult.withheldCount).toBe(0);
    expect(offResult.withheldDomains).toEqual([]);

    const alexOn = filterFactsForPersona('alex-chen', facts, { PERSONA_VISIBILITY: 'on' });
    expect(alexOn.visible.map((f) => f.id)).toEqual(['f_general', 'f_work']);
    expect(alexOn.withheldDomains).toEqual(['health', 'money']);
    expect(alexOn.withheldCount).toBe(2);

    const mayaOn = filterFactsForPersona('maya-santos', facts, { PERSONA_VISIBILITY: 'on' });
    expect(mayaOn.visible.map((f) => f.id)).toEqual(['f_general', 'f_health']);
    expect(mayaOn.withheldDomains).toEqual(['money', 'work']);

    const legendOn = filterFactsForPersona('john-bogle', facts, { PERSONA_VISIBILITY: 'on' });
    expect(legendOn.visible).toEqual([]);
    expect(legendOn.withheldCount).toBe(4);
  });

  it('never logs sensitive fact values across write-time stamping and visibility filtering', async () => {
    logCalls.length = 0;
    const secretMoney = '$14,200 Visa balance SENTINEL_VISA';
    const secretHealth = 'A1C 6.8 medication Lexapro 20mg';
    const queryStub = () => ({
      where: () => queryStub(),
      limit: () => queryStub(),
      get: async () => ({ docs: [] }),
    });
    const db = {
      collection: () => ({
        doc: () => ({
          get: async () => ({ exists: true, data: () => ({}) }),
          collection: () => ({
            doc: () => ({ get: async () => ({ exists: false, data: () => undefined }) }),
            where: () => queryStub(),
            limit: () => queryStub(),
          }),
        }),
      }),
      runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          get: async (t: { get?: () => Promise<unknown> }) =>
            typeof t.get === 'function' ? t.get() : { exists: false, docs: [] },
          set: () => undefined,
        }),
    } as unknown as Firestore;

    const res = await proposeFact(
      db,
      'sam-rivera-uid',
      {
        subjectId: 'self',
        attribute: 'money_note',
        value: secretMoney,
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'priv:1',
        at: new Date(NOW),
      },
      { MEMORY_FACTS: 'on', FACT_DOMAIN: 'on' }
    );
    expect(res.ok).toBe(true);
    filterFactsForPersona(
      'alex-chen',
      [
        makeFact('f_m', 'money_note', secretMoney, 'money'),
        makeFact('f_h', 'health_note', secretHealth, 'health'),
      ],
      { PERSONA_VISIBILITY: 'on' }
    );

    expect(logCalls.length).toBeGreaterThan(0);
    const allLogs = JSON.stringify(logCalls);
    expect(allLogs).not.toContain('$14,200');
    expect(allLogs).not.toContain('SENTINEL_VISA');
    expect(allLogs).not.toContain('A1C 6.8');
    expect(allLogs).not.toContain('Lexapro');
  });
});
