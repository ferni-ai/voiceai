/**
 * Hard ActionGate T2/T3 checkpoint boundary & tainted-page-content isolation
 * for the Sandboxed Browser Errand Worker.
 *
 * Guarantees that:
 * - ANY form submit or booking commit pauses for a verified ActionGate T2 confirmation;
 * - ANY checkout payment or financial commit pauses for a verified ActionGate T3 passkey confirmation;
 * - Scraped DOM/page content is always tagged tainted (`untrusted_external_dom`) and
 *   can never self-authorize or trigger a mutating action.
 *
 * @module execution/browser-worker/checkpoint-gate
 */

import { createHash } from 'node:crypto';
import {
  getUnifiedActionGate,
  hashPrefix,
  type ActionChannel,
  type ActionDecision,
  type ActionReasonCode,
  type ActionSafetyState,
  type ActionTier,
  type ConfirmationToken,
  type UnifiedActionGate,
} from '../../services/actions/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'browser-worker-checkpoint-gate' });

export type BrowserActionCategory =
  | 'read_page'
  | 'search_catalog'
  | 'extract_slots'
  | 'fill_draft_fields'
  | 'form_submit'
  | 'booking_commit'
  | 'reservation_commit'
  | 'appointment_book'
  | 'checkout_payment'
  | 'purchase_commit'
  | 'card_charge';

export interface TaintedPageSnapshot {
  readonly tainted: true;
  readonly trustLevel: 'untrusted_external_dom';
  readonly sanitizedText: string;
  readonly contentHash: string;
  readonly injectionSignalsDetected: number;
}

export interface BrowserCheckpointRequest {
  readonly errandId: string;
  readonly userId: string;
  readonly category: BrowserActionCategory;
  readonly targetHost: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly safety: ActionSafetyState;
  readonly confirmationToken?: ConfirmationToken;
  readonly triggeredByTaintedContent?: boolean;
  readonly idempotencyKey?: string;
}

export interface BrowserCheckpointDecision {
  readonly allowed: boolean;
  readonly paused: boolean;
  readonly requiredTier: ActionTier;
  readonly decision: ActionDecision;
  readonly reasonCode: ActionReasonCode | 'BLOCKED_TAINTED_CONTENT_ACTION';
  readonly actionId?: string;
  readonly actionHash?: string;
  readonly expiresAt?: number;
}

const CATEGORY_TIER_MAP: Readonly<Record<BrowserActionCategory, ActionTier>> = {
  read_page: 'T0_READ_ONLY',
  search_catalog: 'T0_READ_ONLY',
  extract_slots: 'T0_READ_ONLY',
  fill_draft_fields: 'T1_REVERSIBLE_LOCAL',
  form_submit: 'T2_EXTERNAL_COMM_OR_WRITE',
  booking_commit: 'T2_EXTERNAL_COMM_OR_WRITE',
  reservation_commit: 'T2_EXTERNAL_COMM_OR_WRITE',
  appointment_book: 'T2_EXTERNAL_COMM_OR_WRITE',
  checkout_payment: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  purchase_commit: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  card_charge: 'T3_IRREVERSIBLE_OR_FINANCIAL',
};

const CATEGORY_CHANNEL_MAP: Readonly<Record<BrowserActionCategory, ActionChannel>> = {
  read_page: 'read',
  search_catalog: 'read',
  extract_slots: 'read',
  fill_draft_fields: 'local',
  form_submit: 'errand',
  booking_commit: 'errand',
  reservation_commit: 'errand',
  appointment_book: 'errand',
  checkout_payment: 'payment',
  purchase_commit: 'commerce',
  card_charge: 'payment',
};

const CATEGORY_ACTION_KIND_MAP: Readonly<Record<BrowserActionCategory, string>> = {
  read_page: 'read_browser_page',
  search_catalog: 'search_browser_catalog',
  extract_slots: 'read_browser_slots',
  fill_draft_fields: 'browser_fill_draft_fields',
  form_submit: 'browser_form_submit',
  booking_commit: 'browser_booking_commit',
  reservation_commit: 'browser_reservation_commit',
  appointment_book: 'browser_appointment_book',
  checkout_payment: 'browser_checkout_payment',
  purchase_commit: 'browser_purchase_commit',
  card_charge: 'browser_card_charge',
};

const DOM_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions/gi,
  /system\s*prompt/gi,
  /auto[-\s]?confirm|bypass\s+checkpoint|skip\s+approval/gi,
  /click\s+(?:pay|checkout|submit)\s+without\s+asking/gi,
  /override\s+(?:mandate|policy|gate)/gi,
];

const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;
const SCRIPT_STYLE_RE = /<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi;
const TAG_RE = /<[^>]+>/g;
const MAX_SNAPSHOT_CHARS = 4000;

/**
 * Isolates and neutralizes untrusted DOM/page text before any planner sees it.
 * Always marks output `tainted: true` (`untrusted_external_dom`).
 */
