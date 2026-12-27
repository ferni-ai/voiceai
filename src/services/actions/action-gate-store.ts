/**
 * Bounded in-memory ledger and zero-PII structured audit logger for UnifiedActionGate.
 *
 * @module services/actions/action-gate-store
 */

import { createLogger } from '../../utils/safe-logger.js';
import { hashPrefix, verifyConfirmationToken, type ConfirmationToken } from './action-hash.js';
import type {
  ActionAuditRecord,
  ActionDecision,
  ActionReasonCode,
  ActorKind,
} from './action-policy.js';
import { getTierPolicy, type ActionChannel, type ActionTier } from './action-tiers.js';

const log = createLogger({ module: 'action-gate' });

const MAX_STORED_DRAFTS = 1000;
const MAX_STORED_KEYS = 2000;
const MAX_AUDIT_RECORDS = 500;

const VERIFY_REASON_MAP: Readonly<
  Record<'HASH_MISMATCH' | 'USER_MISMATCH' | 'TOKEN_EXPIRED' | 'TOKEN_INVALID', ActionReasonCode>
> = {
  HASH_MISMATCH: 'BLOCKED_HASH_MISMATCH',
  USER_MISMATCH: 'BLOCKED_TOKEN_INVALID',
  TOKEN_EXPIRED: 'BLOCKED_TOKEN_EXPIRED',
  TOKEN_INVALID: 'BLOCKED_TOKEN_INVALID',
};

export interface PendingDraft {
  readonly actionId: string;
  readonly userId: string;
  readonly channel: ActionChannel;
  readonly tier: ActionTier;
  readonly actionHash: string;
  readonly expiresAt: number;
}

export interface AuditInput {
  readonly actionId: string;
  readonly tier: ActionTier;
  readonly channel: ActionChannel;
  readonly decision: ActionDecision;
  readonly reasonCode: ActionReasonCode;
  readonly actorKind: ActorKind;
  readonly actionHash: string;
}

function addBounded(set: Set<string>, key: string, maxSize: number): void {
  if (set.size >= maxSize) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  set.add(key);
}

export class ActionGateLedger {
  private readonly now: () => number;
  private readonly onAudit?: (record: ActionAuditRecord) => void;
  private readonly drafts = new Map<string, PendingDraft>();
  private readonly consumedTokens = new Set<string>();
  private readonly idempotencyKeys = new Set<string>();
  private readonly auditTrail: ActionAuditRecord[] = [];

  constructor(now: () => number, onAudit?: (record: ActionAuditRecord) => void) {
    this.now = now;
    this.onAudit = onAudit;
  }

  recordAudit(input: AuditInput): ActionAuditRecord {
    const record: ActionAuditRecord = {
      actionId: input.actionId,
      tier: input.tier,
      channel: input.channel,
      decision: input.decision,
      reasonCode: input.reasonCode,
      actorKind: input.actorKind,
      hashPrefix: hashPrefix(input.actionHash),
      timestamp: new Date(this.now()).toISOString(),
    };
    if (this.auditTrail.length >= MAX_AUDIT_RECORDS) this.auditTrail.shift();
    this.auditTrail.push(record);
    // Zero-PII structured log: strictly identifiers, tier, channel, decision, reason, hash prefix.
    if (input.decision === 'deny') log.warn(record, 'ActionGate decision');
    else log.info(record, 'ActionGate decision');
    this.onAudit?.(record);
    return record;
  }

  saveDraft(draft: PendingDraft): void {
    if (this.drafts.size >= MAX_STORED_DRAFTS) {
      const oldest = this.drafts.keys().next().value;
      if (oldest !== undefined) this.drafts.delete(oldest);
    }
    this.drafts.set(draft.actionId, draft);
  }

  getDraft(actionId: string): PendingDraft | undefined {
    return this.drafts.get(actionId);
  }

  deleteDraft(actionId: string): void {
    this.drafts.delete(actionId);
  }

  markTokenConsumed(tokenId: string): void {
    addBounded(this.consumedTokens, tokenId, MAX_STORED_KEYS);
  }

  hasIdempotencyKey(userId: string, key: string): boolean {
    return this.idempotencyKeys.has(`${userId}:${key}`);
  }

  markIdempotencyKey(userId: string, key: string): void {
    addBounded(this.idempotencyKeys, `${userId}:${key}`, MAX_STORED_KEYS);
  }

  validateToken(
    tier: ActionTier,
    token: ConfirmationToken | undefined,
    liveHash: string,
    userId: string,
    nowMs: number,
    secret: string
  ): ActionReasonCode | null {
    if (!token) return 'NEEDS_CONFIRMATION';
    if (this.consumedTokens.has(token.tokenId)) return 'BLOCKED_TOKEN_REPLAYED';
    if (getTierPolicy(tier).requiresPasskey && token.method !== 'passkey') {
      return 'BLOCKED_PASSKEY_REQUIRED';
    }
    const verified = verifyConfirmationToken(token, liveHash, userId, nowMs, secret);
    if (!verified.valid) {
      return verified.reason ? VERIFY_REASON_MAP[verified.reason] : 'BLOCKED_TOKEN_INVALID';
    }
    return null;
  }

  getAuditRecords(): readonly ActionAuditRecord[] {
    return [...this.auditTrail];
  }
}
