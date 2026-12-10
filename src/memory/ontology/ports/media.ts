/**
 * Spotify & Gmail Metadata/Signal Source-Record Ports (§4.2).
 *
 * Source-record invariants:
 * - Spotify: maps consented 7-day rolling listening summaries into artifact `ExternalUriLink`s
 *   and a transient affect context signal (never asserted as a permanent mood fact).
 * - Gmail: metadata-only errand/reply-owed candidates (`alex-chen`), strictly forbidding raw
 *   email body persistence into `facts`, marked `requiresSpokenConfirmation: true` (R5) and
 *   `untrustedDataFence: true`.
 *
 * Strictly gated by `ONTOLOGY_MAPPERS` (off -> zero reads, zero writes).
 * Pure port module: zero Firestore imports.
 *
 * @module memory/ontology/ports/media
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { ExternalUriLink } from '../domain/ids.js';
import { isValidMemberUserId } from '../use-cases/entity-redirect.js';
import { clipText, ontologyMappersEnabled } from '../mapping/shared.js';

const log = createLogger({ module: 'ontology-port-media' });

const FORBIDDEN_EMAIL_BODY_KEYS = new Set(['body', 'htmlBody', 'textBody', 'rawMime']);

export interface SpotifyListeningSummary {
  readonly windowDays: number;
  readonly topGenres: readonly string[];
  readonly topTrackUris: ReadonlyArray<{ readonly uri: string; readonly label: string }>;
  readonly meanValence: number | null;
  readonly meanEnergy: number | null;
}

export interface SpotifySourcePort {
  readonly readRollingSummary: (
    userId: string,
    windowDays: number
  ) => Promise<SpotifyListeningSummary | null>;
}

export interface SpotifyArtifactSignal {
  readonly label: string;
  readonly externalUriLink: ExternalUriLink;
}

export interface TransientAffectSignal {
  readonly valence: number;
  readonly energy: number;
  readonly transient: true;
  readonly assertedAsMoodFact: false;
}

export type SpotifyReadResult =
  | {
      readonly ok: true;
      readonly persistedToFacts: 0;
      readonly genres: readonly string[];
      readonly artifacts: readonly SpotifyArtifactSignal[];
      readonly affectSignal: TransientAffectSignal | null;
    }
  | {
      readonly ok: false;
      readonly reason: 'disabled' | 'not_member' | 'minor_held' | 'not_connected';
      readonly persistedToFacts: 0;
      readonly genres: readonly [];
      readonly artifacts: readonly [];
      readonly affectSignal: null;
    };

export interface GmailThreadMetadata {
  readonly threadId: string;
  readonly subject: string;
  readonly senderDisplay: string;
  readonly receivedAt: string;
  readonly replyOwed: boolean;
}

export interface GmailMetadataSourcePort {
  readonly listMetadataThreads: (
    userId: string,
    opts: { readonly limit: number }
  ) => Promise<readonly GmailThreadMetadata[]>;
}

export interface GmailErrandCandidate {
  readonly threadId: string;
  readonly externalUriLink: ExternalUriLink;
  readonly subjectPreview: string;
  readonly senderDisplay: string;
  readonly receivedAt: string;
  readonly replyOwed: boolean;
  readonly requiresSpokenConfirmation: true;
  readonly untrustedDataFence: true;
}

export type GmailReadResult =
  | {
      readonly ok: true;
      readonly persistedToFacts: 0;
      readonly candidates: readonly GmailErrandCandidate[];
    }
  | {
      readonly ok: false;
      readonly reason: 'disabled' | 'not_member' | 'minor_held' | 'raw_body_forbidden';
      readonly persistedToFacts: 0;
      readonly candidates: readonly [];
    };

/** Reads consented 7-day Spotify listening summary into artifact links & transient affect signal. */
export async function readSpotifyMediaSignals(
  port: SpotifySourcePort,
  userId: string,
  opts: { readonly windowDays?: number; readonly minorHeld?: boolean; readonly now?: Date } = {},
  env: Env = process.env
): Promise<SpotifyReadResult> {
  if (!ontologyMappersEnabled(env)) {
    return {
      ok: false,
      reason: 'disabled',
      persistedToFacts: 0,
      genres: [],
      artifacts: [],
      affectSignal: null,
    };
  }
  if (!isValidMemberUserId(userId)) {
    return {
      ok: false,
      reason: 'not_member',
      persistedToFacts: 0,
      genres: [],
      artifacts: [],
      affectSignal: null,
    };
  }
  if (opts.minorHeld) {
    return {
      ok: false,
      reason: 'minor_held',
      persistedToFacts: 0,
      genres: [],
      artifacts: [],
      affectSignal: null,
    };
  }

  const summary = await port.readRollingSummary(
    userId,
    Math.max(1, Math.min(opts.windowDays ?? 7, 14))
  );
  if (!summary) {
    return {
      ok: false,
      reason: 'not_connected',
      persistedToFacts: 0,
      genres: [],
      artifacts: [],
      affectSignal: null,
    };
  }

  const nowIso = (opts.now ?? new Date()).toISOString();
  const artifacts: SpotifyArtifactSignal[] = summary.topTrackUris
    .filter((t) => t.uri.trim().length > 0 && t.label.trim().length > 0)
    .slice(0, 10)
    .map((t) => ({
      label: clipText(t.label, 100),
      externalUriLink: {
        uri: t.uri.startsWith('uri:spotify:') ? t.uri : `uri:spotify:${t.uri}`,
        provider: 'spotify',
        linkedAt: nowIso,
        confidence: 0.85,
      },
    }));

  const affectSignal: TransientAffectSignal | null =
    typeof summary.meanValence === 'number' &&
    Number.isFinite(summary.meanValence) &&
    typeof summary.meanEnergy === 'number' &&
    Number.isFinite(summary.meanEnergy)
      ? {
          valence: Math.max(-1, Math.min(1, summary.meanValence * 2 - 1)),
          energy: Math.max(0, Math.min(1, summary.meanEnergy)),
          transient: true,
          assertedAsMoodFact: false,
        }
      : null;

  log.debug(
    { uid: userId, provider: 'spotify', itemCount: artifacts.length },
    'Projected Spotify media signals'
  );

  return {
    ok: true,
    persistedToFacts: 0,
    genres: summary.topGenres
      .map((g) => clipText(g, 40))
      .filter(Boolean)
      .slice(0, 8),
    artifacts,
    affectSignal,
  };
}

