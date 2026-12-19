/**
 * Life Event Impact Predictor execution handler for Predictive Personal Modeling.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { LifeEventImpact } from '../types.js';
import { getUserIdFromContext } from '../firestore-persistence.js';
import { LIFE_EVENT_PATTERNS } from './life-event-patterns.js';

const log = getLogger();

const SECTION_DIVIDER = '═══════════════════════════════════';

export function executePredictLifeEventImpact(
  params: { event: string; eventType: string; magnitude: string },
  ctx: unknown
): string {
  const userId = getUserIdFromContext(ctx);
  const pattern = LIFE_EVENT_PATTERNS[params.eventType] ?? LIFE_EVENT_PATTERNS.job_change;

  const impactSummary: LifeEventImpact = {
    eventType: params.eventType,
    predictedImpacts: [...(pattern?.areas ?? [])],
    preparationSteps: [...(pattern?.preparation ?? [])],
    warningSignals: [...(pattern?.warnings ?? [])],
    recoveryTimeline: pattern?.recovery ?? 'Varies by individual',
  };

  log.info(
    { userId, event: params.event, type: impactSummary.eventType },
    '🌊 Life event impact prediction'
  );

  return [
    '🌊 **LIFE EVENT IMPACT PREDICTION**',
    '',
    `Event: "${params.event}"`,
    `Type: ${params.eventType.replace('_', ' ')}`,
    `Magnitude: ${params.magnitude}`,
    '',
    SECTION_DIVIDER,
    '📊 **PREDICTED IMPACTS BY AREA**',
    SECTION_DIVIDER,
    '',
    ...impactSummary.predictedImpacts.map((a) =>
      [
        `**${a.area}**`,
        `• Impact: ${a.impact}`,
        `• Duration: ${a.duration}`,
        `• Peak difficulty: ${a.peakTime}`,
        '',
      ].join('\n')
    ),
    SECTION_DIVIDER,
    '📝 **PREPARATION STEPS**',
    SECTION_DIVIDER,
    '',
    ...impactSummary.preparationSteps.map((p) => `• ${p}`),
    '',
    SECTION_DIVIDER,
    '⚠️ **WARNING SIGNALS**',
    SECTION_DIVIDER,
    '',
    ...impactSummary.warningSignals.map((w) => `• ${w}`),
    '',
    SECTION_DIVIDER,
    '⏰ **RECOVERY TIMELINE**',
    SECTION_DIVIDER,
    '',
    impactSummary.recoveryTimeline,
    '',
    SECTION_DIVIDER,
    "💡 **PETER'S TAKE**",
    SECTION_DIVIDER,
    '',
    'Life events ripple. Knowing the pattern helps you:',
    '1. Prepare for predictable challenges',
    '2. Not blame yourself for normal difficulties',
    '3. Know when to push and when to wait',
    '',
    "The timeline isn't a deadline - it's a permission slip to take the time you need.",
  ].join('\n');
}
