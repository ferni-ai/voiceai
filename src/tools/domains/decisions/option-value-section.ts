/**
 * Decision-tool adapter for reversibility & real-options framing.
 *
 * Gated behind `HORIZON0_OPTION_VALUE` (default `off`) AND requires caller-stated
 * numbers (`callerQuotedNumbers`) from this conversation so the model never
 * fabricates precision from guessed inputs. Reports door type and qualitative
 * ranges rather than exact percentages or hard directives.
 *
 * @module tools/domains/decisions/option-value-section
 */

import { z } from 'zod';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateOptionValueDecision,
  type DownsideBand,
  type OptionAction,
  type OptionValueInput,
} from './reversibility-evaluator.js';

export interface CallerOptionValueInput extends OptionValueInput {
  readonly callerQuotedNumbers: string;
}

export const optionValueParamsSchema = z.object({
  callerQuotedNumbers: z
    .string()
    .min(1)
    .max(240)
    .describe(
      'Exact numbers the caller stated in this conversation (e.g., "$25k break fee, $2k upside, 2 weeks to decide"). Omit optionValue entirely if the caller has not stated concrete numbers.'
    ),
  expectedCommitValue: z
    .number()
    .min(-100)
    .max(100)
    .describe(
      'Relative expected net value derived strictly from caller-stated figures (-100 to 100)'
    ),
  uncertaintyStd: z
    .number()
    .min(0)
    .max(50)
    .describe('Relative spread around the caller-stated outcome range (0 to 50)'),
  reversalCost: z
    .number()
    .min(0)
    .max(100)
    .describe('Relative cost to unwind derived from caller-stated figures (0 = easily reversible)'),
  delayOpportunityCost: z
    .number()
    .min(0)
    .max(50)
    .describe(
      'Relative cost of waiting to run a small probe derived from caller-stated figures (0 to 50)'
    ),
  infoReductionFraction: z
    .number()
    .min(0)
    .max(1)
    .describe('Rough share of uncertainty a short probe would clarify (0 to 1)'),
  discountFactor: z
    .number()
    .min(0.5)
    .max(1)
    .optional()
    .describe('Time discount factor for waiting (0.5 to 1, default 0.98)'),
});

const LEAN_LABELS: Readonly<Record<OptionAction, string>> = {
  commit_now: 'Leans toward testing directly',
  probe_and_wait: 'Leans toward a low-cost probe before committing',
  hold_back: 'Leans toward pausing or reshaping the option',
};

const DOWNSIDE_LABELS: Readonly<Record<DownsideBand, string>> = {
  low: 'Low (limited downside exposure)',
  moderate: 'Moderate (meaningful downside range)',
  high: 'High (substantial downside exposure)',
};

export function formatOptionValueSection(input?: Partial<CallerOptionValueInput>): string {
  const quoted = input?.callerQuotedNumbers?.trim();
  if (!input || !quoted || !flagOn('HORIZON0_OPTION_VALUE')) return '';
  if (
    input.expectedCommitValue === undefined ||
    input.uncertaintyStd === undefined ||
    input.reversalCost === undefined ||
    input.delayOpportunityCost === undefined ||
    input.infoReductionFraction === undefined
  ) {
    return '';
  }

  const report = evaluateOptionValueDecision({
    expectedCommitValue: input.expectedCommitValue,
    uncertaintyStd: input.uncertaintyStd,
    reversalCost: input.reversalCost,
    delayOpportunityCost: input.delayOpportunityCost,
    infoReductionFraction: input.infoReductionFraction,
    ...(input.discountFactor !== undefined ? { discountFactor: input.discountFactor } : {}),
  });
  const doorLabel =
    report.doorType === 'two_way_door'
      ? 'Two-way door (reversible)'
      : 'One-way door (costly to unwind)';

  return (
    `**Reversibility & Waiting-Value Check** _(based on what you shared: "${quoted}")_:\n` +
    `- **Door type:** ${doorLabel}\n` +
    `- **Direction:** ${LEAN_LABELS[report.recommendedAction]}\n` +
    `- **Downside risk range:** ${DOWNSIDE_LABELS[report.downsideBand]}\n` +
    `- **Takeaway:** ${report.guidanceSummary}\n\n`
  );
}