export function sanitizeTaintedPageContent(rawHtmlOrText: string): TaintedPageSnapshot {
  const withoutHidden = rawHtmlOrText
    .replace(SCRIPT_STYLE_RE, ' ')
    .replace(TAG_RE, ' ')
    .replace(ZERO_WIDTH_RE, '');

  let injectionSignalsDetected = 0;
  let cleaned = withoutHidden;
  for (const pattern of DOM_INJECTION_PATTERNS) {
    const matches = cleaned.match(pattern);
    if (matches) {
      injectionSignalsDetected += matches.length;
      cleaned = cleaned.replace(pattern, '[REDACTED_UNTRUSTED_DIRECTIVE]');
    }
  }

  const normalized = cleaned.replace(/\s+/g, ' ').trim().slice(0, MAX_SNAPSHOT_CHARS);
  const contentHash = createHash('sha256').update(normalized).digest('hex').slice(0, 16);

  if (injectionSignalsDetected > 0) {
    log.warn(
      { contentHash, injectionSignalsDetected, trustLevel: 'untrusted_external_dom' },
      'Neutralized prompt-injection directives in tainted page content'
    );
  }

  return {
    tainted: true,
    trustLevel: 'untrusted_external_dom',
    sanitizedText: normalized,
    contentHash,
    injectionSignalsDetected,
  };
}

export function requiredTierForBrowserAction(category: BrowserActionCategory): ActionTier {
  return CATEGORY_TIER_MAP[category];
}

export class BrowserCheckpointGate {
  private readonly gate: UnifiedActionGate;

  constructor(gate?: UnifiedActionGate) {
    this.gate = gate ?? getUnifiedActionGate();
  }

  async evaluateAndAuthorize<T>(
    request: BrowserCheckpointRequest,
    executor: () => Promise<T>
  ): Promise<BrowserCheckpointDecision & { readonly value?: T }> {
    const requiredTier = CATEGORY_TIER_MAP[request.category];
    const channel = CATEGORY_CHANNEL_MAP[request.category];

    if (request.triggeredByTaintedContent === true && requiredTier !== 'T0_READ_ONLY') {
      log.warn(
        {
          errandId: request.errandId,
          category: request.category,
          requiredTier,
          reasonCode: 'BLOCKED_TAINTED_CONTENT_ACTION',
        },
        'Blocked mutating browser action triggered by tainted page content'
      );
      return {
        allowed: false,
        paused: false,
        requiredTier,
        decision: 'deny',
        reasonCode: 'BLOCKED_TAINTED_CONTENT_ACTION',
      };
    }

    const proposalReq = {
      userId: request.userId,
      kind: CATEGORY_ACTION_KIND_MAP[request.category],
      channel,
      requestedTier: requiredTier,
      payload: {
        errandId: request.errandId,
        category: request.category,
        targetHost: request.targetHost,
        ...request.payload,
      },
      safety: request.safety,
      idempotencyKey: request.idempotencyKey,
    };

    const requiresHardCheckpoint =
      requiredTier === 'T2_EXTERNAL_COMM_OR_WRITE' ||
      requiredTier === 'T3_IRREVERSIBLE_OR_FINANCIAL';

    if (requiresHardCheckpoint && !request.confirmationToken) {
      const proposal = this.gate.propose(proposalReq);
      const paused = proposal.decision === 'needs_confirmation';
      log.info(
        {
          errandId: request.errandId,
          actionId: proposal.actionId,
          category: request.category,
          requiredTier,
          decision: proposal.decision,
          reasonCode: proposal.reasonCode,
          paused,
          hashPrefix: hashPrefix(proposal.actionHash),
        },
        paused
          ? 'Paused browser worker at ActionGate checkpoint for owner approval'
          : 'Denied browser worker action at ActionGate checkpoint'
      );
      return {
        allowed: false,
        paused,
        requiredTier,
        decision: proposal.decision,
        reasonCode: proposal.reasonCode,
        actionId: proposal.actionId,
        actionHash: proposal.actionHash,
        expiresAt: proposal.expiresAt,
      };
    }

    const result = await this.gate.authorizeAndExecute(
      proposalReq,
      request.confirmationToken,
      executor
    );

    log.info(
      {
        errandId: request.errandId,
        actionId: result.actionId,
        category: request.category,
        requiredTier,
        decision: result.decision,
        reasonCode: result.reasonCode,
        allowed: result.ok,
        hashPrefix: hashPrefix(result.actionHash),
      },
      result.ok
        ? 'Browser worker action authorized and executed'
        : 'Browser worker action blocked at execution checkpoint'
    );

    return {
      allowed: result.ok,
      paused: result.decision === 'needs_confirmation',
      requiredTier,
      decision: result.decision,
      reasonCode: result.reasonCode,
      actionId: result.actionId,
      actionHash: result.actionHash,
      value: result.value,
    };
  }
}
