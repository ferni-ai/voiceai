/**
 * Zero-PII logger-spy proof for every new/touched logger module in Phase 0 PR 0.3.
 * Asserts >= 1 logged call per module and 0 PII tokens in any log record.
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface LoggedEntry {
  module: string;
  level: string;
  args: unknown[];
}

const captured = vi.hoisted(() => [] as LoggedEntry[]);

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (opts?: { module?: string } | string) => {
      const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
      const record =
        (level: string) =>
        (...args: unknown[]) => {
          captured.push({ module: mod, level, args });
        };
      return {
        info: record('info'),
        warn: record('warn'),
        error: record('error'),
        debug: record('debug'),
        trace: record('trace'),
        fatal: record('fatal'),
        child: () => ({
          info: record('info'),
          warn: record('warn'),
          error: record('error'),
          debug: record('debug'),
          trace: record('trace'),
          fatal: record('fatal'),
        }),
      };
    },
  };
});

import { deriveOntologyVoiceDirective } from '../../../speech/tts-gateway/director/ontology-affect.js';
import {
  formatOntologyDeliberationBlock,
  ontologyPacketLines,
} from '../../../agents/personas/ontology-signals.js';
import { applyNightlyStyleProfileHook } from '../../../agents/personas/style-profile.js';
import { runNightlyOntologyWires } from '../../../api/scheduled-jobs/ontology-wires-hook.js';
import {
  requireSignedDispatchIdentity,
  signDispatchMetadataPayload,
} from '../../../api/auth/dispatch-session-signature.js';
import { allowDurableSmsReply } from '../../../services/outreach/sms-reply-store.js';

const PII_TOKENS = [
  'Sam Rivera',
  'sam.rivera@example.com',
  '+15555550142',
  'Biscuit-secret-medical-note',
  'Mia-private-draft-body',
  'super-secret-signing-key-999',
  'cn://sam-rivera-private-uri',
  '40.7128,-74.0060',
];

describe('Phase 0 PR 0.3 — Zero-PII Logger-Spy Coverage (>= 1 hit per logger module)', () => {
  beforeEach(() => {
    captured.length = 0;
  });

  it('logs >= 1 structured entry per logger module with zero PII tokens leaked', async () => {
    const env = {
      ONTOLOGY_COMPOUNDING_WIRES: 'on',
      SIGNED_DISPATCH_IDENTITY: 'on',
      SMS_RATE_LIMIT_FIRESTORE: 'on',
      DISPATCH_SIGNING_SECRET: 'super-secret-signing-key-999',
    };

    // 1. OntologyAffectWire
    deriveOntologyVoiceDirective(
      {
        sensitivity: 'let_them_lead',
        affect: { valence: -0.9, label: 'Sam Rivera Biscuit-secret-medical-note' },
      },
      env
    );

    // 2. OntologySignalsWire
    const signals = {
      causalChains: [
        {
          id: 'c1',
          cause: 'Sam Rivera late work +15555550142',
          effect: 'Biscuit-secret-medical-note',
          hops: 2,
          confidence: 0.9,
        },
      ],
      bdiDrifts: [
        {
          id: 'b1',
          statedValue: 'sam.rivera@example.com calm nights',
          observedPattern: 'Mia-private-draft-body',
          driftScore: 0.85,
        },
      ],
    };
    formatOntologyDeliberationBlock(signals, env);
    ontologyPacketLines(signals, env);

    // 3..10. DraftStaging, MomentRadar, NightlyDream, style-profile, Wellness/Calendar/Contacts/Geofence, OntologyWiresHook
    await runNightlyOntologyWires(
      {
        userId: 'uid-sam-pii',
        predictions: [
          {
            id: 'pred-pii-1',
            userId: 'uid-sam-pii',
            kind: 'anticipation',
            domain: 'family',
            probability: 0.88,
            suggestedChannel: 'in_app_card',
            draftSummary: 'Mia-private-draft-body for Sam Rivera at sam.rivera@example.com',
            expiresAtIso: '2026-12-12T00:00:00.000Z',
          },
        ],
        styleProposal: { replyLength: 1.1, source: 'nightly_dream' },
        sensorPayloads: [
          {
            kind: 'healthkit_daily_totals',
            userId: 'uid-sam-pii',
            observedAtIso: '2026-12-10T09:00:00.000Z',
            windowDays: 14,
            dailyTotals: [{ dateIso: '2026-12-09', steps: 7500 }],
          },
          {
            kind: 'eventkit_call_snapshot',
            userId: 'uid-sam-pii',
            observedAtIso: '2026-12-10T09:00:00.000Z',
            ephemeralCallOnly: true,
            slots: [
              {
                eventHash: 'h1',
                startIso: '2026-12-10T10:00:00.000Z',
                endIso: '2026-12-10T11:00:00.000Z',
                busyState: 'busy',
              },
            ],
          },
          {
            kind: 'contacts_uri_hint',
            userId: 'uid-sam-pii',
            observedAtIso: '2026-12-10T09:00:00.000Z',
            contactUri: 'cn://sam-rivera-private-uri',
            relationshipRole: 'partner',
            disambiguationToken: 'Sam Rivera +15555550142',
          },
          {
            kind: 'place_arrival_geofence',
            userId: 'uid-sam-pii',
            observedAtIso: '2026-12-10T09:00:00.000Z',
            eventType: 'place_arrival',
            placeId: 'home-named-place',
            placeKind: 'home',
          },
        ],
      },
      env
    );

    await applyNightlyStyleProfileHook(
      'uid-sam-pii',
      { replyLength: 1.2, source: 'nightly_dream' },
      {
        safety: { minorHeld: false, activeCrisis: false, guardReadable: true },
        baseProfile: { replyLength: 1, laugh: 1, opinion: 1, filler: 1 },
        hook: async () => {},
      },
      env
    );

    // 11. DispatchSessionSignature
    const signedRaw = signDispatchMetadataPayload(
      {
        firebase_uid: 'uid-sam-pii',
        user_email: 'sam.rivera@example.com',
        user_name: 'Sam Rivera',
      },
      'room-sam-pii',
      env
    );
    const token = (JSON.parse(signedRaw) as { dispatch_session_token: string })
      .dispatch_session_token;
    const req = { headers: { 'x-dispatch-session-token': token } } as unknown as IncomingMessage;
    const res = { writeHead: vi.fn(), end: vi.fn() } as unknown as ServerResponse;
    requireSignedDispatchIdentity(req, res, {
      expectedSub: 'uid-sam-pii',
      secrets: env.DISPATCH_SIGNING_SECRET,
      env,
    });
    requireSignedDispatchIdentity(
      {
        headers: { 'x-dispatch-session-token': 'forged.token.Sam Rivera' },
      } as unknown as IncomingMessage,
      res,
      { expectedSub: 'uid-sam-pii', secrets: env.DISPATCH_SIGNING_SECRET, env }
    );

    // 12. SmsReplyStore
    await allowDurableSmsReply('uid-sam-pii', { db: null, env });

    const requiredModules = [
      'OntologyAffectWire',
      'OntologySignalsWire',
      'DraftStaging',
      'MomentRadar',
      'NightlyDream',
      'style-profile',
      'WellnessSourcePort',
      'CalendarSourcePort',
      'ContactsSourcePort',
      'LocationGeofencePort',
      'OntologyWiresHook',
      'DispatchSessionSignature',
      'SmsReplyStore',
    ];

    for (const mod of requiredModules) {
      const hits = captured.filter((entry) => entry.module === mod);
      expect(hits.length, `expected >= 1 log hit for logger module ${mod}`).toBeGreaterThanOrEqual(
        1
      );
    }

    const serialized = JSON.stringify(captured);
    for (const pii of PII_TOKENS) {
      expect(serialized, `PII token "${pii}" must never appear in logs`).not.toContain(pii);
    }
    expect(serialized).not.toContain(token);
  });
});
