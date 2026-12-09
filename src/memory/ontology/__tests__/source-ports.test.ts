/**
 * Unit & integration tests for PR 2.4 source-record ports:
 * `calendar.ts`, `contacts.ts`, `finance.ts` (Plaid W8, 0 raw bank tx docs), `media.ts`,
 * flag-off zero-read/zero-write no-op, static memory-purity, and zero-PII log spy.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loggerState = vi.hoisted(() => {
  const calls: Array<{ level: string; args: unknown[] }> = [];
  const modules: string[] = [];
  const make = (level: string) =>
    vi.fn((...args: unknown[]) => {
      calls.push({ level, args });
    });
  const spy = {
    debug: make('debug'),
    info: make('info'),
    warn: make('warn'),
    error: make('error'),
  };
  const createLoggerSpy = vi.fn((opts?: { module?: string } | string) => {
    modules.push(typeof opts === 'string' ? opts : (opts?.module ?? 'unknown'));
    return spy;
  });
  return { calls, modules, spy, createLoggerSpy };
});

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: loggerState.createLoggerSpy,
}));

import {
  MASKED_CALENDAR_TITLE,
  readEphemeralCalendarHyperedges,
  readGmailErrandCandidates,
  readLiveFinanceTotals,
  readSpotifyMediaSignals,
  resolveContactExternalUriLinks,
  type CalendarSourcePort,
  type ContactsSourcePort,
  type GmailMetadataSourcePort,
  type PlaidLiveTotalsPort,
  type SpotifySourcePort,
} from '../index.js';

// Snapshot before Vitest clearMocks runs so module-load logger registrations stay observable.
const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: loggerState.createLoggerSpy.mock.calls.length,
  registeredModules: [...loggerState.modules],
};

const UID = 'u-sam-rivera';
const ALL_ON = { ONTOLOGY_MAPPERS: 'on' };
const ALL_OFF = { ONTOLOGY_MAPPERS: 'off' };

const PII_NEEDLES = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  'Oncology',
  'Dr. Patel',
  '555-234-0142',
  'mia@example.com',
  'Corner Cafe',
  'Eastside Vet',
  'Vet appointment',
  'Autumn Park',
  'Walk Biscuit',
] as const;

function assertZeroPiiLogged(minCalls: number): void {
  expect(loggerState.calls.length).toBeGreaterThanOrEqual(minCalls);
  const dumped = JSON.stringify(loggerState.calls);
  for (const pii of PII_NEEDLES) {
    expect(dumped).not.toContain(pii);
  }
}

describe('PR 2.4 calendar, contacts, finance & media source-record ports', () => {
  beforeEach(() => {
    loggerState.calls.length = 0;
  });

  afterEach(() => {
    if (loggerState.calls.length > 0) {
      assertZeroPiiLogged(1);
    }
  });

  it('performs zero reads and zero writes when ONTOLOGY_MAPPERS is off', async () => {
    const calPort: CalendarSourcePort = {
      provider: 'eventkit',
      listUpcomingEvents: vi.fn(async () => []),
    };
    const contactsPort: ContactsSourcePort = {
      provider: 'ios_contacts',
      findContacts: vi.fn(async () => []),
    };
    const plaidPort: PlaidLiveTotalsPort = {
      fetchLiveTotals: vi.fn(async () => ({ outcome: 'not_connected' as const })),
    };
    const spotifyPort: SpotifySourcePort = { readRollingSummary: vi.fn(async () => null) };
    const gmailPort: GmailMetadataSourcePort = { listMetadataThreads: vi.fn(async () => []) };

    expect(
      await readEphemeralCalendarHyperedges(
        calPort,
        UID,
        { startIso: '2026-10-15T00:00:00Z', endIso: '2026-10-16T00:00:00Z' },
        ALL_OFF
      )
    ).toMatchObject({ ok: false, reason: 'disabled', persistedToFacts: 0 });
    expect(
      await resolveContactExternalUriLinks(contactsPort, UID, { name: 'Mia' }, {}, ALL_OFF)
    ).toMatchObject({
      ok: false,
      reason: 'disabled',
      persistedToFacts: 0,
    });
    expect(
      await readLiveFinanceTotals(
        plaidPort,
        UID,
        { startDate: '2026-10-01', endDate: '2026-10-15', verifiedCaller: true },
        ALL_OFF
      )
    ).toMatchObject({
      ok: false,
      reason: 'disabled',
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    });
    expect(await readSpotifyMediaSignals(spotifyPort, UID, {}, ALL_OFF)).toMatchObject({
      ok: false,
      reason: 'disabled',
      persistedToFacts: 0,
    });
    expect(await readGmailErrandCandidates(gmailPort, UID, {}, ALL_OFF)).toMatchObject({
      ok: false,
      reason: 'disabled',
      persistedToFacts: 0,
    });

    expect(calPort.listUpcomingEvents).not.toHaveBeenCalled();
    expect(contactsPort.findContacts).not.toHaveBeenCalled();
    expect(plaidPort.fetchLiveTotals).not.toHaveBeenCalled();
    expect(spotifyPort.readRollingSummary).not.toHaveBeenCalled();
    expect(gmailPort.listMetadataThreads).not.toHaveBeenCalled();
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(4);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toEqual(
      expect.arrayContaining([
        'ontology-port-calendar',
        'ontology-port-contacts',
        'ontology-port-finance',
        'ontology-port-media',
      ])
    );
  });

  it('masks sensitive calendar titles to "appointment" and never persists calendar events to facts', async () => {
    const port: CalendarSourcePort = {
      provider: 'google_calendar',
      listUpcomingEvents: async () => [
        {
          id: 'ev-1',
          provider: 'google_calendar',
          title: 'Oncology follow-up with Dr. Patel',
          startIso: '2026-10-15T14:00:00.000Z',
          endIso: '2026-10-15T15:00:00.000Z',
        },
        {
          id: 'ev-2',
          provider: 'google_calendar',
          title: 'Walk Biscuit in Laurelhurst Park',
          startIso: '2026-10-15T17:00:00.000Z',
          endIso: '2026-10-15T17:45:00.000Z',
        },
      ],
    };
    const res = await readEphemeralCalendarHyperedges(
      port,
      UID,
      {
        startIso: '2026-10-15T00:00:00.000Z',
        endIso: '2026-10-16T00:00:00.000Z',
        now: new Date('2026-10-15T10:00:00.000Z'),
      },
      ALL_ON
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.persistedToFacts).toBe(0);
    expect(res.ephemeral).toBe(true);
    expect(res.items[0]?.titleMasked).toBe(true);
    expect(res.items[0]?.renderedTitle).toBe(MASKED_CALENDAR_TITLE);
    expect(res.items[0]?.hyperedge.sensitivity).toBe('private_sensitive');
    expect(res.items[1]?.titleMasked).toBe(false);
    expect(res.items[1]?.renderedTitle).toContain('Walk Biscuit');
    assertZeroPiiLogged(1);
  });

  it('resolves contacts into ExternalUriLink anchors without copying phones or emails to facts', async () => {
    const port: ContactsSourcePort = {
      provider: 'ios_contacts',
      findContacts: async () => [
        {
          contactId: 'ios-mia-1',
          provider: 'ios_contacts',
          displayName: 'Mia Rivera',
          relationshipHint: 'sister',
          phone: '(555) 234-0142',
          email: 'mia@example.com',
        },
      ],
    };
    const res = await resolveContactExternalUriLinks(
      port,
      UID,
      { name: 'Mia', phone: '555-234-0142' },
      {},
      ALL_ON
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.persistedToFacts).toBe(0);
    expect(res.links[0]?.externalUriLink.uri).toBe('uri:contacts:ios_contacts:ios-mia-1');
    expect(res.links[0]?.hasDialablePhone).toBe(true);
    expect(JSON.stringify(res.links)).not.toContain('234-0142');
    expect(JSON.stringify(res.links)).not.toContain('mia@example.com');
    assertZeroPiiLogged(1);
  });

  it('enforces 0 raw bank transaction docs in Plaid live finance port and checks Spotify/Gmail boundaries', async () => {
    const cleanPlaid: PlaidLiveTotalsPort = {
      fetchLiveTotals: async () => ({
        outcome: 'data',
        data: {
          periodStart: '2026-10-01',
          periodEnd: '2026-10-15',
          accountCount: 2,
          categoryTotals: [
            { category: 'groceries', totalAmount: 312.45, currency: 'USD', transactionCount: 6 },
          ],
          totalOutflow: 940.1,
          totalInflow: 3200,
          currency: 'USD',
        },
      }),
    };
    expect(
      await readLiveFinanceTotals(
        cleanPlaid,
        UID,
        { startDate: '2026-10-01', endDate: '2026-10-15', verifiedCaller: false },
        ALL_ON
      )
    ).toMatchObject({
      ok: false,
      reason: 'needs_verification',
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    });
    expect(
      await readLiveFinanceTotals(
        cleanPlaid,
        UID,
        { startDate: '2026-10-01', endDate: '2026-10-15', verifiedCaller: true },
        ALL_ON
      )
    ).toMatchObject({ ok: true, persistedToFacts: 0, storedTransactionDocs: 0 });

    const leakyPlaid: PlaidLiveTotalsPort = {
      fetchLiveTotals: async () => ({
        outcome: 'data',
        data: {
          periodStart: '2026-10-01',
          periodEnd: '2026-10-15',
          accountCount: 1,
          categoryTotals: [],
          totalOutflow: 50,
          totalInflow: 0,
          currency: 'USD',
          transactions: [{ id: 'tx-1', merchant: 'Corner Cafe', amount: 50 }],
        } as never,
      }),
    };
    expect(
      await readLiveFinanceTotals(
        leakyPlaid,
        UID,
        { startDate: '2026-10-01', endDate: '2026-10-15', verifiedCaller: true },
        ALL_ON
      )
    ).toEqual({
      ok: false,
      reason: 'raw_transactions_forbidden',
      summary: null,
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    });

    const spotifyRes = await readSpotifyMediaSignals(
      {
        readRollingSummary: async () => ({
          windowDays: 7,
          topGenres: ['indie folk'],
          topTrackUris: [{ uri: 'spotify:track:abc', label: 'Autumn Park' }],
          meanValence: 0.72,
          meanEnergy: 0.45,
        }),
      },
      UID,
      {},
      ALL_ON
    );
    expect(spotifyRes).toMatchObject({
      ok: true,
      persistedToFacts: 0,
      affectSignal: { transient: true, assertedAsMoodFact: false },
    });

    const gmailOk = await readGmailErrandCandidates(
      {
        listMetadataThreads: async () => [
          {
            threadId: 'thr-1',
            subject: 'Vet appointment for Biscuit',
            senderDisplay: 'Eastside Vet',
            receivedAt: '2026-10-14T10:00:00Z',
            replyOwed: true,
          },
        ],
      },
      UID,
      {},
      ALL_ON
    );
    expect(gmailOk.ok).toBe(true);
    if (gmailOk.ok) {
      expect(gmailOk.persistedToFacts).toBe(0);
      expect(gmailOk.candidates[0]?.requiresSpokenConfirmation).toBe(true);
      expect(gmailOk.candidates[0]?.untrustedDataFence).toBe(true);
    }

    const gmailRawBody = await readGmailErrandCandidates(
      {
        listMetadataThreads: async () => [
          {
            threadId: 'thr-2',
            subject: 'Hi',
            senderDisplay: 'Mia',
            receivedAt: '2026-10-14T10:00:00Z',
            replyOwed: true,
            body: 'Full email body',
          } as never,
        ],
      },
      UID,
      {},
      ALL_ON
    );
    expect(gmailRawBody).toEqual({
      ok: false,
      reason: 'raw_body_forbidden',
      persistedToFacts: 0,
      candidates: [],
    });
    assertZeroPiiLogged(4);
  });

  it('enforces static memory-purity across domain/, mapping/, ports/, and use-cases/', () => {
    const ontologyRoot = join(__dirname, '..');
    const forbidden = /@google-cloud\/firestore|firebase-admin|firestore-utils/;
    const violations: string[] = [];

    for (const sub of ['domain', 'mapping', 'ports', 'use-cases']) {
      const dir = join(ontologyRoot, sub);
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isFile() && entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
          if (forbidden.test(readFileSync(full, 'utf8'))) violations.push(`${sub}/${entry}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
