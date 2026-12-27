/**
 * Synthesis Trigger Generator
 *
 * Phase 6: Cross-Domain Synthesis
 *
 * Generates synthesis triggers based on life context patterns across
 * sleep, calendar, finance, goals, relationships, and habits.
 *
 * @module synthesis-trigger-generator
 */

import { createLogger } from '../../utils/safe-logger.js';
import type {
  LifeContextSnapshot,
  SynthesisTrigger,
  AggregatorConfig,
} from './life-context-snapshot.js';
import { supportTriggerTemplates } from './synthesis-templates/support-templates.js';
import { celebrationTriggerTemplates } from './synthesis-templates/celebration-templates.js';
import { warningTriggerTemplates } from './synthesis-templates/warning-templates.js';
import { nuancedCoreTriggerTemplates } from './synthesis-templates/nuanced-core-templates.js';
import { nuancedPersonaTriggerTemplates } from './synthesis-templates/nuanced-persona-templates.js';
import {
  recordSynthesisTriggers,
  getSynthesisAnalytics,
  resetSynthesisAnalytics,
} from './synthesis-templates/analytics.js';
import type { TriggerTemplate, SynthesisAnalytics } from './synthesis-templates/types.js';

const log = createLogger({ module: 'synthesis-trigger-generator' });

const nuancedTriggerTemplates: TriggerTemplate[] = [
  ...nuancedCoreTriggerTemplates,
  ...nuancedPersonaTriggerTemplates,
];

const allTriggerTemplates: TriggerTemplate[] = [
  ...supportTriggerTemplates,
  ...celebrationTriggerTemplates,
  ...warningTriggerTemplates,
  ...nuancedTriggerTemplates,
];

const PRIORITY_ORDER: Record<SynthesisTrigger['priority'], number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/**
 * Generate synthesis triggers from life context snapshot
 */
export function generateSynthesisTriggers(
  snapshot: LifeContextSnapshot,
  config: Partial<AggregatorConfig> = {}
): SynthesisTrigger[] {
  const maxTriggers = config.maxTriggers ?? 5;
  const supportThreshold = config.supportTriggerThreshold ?? 0.6;
  const celebrationThreshold = config.celebrationThreshold ?? 0.7;

  const triggers: SynthesisTrigger[] = [];

  for (const template of allTriggerTemplates) {
    const result = template.condition(snapshot);
    if (!result.matches) continue;

    const threshold = template.category === 'celebration' ? celebrationThreshold : supportThreshold;
    if (result.confidence < threshold) continue;

    const responseIndex = Math.floor(Math.random() * template.suggestedResponses.length);
    const suggestedResponse = template.suggestedResponses[responseIndex];

    triggers.push({
      id: template.id,
      category: template.category,
      suggestedResponse,
      reasoning: result.reasoning,
      confidence: result.confidence,
      priority: template.priority,
      contributingDomains: template.contributingDomains,
      recommendedPersona: template.recommendedPersona,
    });
  }

  triggers.sort((a, b) => {
    const priorityDiff = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (priorityDiff !== 0) return priorityDiff;
    return b.confidence - a.confidence;
  });

  const selectedTriggers = triggers.slice(0, maxTriggers);

  log.info(
    {
      userId: snapshot.userId,
      triggersGenerated: selectedTriggers.length,
      categories: selectedTriggers.map((t) => t.category),
      priorities: selectedTriggers.map((t) => t.priority),
    },
    'Synthesis triggers generated'
  );

  return selectedTriggers;
}

/**
 * Populate synthesizedTriggers field in a life context snapshot
 */
export function populateSynthesisTriggers(
  snapshot: LifeContextSnapshot,
  config: Partial<AggregatorConfig> = {}
): LifeContextSnapshot {
  const triggers = generateSynthesisTriggers(snapshot, config);
  return {
    ...snapshot,
    synthesizedTriggers: triggers,
  };
}

/**
 * Get the most important trigger from a snapshot
 */
export function getMostImportantTrigger(snapshot: LifeContextSnapshot): SynthesisTrigger | null {
  if (snapshot.synthesizedTriggers.length === 0) return null;
  return snapshot.synthesizedTriggers[0];
}

/**
 * Get triggers by category
 */
export function getTriggersByCategory(
  snapshot: LifeContextSnapshot,
  category: SynthesisTrigger['category']
): SynthesisTrigger[] {
  return snapshot.synthesizedTriggers.filter((t) => t.category === category);
}

/**
 * Get triggers recommended for a specific persona
 */
export function getTriggersForPersona(
  snapshot: LifeContextSnapshot,
  personaId: string
): SynthesisTrigger[] {
  return snapshot.synthesizedTriggers.filter((t) => t.recommendedPersona === personaId);
}

export {
  allTriggerTemplates,
  supportTriggerTemplates,
  celebrationTriggerTemplates,
  warningTriggerTemplates,
  nuancedTriggerTemplates,
  recordSynthesisTriggers,
  getSynthesisAnalytics,
  resetSynthesisAnalytics,
};

export type { TriggerTemplate, SynthesisAnalytics };
