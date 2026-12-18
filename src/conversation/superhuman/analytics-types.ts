/**
 * Shared Better-Than-Human analytics types and capability catalog.
 * Extracted from analytics.ts to break the analytics <-> analytics-persistence cycle.
 */

export type SuperhumanCapability =
  // Original 10 - Core "Better Than Human" Capabilities
  | 'commitment_keeper'
  | 'capacity_guardian'
  | 'values_alignment'
  | 'dream_keeper'
  | 'life_narrative'
  | 'relationship_network'
  | 'seasonal_awareness'
  | 'relationship_milestones'
  | 'emotional_first_aid'
  | 'predictive_coaching'
  // Enhanced 9 - Context & Timing Intelligence
  | 'silence_interpreter'
  | 'contradiction_comfort'
  | 'perfect_timing'
  | 'pattern_mirror'
  | 'first_time_vulnerability'
  | 'ambient_context'
  | 'protective_memory'
  | 'voice_biomarkers'
  | 'inside_joke_memory'
  // Legacy 12 - Original Tracking Categories
  | 'emotional_memory'
  | 'anticipatory_presence'
  | 'linguistic_mirroring'
  | 'visible_vulnerability'
  | 'spontaneous_delight'
  | 'protective_instincts'
  | 'evolving_jokes'
  | 'team_coherence'
  | 'temporal_emotional'
  | 'meta_relationship'
  | 'somatic_presence'
  | 'superhuman_observations';

export interface CapabilityUsageEvent {
  capability: SuperhumanCapability;
  actionType: string;
  userId: string;
  sessionId: string;
  personaId: string;
  turnCount: number;
  sessionCount: number;
  priority: number;
  wasApplied: boolean;
  timestamp: Date;
}

export interface CapabilityEffectivenessEvent {
  capability: SuperhumanCapability;
  userId: string;
  sessionId: string;
  userReaction: 'positive' | 'neutral' | 'negative';
  engagementIncrease: boolean;
  timestamp: Date;
}

export interface CapabilityStats {
  capability: SuperhumanCapability;
  totalUsage: number;
  appliedCount: number;
  positiveReactions: number;
  neutralReactions: number;
  negativeReactions: number;
  averagePriority: number;
}

export const ALL_CAPABILITIES: SuperhumanCapability[] = [
  'commitment_keeper',
  'capacity_guardian',
  'values_alignment',
  'dream_keeper',
  'life_narrative',
  'relationship_network',
  'seasonal_awareness',
  'relationship_milestones',
  'emotional_first_aid',
  'predictive_coaching',
  'silence_interpreter',
  'contradiction_comfort',
  'perfect_timing',
  'pattern_mirror',
  'first_time_vulnerability',
  'ambient_context',
  'protective_memory',
  'voice_biomarkers',
  'inside_joke_memory',
  'emotional_memory',
  'anticipatory_presence',
  'linguistic_mirroring',
  'visible_vulnerability',
  'spontaneous_delight',
  'protective_instincts',
  'evolving_jokes',
  'team_coherence',
  'temporal_emotional',
  'meta_relationship',
  'somatic_presence',
  'superhuman_observations',
];
