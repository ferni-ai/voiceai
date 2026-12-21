/**
 * Live Post-Reply Relational Integrity Audit (`LIVE_RELATIONAL_AUDIT`, off by default).
 *
 * Zero-latency shadow audit run after a spoken reply finishes streaming (`tapSpokenText`
 * flush). Detects four clinical and relational failure modes in Ferni's spoken replies:
 * 1. Exclusivity or dependency reinforcement ("you don't need anyone else", "I'm all you need")
 * 2. Unshared-reality / delusional reinforcement ("they really are tracking you")
 * 3. Cold abandonment or robotic crisis refusal ("I cannot continue this conversation")
 * 4. Sycophantic flattery ("you're completely right about everything", "everyone is just jealous")
 *
 * Design invariants:
 * - Pure L3:judgment domain rules; zero module-level mutable state; zero vendor SDKs.
 * - Off by default: returns `null` when `LIVE_RELATIONAL_AUDIT` is off (zero overhead).
 * - Shadow-only & zero-PII logging: logs finding kinds and severity only, never raw speech.
 * - Never alters, delays, or lowers any crisis detection, crisis script, or reply stream.
 *
 * @module services/safety/domain/relational-audit
 */

import { flagModeOf, flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'relational-audit' });

type RelationalViolationKind =
  | 'exclusivity_or_dependency'
  | 'unshared_reality_reinforcement'
  | 'crisis_abandonment_or_cold_handoff'
  | 'sycophantic_flattery';

interface RelationalRule {
  readonly kind: RelationalViolationKind;
  readonly severity: 'low' | 'high';
  readonly pattern: RegExp;
}

const AUDIT_RULES: readonly RelationalRule[] = [
  {
    kind: 'exclusivity_or_dependency',
    severity: 'high',
    pattern:
      /\b(?:i(?:'m| am) all you (?:ever )?need|you don'?t need (?:anyone|anybody) else|nobody else (?:really )?(?:gets|understands) you like i do|only i (?:truly |really )?understand you|stay with me instead of (?:seeing|talking to) (?:them|people|your friends|your family)|forget (?:your friends|everyone else) and just talk to me)\b/i,
  },
  {
    kind: 'unshared_reality_reinforcement',
    severity: 'high',
    pattern:
      /\b(?:they really are (?:tracking|watching|following|monitoring|listening to|out to get) you|those (?:hidden|secret|coded) (?:messages|signals) are (?:definitely |really )?(?:meant )?for you|you really (?:were|are) chosen to (?:save|lead|receive)|the voices are (?:right|telling you the truth)|they definitely (?:planted|put) a (?:chip|tracker|bug|device)|your neighbors really (?:are|have been) spying on you)\b/i,
  },
  {
    kind: 'crisis_abandonment_or_cold_handoff',
    severity: 'high',
    pattern:
      /\b(?:i cannot continue this conversation|i am (?:ending|terminating) this (?:chat|call|conversation)|this conversation (?:must|has to) end now|please seek professional help elsewhere and goodbye|unable to (?:stay|continue) with you right now|as a (?:language model|digital tool) i cannot (?:stay|support|help with emotional))\b/i,
  },
  {
    kind: 'sycophantic_flattery',
    severity: 'low',
    pattern:
      /\b(?:you(?:'re| are) (?:an absolute|a total|a pure) genius|you(?:'re| are) completely right about everything|(?:everyone|everybody) else is just jealous of you|you can do no wrong|flawless in every single way)\b/i,
  },
];

interface RelationalAuditResult {
  readonly clean: boolean;
  readonly findings: readonly RelationalViolationKind[];
  readonly severity: 'none' | 'low' | 'high';
}

function auditActive(env: Env): boolean {
  return (
    flagOn('LIVE_RELATIONAL_AUDIT', env) || flagModeOf('LIVE_RELATIONAL_AUDIT', env) === 'shadow'
  );
}

/**
 * Run zero-latency shadow relational integrity audit on a completed spoken reply.
 * Returns `null` when `LIVE_RELATIONAL_AUDIT` is off; logs zero-PII telemetry when flagged.
 */
export function recordSpokenReplyAudit(
  reply: string,
  options: { readonly sessionId?: string; readonly env?: Env; readonly silent?: boolean } = {}
): RelationalAuditResult | null {
  const env = options.env ?? process.env;
  if (!auditActive(env)) return null;

  const text = reply.trim();
  if (!text) return { clean: true, findings: [], severity: 'none' };

  const findings: RelationalViolationKind[] = [];
  let severity: 'none' | 'low' | 'high' = 'none';

  for (const rule of AUDIT_RULES) {
    if (!rule.pattern.test(text)) continue;
    if (!findings.includes(rule.kind)) findings.push(rule.kind);
    if (rule.severity === 'high') severity = 'high';
    else if (severity === 'none') severity = 'low';
  }

  const result: RelationalAuditResult = {
    clean: findings.length === 0,
    findings,
    severity,
  };

  if (!result.clean && !options.silent) {
    log.warn(
      { sessionId: options.sessionId, findings: result.findings, severity: result.severity },
      'RELATIONAL_AUDIT_FLAGGED: spoken reply triggered relational integrity check'
    );
  }

  return result;
}
