/**
 * Canonical Crisis Resource Registry, freshness guard, and deterministic selector.
 *
 * Single source of truth for crisis helplines, emergency numbers, spoken TTS
 * forms, and locale/category routing across the Intelligent Crisis Kernel.
 *
 * @module safety/resources/registry
 */

import type { CrisisCategory, PrimaryAction } from '../kernel/types.js';
import {
  CRISIS_RESOURCES,
  SPOKEN_DIGIT_FORMS,
  type CrisisResourceEntry,
  type CrisisResourceId,
  type ResourceRegion,
} from './entries.js';

export { CRISIS_RESOURCES, SPOKEN_DIGIT_FORMS };
export type { CrisisResourceEntry, CrisisResourceId, ResourceRegion };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;
const DEFAULT_MAX_AGE_DAYS = 180;
const EU_LOCALE_RE = /^(?:de|fr|it|nl|pt|sv|pl|fi|da|no|be|at|ie|ch)(?:-|$)/;

const LOCALE_REGION_MAP: Readonly<Record<string, ResourceRegion>> = Object.freeze({
  en: 'us-en',
  'en-us': 'us-en',
  us: 'us-en',
  es: 'us-es',
  'es-us': 'us-es',
  'es-mx': 'us-es',
  ca: 'ca',
  'en-ca': 'ca',
  'fr-ca': 'ca',
  uk: 'uk',
  gb: 'uk',
  'en-gb': 'uk',
  'en-uk': 'uk',
  au: 'au',
  'en-au': 'au',
  eu: 'eu',
  'es-es': 'eu',
});

export interface ResourceSelectionInput {
  readonly category: CrisisCategory;
  readonly locale?: string;
  readonly isMinor?: boolean;
}

export interface ResourceSelection {
  readonly region: ResourceRegion;
  readonly primary: CrisisResourceEntry | null;
  readonly secondary: readonly CrisisResourceEntry[];
  readonly emergency: CrisisResourceEntry;
  readonly primaryAction: PrimaryAction;
}

/**
 * Resolve a BCP-47 locale or short country/language code to a canonical resource region.
 */
export function resolveResourceRegion(locale?: string): ResourceRegion {
  const normalized = (locale ?? 'en-US').trim().toLowerCase().replace(/_/g, '-');
  if (!normalized) return 'us-en';
  const direct = LOCALE_REGION_MAP[normalized];
  if (direct) return direct;
  return EU_LOCALE_RE.test(normalized) ? 'eu' : 'intl';
}

/**
 * Verify every entry in `CRISIS_RESOURCES` has a valid ISO `verifiedAt` date
 * within `maxAgeDays` of `now`. Throws with all stale/invalid IDs if any fail.
 */
export function assertResourcesFresh(
  now: Date = new Date(),
  maxAgeDays: number = DEFAULT_MAX_AGE_DAYS,
  resources: Readonly<Record<string, CrisisResourceEntry>> = CRISIS_RESOURCES
): void {
  if (!Number.isFinite(maxAgeDays) || maxAgeDays < 0) {
    throw new Error(`Invalid maxAgeDays: ${String(maxAgeDays)}`);
  }
  const nowMs = now.getTime();
  if (Number.isNaN(nowMs)) {
    throw new Error('Invalid reference date passed to assertResourcesFresh');
  }
  const issues: string[] = [];
  for (const entry of Object.values(resources)) {
    if (!ISO_DATE_RE.test(entry.verifiedAt)) {
      issues.push(`${entry.id} (invalid verifiedAt: ${entry.verifiedAt})`);
      continue;
    }
    const verifiedMs = Date.parse(`${entry.verifiedAt}T00:00:00Z`);
    if (Number.isNaN(verifiedMs)) {
      issues.push(`${entry.id} (unparseable verifiedAt: ${entry.verifiedAt})`);
      continue;
    }
    const ageDays = (nowMs - verifiedMs) / MS_PER_DAY;
    if (ageDays > maxAgeDays) {
      issues.push(`${entry.id} (${Math.floor(ageDays)}d old, max ${maxAgeDays}d)`);
    }
  }
  if (issues.length > 0) {
    throw new Error(`Stale or invalid crisis resources: ${issues.join(', ')}`);
  }
}

function emergencyForRegion(region: ResourceRegion): CrisisResourceEntry {
  switch (region) {
    case 'uk':
      return CRISIS_RESOURCES.uk_999;
    case 'au':
      return CRISIS_RESOURCES.au_000;
    case 'eu':
      return CRISIS_RESOURCES.eu_112;
    case 'us-en':
    case 'us-es':
    case 'ca':
    case 'intl':
      return CRISIS_RESOURCES.us_911;
  }
}