/**
 * Reads Gmail metadata-only errand/reply-owed candidates (`alex-chen`).
 * Rejects payloads carrying raw email bodies; zero writes to `facts`.
 */
export async function readGmailErrandCandidates(
  port: GmailMetadataSourcePort,
  userId: string,
  opts: { readonly limit?: number; readonly minorHeld?: boolean; readonly now?: Date } = {},
  env: Env = process.env
): Promise<GmailReadResult> {
  if (!ontologyMappersEnabled(env)) {
    return { ok: false, reason: 'disabled', persistedToFacts: 0, candidates: [] };
  }
  if (!isValidMemberUserId(userId)) {
    return { ok: false, reason: 'not_member', persistedToFacts: 0, candidates: [] };
  }
  if (opts.minorHeld) {
    return { ok: false, reason: 'minor_held', persistedToFacts: 0, candidates: [] };
  }

  const threads = await port.listMetadataThreads(userId, {
    limit: Math.max(1, Math.min(opts.limit ?? 10, 25)),
  });
  const nowIso = (opts.now ?? new Date()).toISOString();
  const candidates: GmailErrandCandidate[] = [];

  for (const t of threads) {
    if (Object.keys(t as object).some((k) => FORBIDDEN_EMAIL_BODY_KEYS.has(k))) {
      log.warn(
        { uid: userId, reason: 'raw_body_forbidden' },
        'Refused raw Gmail body in metadata port'
      );
      return { ok: false, reason: 'raw_body_forbidden', persistedToFacts: 0, candidates: [] };
    }
    if (!t.threadId.trim()) continue;
    const safeId = t.threadId.replace(/[^\w:.@-]/g, '_').slice(0, 120);
    candidates.push({
      threadId: t.threadId,
      externalUriLink: {
        uri: `uri:gmail:thread:${safeId}`,
        provider: 'gmail',
        linkedAt: nowIso,
        confidence: 0.9,
      },
      subjectPreview: clipText(t.subject, 120),
      senderDisplay: clipText(t.senderDisplay, 80),
      receivedAt: t.receivedAt,
      replyOwed: t.replyOwed,
      requiresSpokenConfirmation: true,
      untrustedDataFence: true,
    });
  }

  log.debug(
    { uid: userId, provider: 'gmail', itemCount: candidates.length },
    'Projected Gmail metadata errand candidates'
  );
  return { ok: true, persistedToFacts: 0, candidates };
}
