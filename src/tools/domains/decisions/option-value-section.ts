/**
 * Decision-tool adapter for Horizon-Zero H4 real-options reversibility analysis.
 *
 * Gated behind `HORIZON0_OPTION_VALUE` (default `off`). Returns an empty string
 * when the flag is off or when quantitative inputs are not supplied, keeping
 * off-path output byte-identical.
 *
 * @module tools/domains/decisions/option-value-section
 */

import { z } from 'zod';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateOptionValueDecision,
  type OptionAction,
  type OptionValueInput,
} from '../../../services/horizon-zero/option-value-simulator.js';

export const optionValueParamsSchema = z.object({
  expectedCommitValue: z
    .number()
    .min(-100)
    .max(100)
    .describe('Expected net value of committing now (-100 to 100 scale)'),
  uncertaintyStd: z
    .number()
    .min(0)
    .max(50)
    .describe('Uncertainty standard deviation around the expected outcome (0 to 50)'),
  reversalCost: z
    .number()
    .min(0)
    .max(100)
    .describe(
      'Cost to unwind or reverse after committing (0 = cheap two-way door, high = one-way door)'
    ),
  delayOpportunityCost: z
    .number()
    .min(0)
    .max(50)
    .describe('Opportunity cost of waiting to run a small probe first (0 to 50)'),
  infoReductionFraction: z
    .number()
    .min(0)
    .max(1)
    .describe('Fraction of outcome variance resolved by waiting/probing (0 to 1)'),
  discountFactor: z
    .number()
    .min(0.5)
    .max(1)
    .optional()
    .describe('Time discount factor for waiting (0.5 to 1, default 0.98)'),
});

const ACTION_LABELS: Readonly<Record<OptionAction, string>> = {
  commit_now: 'Commit now',
  probe_and_wait: 'Probe and wait',
  decline: 'Decline',
};

export function formatOptionValueSection(input?: OptionValueInput): string {
  if (!input || !flagOn('HORIZON0_OPTION_VALUE')) return '';
  const report = evaluateOptionValueDecision(input);
  const doorLabel = report.doorType === 'two_way_door' ? 'Two-way door' : 'One-way door';
  const lossPct = Math.round(report.downsideLossProbability * 100);

  return (
    `**Real-Options Reversibility Analysis:**\n` +
    `- **Door type:** ${doorLabel}\n` +
    `- **Recommended action:** ${ACTION_LABELS[report.recommendedAction]}\n` +
    `- **Expected value (commit now vs. probe & wait):** ${report.evCommitNow} vs. ${report.evProbeAndWait} (net option value of waiting: ${report.netOptionValueOfWaiting})\n` +
    `- **Downside loss probability:** ${lossPct}%\n` +
    `- **Guidance:** ${report.guidanceSummary}\n\n`
  );
}