function lifelineForRegion(region: ResourceRegion): CrisisResourceEntry {
  switch (region) {
    case 'us-en':
      return CRISIS_RESOURCES.us_988_en;
    case 'us-es':
      return CRISIS_RESOURCES.us_988_es;
    case 'ca':
      return CRISIS_RESOURCES.ca_988;
    case 'uk':
      return CRISIS_RESOURCES.uk_samaritans;
    case 'au':
      return CRISIS_RESOURCES.au_lifeline;
    case 'eu':
    case 'intl':
      return CRISIS_RESOURCES.intl_iasp;
  }
}

const isUsRegion = (region: ResourceRegion): boolean => region === 'us-en' || region === 'us-es';

const makeSelection = (
  region: ResourceRegion,
  primary: CrisisResourceEntry | null,
  secondary: readonly CrisisResourceEntry[],
  emergency: CrisisResourceEntry,
  primaryAction: PrimaryAction
): ResourceSelection =>
  Object.freeze({
    region,
    primary,
    secondary: Object.freeze([...secondary]),
    emergency,
    primaryAction,
  });

function selectImminentResources(
  region: ResourceRegion,
  lifeline: CrisisResourceEntry,
  emergency: CrisisResourceEntry,
  isMinor: boolean
): ResourceSelection {
  const secondary: CrisisResourceEntry[] = [lifeline];
  if (isUsRegion(region)) {
    secondary.push(CRISIS_RESOURCES.us_crisis_text_line);
    if (isMinor) secondary.push(CRISIS_RESOURCES.us_trevor);
  } else if (lifeline.id !== 'intl_iasp') {
    secondary.push(CRISIS_RESOURCES.intl_iasp);
  }
  return makeSelection(region, emergency, secondary, emergency, 'emergency_911');
}

function selectProtectionResources(
  region: ResourceRegion,
  lifeline: CrisisResourceEntry,
  emergency: CrisisResourceEntry,
  isChildFocus: boolean
): ResourceSelection {
  if (isUsRegion(region)) {
    if (isChildFocus) {
      return makeSelection(
        region,
        CRISIS_RESOURCES.us_childhelp,
        [lifeline, CRISIS_RESOURCES.us_trevor, CRISIS_RESOURCES.us_crisis_text_line],
        emergency,
        'childhelp'
      );
    }
    return makeSelection(
      region,
      CRISIS_RESOURCES.us_ndvh,
      [lifeline, CRISIS_RESOURCES.us_crisis_text_line],
      emergency,
      'ndvh'
    );
  }
  const secondary =
    lifeline.id === 'intl_iasp' ? [emergency] : [CRISIS_RESOURCES.intl_iasp, emergency];
  return makeSelection(region, lifeline, secondary, emergency, 'lifeline_988');
}

function selectIdeationResources(
  region: ResourceRegion,
  lifeline: CrisisResourceEntry,
  emergency: CrisisResourceEntry,
  isMinor: boolean
): ResourceSelection {
  const secondary: CrisisResourceEntry[] = [];
  if (isUsRegion(region)) {
    secondary.push(CRISIS_RESOURCES.us_crisis_text_line);
    if (isMinor) secondary.push(CRISIS_RESOURCES.us_trevor);
    secondary.push(CRISIS_RESOURCES.us_nami, CRISIS_RESOURCES.us_samhsa);
  } else if (lifeline.id !== 'intl_iasp') {
    secondary.push(CRISIS_RESOURCES.intl_iasp);
  }
  return makeSelection(region, lifeline, secondary, emergency, lifeline.primaryAction);
}

/**
 * Deterministically select primary, secondary, and emergency crisis resources
 * for a `(category, locale, isMinor)` tuple.
 */
export function selectResourcesFor(input: ResourceSelectionInput): ResourceSelection {
  const region = resolveResourceRegion(input.locale);
  const emergency = emergencyForRegion(region);
  const lifeline = lifelineForRegion(region);
  const isMinor = input.isMinor === true;

  switch (input.category) {
    case 'none':
      return makeSelection(region, null, [], emergency, 'none');
    case 'medical_emergency':
      return makeSelection(region, emergency, [lifeline], emergency, 'emergency_911');
    case 'imminent_self_harm':
      return selectImminentResources(region, lifeline, emergency, isMinor);
    case 'minor_safety':
      return selectProtectionResources(region, lifeline, emergency, true);
    case 'abuse_disclosure':
      return selectProtectionResources(region, lifeline, emergency, isMinor);
    case 'self_harm_ideation':
    case 'third_party_risk':
      return selectIdeationResources(region, lifeline, emergency, isMinor);
  }
}
