/**
 * Entity Indexing Policy Definitions
 *
 * Defines what data gets indexed to semantic memory and how.
 * Domain-specific policy tables live in sibling `policies-*.ts` modules;
 * this file assembles `DEFAULT_INDEXING_POLICY` and `getPoliciesByDomain()`.
 *
 * @module services/memory/persistence/entity-policies
 */

import type { EntityIndexingPolicy, IndexingPolicy } from '../../../types/data-layer-kernel.js';
import { FINANCIAL_POLICIES, LIFE_DATA_POLICIES, PRODUCTIVITY_POLICIES } from './policies-core.js';
import { SUPERHUMAN_POLICIES, TRUST_POLICIES } from './policies-trust-superhuman.js';
import { CALENDAR_POLICIES, CONTACTS_POLICIES } from './policies-schedule-contacts.js';
import { COACHING_POLICIES, HEALTH_POLICIES } from './policies-coaching-health.js';
import { CAREER_POLICIES, MEDIA_POLICIES } from './policies-media-career.js';
import {
  EMOTIONAL_POLICIES,
  MISCELLANEOUS_POLICIES,
  WISDOM_POLICIES,
} from './policies-wisdom-emotional.js';
import {
  LEGAL_POLICIES,
  LIFE_STAGE_POLICIES,
  LOCATION_POLICIES,
  PET_POLICIES,
  PROPERTY_POLICIES,
} from './policies-life-stages.js';
import {
  CONVERSATION_SYSTEM_POLICIES,
  LEARNING_POLICIES,
  OUTREACH_HISTORY_POLICIES,
  PERSONA_INTERACTION_POLICIES,
  SUPPORT_POLICIES,
} from './policies-system.js';

/**
 * Default semantic indexing policy assembling all domain entity policies.
 */
export const DEFAULT_INDEXING_POLICY: IndexingPolicy = {
  entities: [
    ...PRODUCTIVITY_POLICIES,
    ...FINANCIAL_POLICIES,
    ...LIFE_DATA_POLICIES,
    ...TRUST_POLICIES,
    ...SUPERHUMAN_POLICIES,
    ...CALENDAR_POLICIES,
    ...CONTACTS_POLICIES,
    ...COACHING_POLICIES,
    ...HEALTH_POLICIES,
    ...MEDIA_POLICIES,
    ...CAREER_POLICIES,
    ...WISDOM_POLICIES,
    ...EMOTIONAL_POLICIES,
    ...MISCELLANEOUS_POLICIES,
    ...CONVERSATION_SYSTEM_POLICIES,
    ...LIFE_STAGE_POLICIES,
    ...LOCATION_POLICIES,
    ...PET_POLICIES,
    ...PROPERTY_POLICIES,
    ...LEGAL_POLICIES,
    ...SUPPORT_POLICIES,
    ...LEARNING_POLICIES,
    ...OUTREACH_HISTORY_POLICIES,
    ...PERSONA_INTERACTION_POLICIES,
  ],
  maxDocsPerUser: 600,
  debounceMs: 2000,
};

/**
 * Get all policies grouped by domain.
 */
export function getPoliciesByDomain(): Record<string, EntityIndexingPolicy[]> {
  return {
    productivity: [...PRODUCTIVITY_POLICIES],
    financial: [...FINANCIAL_POLICIES],
    lifeData: [...LIFE_DATA_POLICIES],
    trust: [...TRUST_POLICIES],
    superhuman: [...SUPERHUMAN_POLICIES],
    calendar: [...CALENDAR_POLICIES],
    contacts: [...CONTACTS_POLICIES],
    coaching: [...COACHING_POLICIES],
    health: [...HEALTH_POLICIES],
    media: [...MEDIA_POLICIES],
    career: [...CAREER_POLICIES],
    wisdom: [...WISDOM_POLICIES],
    emotional: [...EMOTIONAL_POLICIES],
    miscellaneous: [...MISCELLANEOUS_POLICIES],
    lifeStage: [...LIFE_STAGE_POLICIES],
    location: [...LOCATION_POLICIES],
    pets: [...PET_POLICIES],
    property: [...PROPERTY_POLICIES],
    legal: [...LEGAL_POLICIES],
    crisis: [...SUPPORT_POLICIES],
    learning: [...LEARNING_POLICIES],
    outreachHistory: [...OUTREACH_HISTORY_POLICIES],
    personaInteraction: [...PERSONA_INTERACTION_POLICIES],
  };
}
