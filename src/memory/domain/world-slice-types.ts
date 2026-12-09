/**
 * Structural types and per-persona slice specs for zero-read world slices (W3).
 *
 * Pure domain types: zero Firestore imports, zero vendor SDKs.
 *
 * @module memory/domain/world-slice-types
 */

import type { Env } from '../../config/env-flag.js';
import type { OntologyDomain } from './fact-domain.js';
import type { VisibilityPersonaId } from './persona-visibility.js';

/** Hard upper bound for every persona's rendered world slice (W3 spec). */
export const MAX_WORLD_SLICE_CHARS = 600;

export interface PersonaSliceSpec {
  readonly heading: string;
  readonly budgetChars: number;
}

export const PERSONA_SLICE_SPECS: Readonly<Record<VisibilityPersonaId, PersonaSliceSpec>> = {
  ferni: { heading: 'Between us:', budgetChars: 400 },
  'maya-santos': { heading: 'Your habits and body:', budgetChars: 600 },
  'peter-john': { heading: 'Patterns and numbers:', budgetChars: 600 },
  'alex-chen': { heading: 'Your desk:', budgetChars: 600 },
  'jordan-taylor': { heading: 'Coming up:', budgetChars: 500 },
  'nayan-patel': { heading: 'Long arcs:', budgetChars: 400 },
  'joel-dickson': { heading: '', budgetChars: 0 },
  'john-bogle': { heading: '', budgetChars: 0 },
  'peter-lynch': { heading: '', budgetChars: 0 },
  seth: { heading: '', budgetChars: 0 },
};

export interface SectionWrapper<T> {
  readonly value: T;
  readonly prov?: { readonly builtAt?: string | null };
}

export interface WorldSlicePerson {
  readonly name: string;
  readonly relation?: string | null;
  readonly openThread?: string | null;
  readonly sensitive?: boolean;
  readonly domain?: OntologyDomain;
  readonly forgottenAt?: string | null;
}

export interface WorldSliceFact {
  readonly id?: string;
  readonly subjectId?: string;
  readonly attribute?: string;
  readonly openPredicate?: string | null;
  readonly value?: string;
  readonly displayText?: string;
  readonly text?: string;
  readonly domain?: OntologyDomain;
  readonly sensitive?: boolean;
  readonly forgottenAt?: string | null;
  readonly retiredAt?: string | null;
  readonly validTo?: string | null;
  readonly epistemicState?: string;
  readonly retractedByUser?: boolean;
}

export interface WorldSliceCalendarEvent {
  readonly title: string;
  readonly start?: string;
  readonly end?: string;
  readonly startTime?: string;
  readonly endTime?: string;
  readonly allDay?: boolean;
  readonly domain?: OntologyDomain;
}

interface WorldSliceHabit {
  readonly name: string;
  readonly status?: string;
  readonly streak?: number;
  readonly domain?: OntologyDomain;
}

interface WorldSliceUnfinished {
  readonly openLoops?: readonly {
    readonly text: string;
    readonly dueAt?: string | null;
    readonly domain?: OntologyDomain;
  }[];
  readonly upcomingDates?: readonly {
    readonly text: string;
    readonly on?: string;
    readonly domain?: OntologyDomain;
  }[];
  readonly ferniOwes?: readonly {
    readonly text: string;
    readonly since?: string;
    readonly domain?: OntologyDomain;
  }[];
}

interface WorldSliceTopics {
  readonly recurring?: readonly { readonly label: string; readonly calls?: number }[];
  readonly new?: readonly string[];
  readonly fading?: readonly string[];
}

/** Structural in-memory call-sheet / snapshot accepted by `worldSliceFor` (0 DB reads). */
export interface WorldSliceCallSheet {
  readonly people?: readonly WorldSlicePerson[] | SectionWrapper<readonly WorldSlicePerson[]>;
  readonly unfinished?: WorldSliceUnfinished | SectionWrapper<WorldSliceUnfinished>;
  readonly topics?: WorldSliceTopics | SectionWrapper<WorldSliceTopics>;
  readonly changed?: readonly string[] | SectionWrapper<readonly string[]>;
  readonly facts?: readonly WorldSliceFact[];
  readonly calendarEvents?: readonly WorldSliceCalendarEvent[];
  readonly habits?: readonly WorldSliceHabit[];
  readonly practiceNotes?: readonly string[];
  readonly relationshipNotes?: readonly string[];
}

export interface WorldSliceOptions {
  readonly env?: Env;
  /** Explicit gate override; defaults to `flagOn('PERSONA_VISIBILITY', env)`. */
  readonly enabled?: boolean;
  /** Active crisis suppression: fail closed to empty slice. */
  readonly crisisActive?: boolean;
  /** Active minor-care / memory hold: fail closed to empty slice. */
  readonly memoryHeld?: boolean;
  /** Forgotten topics list; `null` means unreadable (fail closed). */
  readonly forgottenTopics?: readonly string[] | null;
  /** Optional tighter cap (clamped to persona budget and MAX_WORLD_SLICE_CHARS). */
  readonly maxChars?: number;
}
