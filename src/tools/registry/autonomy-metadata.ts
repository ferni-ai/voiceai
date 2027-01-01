/**
 * First-class L1-L5 autonomy, T0-T3 risk-tier, reversibility, and ontology
 * domain metadata classifier for every tool in `ToolRegistry`.
 *
 * @module tools/registry/autonomy-metadata
 */

import type { OntologyDomain } from '../../memory/index.js';
import type { ActionTier } from '../../services/actions/action-tiers.js';
import type { ToolDefinition } from './types.js';

type ToolAutonomyLevel = 'L1' | 'L2' | 'L3' | 'L4' | 'L5';

export interface ToolAutonomyProfile {
  readonly toolId: string;
  readonly autonomyLevel: ToolAutonomyLevel;
  readonly actionTier: ActionTier;
  readonly reversible: boolean;
  readonly ontologyDomain: OntologyDomain;
}

const T3_PATTERN =
  /(payBill|payment|purchase|buy|order|transferMoney|deleteAccount|erase|cancelSubscription)/i;
const T2_PATTERN =
  /(callOnBehalf|callAndConverse|reachOut|multiOutreach|sendBatch|sendMessage|sendText|sendEmail|sendGmail|sendApprovedEmail|sendVoice|sendSupport|makePhoneCall|inviteFriend|postTo|triggerWebhook|makeRestaurant|requestHotel|scheduleHealthcare|getServiceQuotes|createErrand|retryMissedCall|backgroundCall|backgroundFollowUp)/i;
const L4_PATTERN = /(workflow|errand|undoLastAction|multiStep|orchestrat|automation|routine)/i;
const L5_PATTERN =
  /(proactive|briefing|dossier|monitor|digest|followThrough|trigger|predict|anticip)/i;
const WRITE_PATTERN =
  /^(add|create|set|update|edit|delete|remove|cancel|complete|log|record|save|remember|forget|schedule|block|snooze|track|mark|link|unlink|pay|manage|start|stop|toggle|adjust)/i;
const READ_PATTERN =
  /^(get|list|find|search|check|show|view|read|fetch|lookup|calculate|explain|analyze|assess|compare|suggest|reflect|frame|walkThrough|prepare|score|discover|explore|query)/i;

function projectDomain(raw: string): OntologyDomain {
  const s = raw.trim().toLowerCase();
  if (/people|person|contact|family|relat|social|comm|telephon/.test(s)) return 'people';
  if (/calen|date|schedul|travel|event|concierg/.test(s)) return 'dates';
  if (/health|sleep|well|medic|burnout|capacit/.test(s)) return 'health';
  if (/money|financ|bank|bill|plaid|budget|commerce/.test(s)) return 'money';
  if (/habit|goal|routine|learn|practice|growth/.test(s)) return 'practice';
  if (/work|career|project|task|ceo|decis|productiv|email|workflow/.test(s)) return 'work';
  return 'general';
}

/** Deterministic L1-L5 + T0-T3 + OntologyDomain classifier for any ToolDefinition. */
export function classifyToolAutonomy(
  def: Pick<ToolDefinition, 'id' | 'domain' | 'tags' | 'contract'>
): ToolAutonomyProfile {
  const ontologyDomain = def.contract?.ontologyDomain ?? projectDomain(def.domain);
  const id = def.id;

  if (def.contract) {
    return {
      toolId: id,
      autonomyLevel: def.contract.autonomyCeiling,
      actionTier: def.contract.riskTier,
      reversible: def.contract.reversible,
      ontologyDomain,
    };
  }

  let actionTier: ActionTier;
  if (T3_PATTERN.test(id)) actionTier = 'T3_IRREVERSIBLE_OR_FINANCIAL';
  else if (T2_PATTERN.test(id)) actionTier = 'T2_EXTERNAL_COMM_OR_WRITE';
  else if (WRITE_PATTERN.test(id) && !READ_PATTERN.test(id)) actionTier = 'T1_REVERSIBLE_LOCAL';
  else actionTier = 'T0_READ_ONLY';

  let autonomyLevel: ToolAutonomyLevel;
  if (actionTier === 'T3_IRREVERSIBLE_OR_FINANCIAL' || actionTier === 'T2_EXTERNAL_COMM_OR_WRITE') {
    autonomyLevel = L4_PATTERN.test(id) ? 'L4' : 'L3';
  } else if (L5_PATTERN.test(id)) autonomyLevel = 'L5';
  else if (L4_PATTERN.test(id)) autonomyLevel = 'L4';
  else if (actionTier === 'T1_REVERSIBLE_LOCAL') autonomyLevel = 'L2';
  else autonomyLevel = 'L1';

  return {
    toolId: id,
    autonomyLevel,
    actionTier,
    reversible: actionTier === 'T0_READ_ONLY' || actionTier === 'T1_REVERSIBLE_LOCAL',
    ontologyDomain,
  };
}
