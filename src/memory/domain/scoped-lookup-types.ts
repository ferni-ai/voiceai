/**
 * Types for the 5 persona-scoped on-demand lookup tools (Wave 3, W5 / M7).
 *
 * Pure domain types: zero Firestore imports, zero vendor SDKs.
 *
 * @module memory/domain/scoped-lookup-types
 */

import type { Env } from '../../config/env-flag.js';
import type { OntologyDomain } from './fact-domain.js';
import type { DomainOwnerHint } from './persona-visibility.js';

export type ScopedLookupToolName =
  'recallPeople' | 'recallFacts' | 'recallEpisodes' | 'recallActivity' | 'recallCausalPatterns';

type ScopedLookupStatus = 'ok' | 'denied_domain' | 'suppressed' | 'unknown_persona';

export interface ScopedLookupContext {
  readonly personaId: string;
  /** Active crisis suppression flag: fail closed with 0 items and 0 hints. */
  readonly crisisActive?: boolean;
  /** Active minor-care / memory hold: fail closed with 0 items and 0 hints. */
  readonly memoryHeld?: boolean;
  /** Forgotten topics list; `null` means unreadable (fail closed). */
  readonly forgottenTopics?: readonly string[] | null;
  /** Explicit PERSONA_VISIBILITY override; defaults to `flagOn('PERSONA_VISIBILITY', env)`. */
  readonly visibilityEnabled?: boolean;
  readonly env?: Env;
}

export interface ScopedLookupResult<T> {
  readonly status: ScopedLookupStatus;
  readonly items: readonly T[];
  readonly withheldCount: number;
  /** Strictly content-free hints naming only the domain-owning persona(s). */
  readonly ownerHints: readonly DomainOwnerHint[];
}

export interface ScopedPersonRecord {
  readonly id?: string;
  readonly name: string;
  readonly relation?: string | null;
  readonly openThread?: string | null;
  readonly notes?: string | null;
  readonly sensitive?: boolean;
  readonly domain?: OntologyDomain;
  readonly domains?: readonly OntologyDomain[];
  readonly lastMentioned?: string | null;
  readonly mentions90d?: number;
  readonly forgottenAt?: string | null;
  readonly retractedByUser?: boolean;
  readonly sensitivity?: string;
}

export interface RecallPeopleQuery {
  readonly query?: string;
  readonly limit?: number;
}

export interface ScopedFactRecord {
  readonly id: string;
  readonly subjectId: string;
  readonly attribute: string;
  readonly openPredicate?: string | null;
  readonly value: string;
  readonly displayText?: string;
  readonly validFrom?: string | null;
  readonly validTo?: string | null;
  readonly temporal?: {
    readonly validFrom: string | null;
    readonly validTo: string | null;
    readonly supersededAt?: string | null;
  };
  readonly retiredAt?: string | null;
  readonly supersededAt?: string | null;
  readonly epistemicState?: string;
  readonly retractedByUser?: boolean;
  readonly forgottenAt?: string | null;
  readonly domain?: OntologyDomain;
  readonly sensitivity?: string;
}

export interface RecallFactsQuery {
  readonly subjectId?: string;
  readonly attribute?: string;
  readonly domain?: OntologyDomain;
  readonly query?: string;
  /** Optional point-in-time bi-temporal query anchor (ISO string or Date). */
  readonly asOf?: Date | string;
  readonly now?: Date;
  readonly limit?: number;
}

export interface ScopedEpisodeRecord {
  readonly id: string;
  readonly trigger: string;
  readonly summary: string;
  readonly lifecycle?: string;
  readonly eventDate?: string | null;
  readonly temporal?: {
    readonly validFrom: string | null;
    readonly validTo: string | null;
    readonly eventDate?: string | null;
  };
  readonly domain?: OntologyDomain;
  readonly sensitivity?: string;
  readonly forgottenAt?: string | null;
  readonly retractedByUser?: boolean;
}

export interface RecallEpisodesQuery {
  readonly query?: string;
  readonly domain?: OntologyDomain;
  readonly from?: Date | string;
  readonly to?: Date | string;
  readonly includeCancelled?: boolean;
  readonly limit?: number;
}

export interface ScopedActivityRecord {
  readonly id: string;
  readonly kind: string;
  readonly subject: { readonly name: string; readonly relationship?: string };
  readonly asked?: { readonly at: string; readonly words?: string };
  readonly state: string;
  readonly scheduledFor?: string;
  readonly outcome?: {
    readonly status: string;
    readonly summary?: string;
    readonly theySaid?: string;
  };
  readonly domain?: OntologyDomain;
  readonly sensitivity?: string;
  readonly forgottenAt?: string | null;
  readonly retractedByUser?: boolean;
}

export interface RecallActivityQuery {
  readonly query?: string;
  readonly kind?: string;
  readonly states?: readonly string[];
  readonly domain?: OntologyDomain;
  readonly limit?: number;
}

export interface ScopedCausalPatternRecord {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly predicate: string;
  readonly qualifier?: string | null;
  readonly views?: readonly string[];
  readonly strength?: number;
  readonly valence?: number;
  readonly causalMeta?: {
    readonly mechanism: string;
    readonly lagHours: number | null;
    readonly modifiableByCaller: boolean;
    readonly evidenceCount: number;
  };
  readonly domain?: OntologyDomain;
  readonly sensitivity?: string;
  readonly forgottenAt?: string | null;
  readonly retractedByUser?: boolean;
}

export interface RecallCausalPatternsQuery {
  readonly query?: string;
  readonly entityId?: string;
  readonly domain?: OntologyDomain;
  readonly modifiableOnly?: boolean;
  readonly limit?: number;
}

/** Optional in-memory snapshot supplied to tool wrappers (0 Firestore reads). */
export interface ScopedMemorySnapshot {
  readonly people?: readonly ScopedPersonRecord[];
  readonly facts?: readonly ScopedFactRecord[];
  readonly episodes?: readonly ScopedEpisodeRecord[];
  readonly activity?: readonly ScopedActivityRecord[];
  readonly causalPatterns?: readonly ScopedCausalPatternRecord[];
  readonly forgottenTopics?: readonly string[] | null;
  readonly crisisActive?: boolean;
  readonly memoryHeld?: boolean;
}
