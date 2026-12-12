/**
 * ActionGate- and Executable-Contract-verified Gmail CASA-ready adapter.
 *
 * - Read-only inbox prep respects GMAIL_READ_TOOLS and runs as T0 via ActionGate.
 * - Outbound mail sends respect GMAIL_SEND_AS_USER, use only the non-restricted
 *   CASA-safe gmail.send scope (never requiring gmail.readonly), route strictly
 *   through UnifiedActionGate (T2 + SHA-256 payload hash), and verify post-condition.
 *
 * @module services/integrations/gmail-adapter
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getUnifiedActionGate, type UnifiedActionGate } from '../actions/action-gate.js';
import type { ActionProposalResult } from '../actions/action-gate-types.js';
import type { ConfirmationToken } from '../actions/action-hash.js';
import type { ActionSafetyState } from '../actions/action-policy.js';
import {
  GMAIL_SEND_SCOPE,
  sendAsUser,
  type GmailSendOutcome,
} from '../identity/gmail-send-as-user.js';
import { executeGatedProviderWrite, type ProviderWriteResult } from './adapter-contract.js';

const log = createLogger({ module: 'integration-gmail-adapter' });

export interface GmailSendInput {
  readonly userId: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly replyTo?: string;
  readonly safety: ActionSafetyState;
  readonly actionId?: string;
  readonly idempotencyKey?: string;
}

export interface GmailWriteTransport {
  readonly sendAsUser: (
    userId: string,
    msg: {
      readonly to: string;
      readonly subject: string;
      readonly body: string;
      readonly replyTo?: string;
    }
  ) => Promise<GmailSendOutcome>;
  readonly verifySentReceipt?: (userId: string, messageId: string) => Promise<boolean>;
  readonly readThreadCount?: (userId: string, query: string) => Promise<number>;
}

function defaultGmailTransport(): GmailWriteTransport {
  return {
    sendAsUser: (userId, msg) => sendAsUser(userId, msg),
  };
}

function buildSendPayload(input: GmailSendInput): Readonly<Record<string, unknown>> {
  return {
    provider: 'gmail',
    scope: GMAIL_SEND_SCOPE,
    to: input.to,
    subject: input.subject,
    body: input.body,
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
  };
}

export class GmailWriteAdapter {
  private readonly gate: UnifiedActionGate;
  private readonly transport: GmailWriteTransport;
  private readonly env?: Env;

  constructor(
    options: {
      readonly gate?: UnifiedActionGate;
      readonly transport?: GmailWriteTransport;
      readonly env?: Env;
    } = {}
  ) {
    this.gate = options.gate ?? getUnifiedActionGate();
    this.transport = options.transport ?? defaultGmailTransport();
    this.env = options.env;
  }

  /** Read-only inbox count/prep (T0), gated by GMAIL_READ_TOOLS + ActionGate. */
  async readInboxPrepCount(input: {
    readonly userId: string;
    readonly query: string;
    readonly safety: ActionSafetyState;
  }): Promise<{ readonly ok: boolean; readonly count?: number; readonly reasonCode: string }> {
    if (!flagOn('GMAIL_READ_TOOLS', this.env)) {
      log.info(
        { operation: 'read_inbox', reasonCode: 'FLAG_DISABLED' },
        'Gmail read tools disabled'
      );
      return { ok: false, reasonCode: 'FLAG_DISABLED' };
    }
    const gated = await this.gate.authorizeAndExecute(
      {
        userId: input.userId,
        kind: 'read_email',
        channel: 'read',
        payload: { provider: 'gmail', queryLength: input.query.length },
        safety: input.safety,
      },
      undefined,
      async () =>
        this.transport.readThreadCount
          ? this.transport.readThreadCount(input.userId, input.query)
          : 0
    );
    if (!gated.ok) {
      return { ok: false, reasonCode: gated.reasonCode };
    }
    log.info(
      { operation: 'read_inbox', count: gated.value ?? 0 },
      'Gmail read-only prep completed'
    );
    return { ok: true, count: gated.value ?? 0, reasonCode: 'ALLOWED_T0_READ' };
  }

  proposeSendEmail(input: GmailSendInput): ActionProposalResult {
    return this.gate.propose({
      actionId: input.actionId,
      userId: input.userId,
      kind: 'send_email',
      channel: 'email',
      payload: buildSendPayload(input),
      safety: input.safety,
      idempotencyKey: input.idempotencyKey,
      requireConfirmation: true,
    });
  }

  async sendEmail(
    input: GmailSendInput,
    token?: ConfirmationToken
  ): Promise<ProviderWriteResult<{ readonly messageId: string; readonly scope: string }>> {
    const result = await executeGatedProviderWrite<{
      readonly messageId: string;
      readonly scope: string;
    }>({
      adapter: 'gmail-casa',
      operation: 'send_email',
      requiredFlags: ['GMAIL_SEND_AS_USER'],
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: input.actionId,
        userId: input.userId,
        kind: 'send_email',
        channel: 'email',
        payload: buildSendPayload(input),
        safety: input.safety,
        idempotencyKey: input.idempotencyKey,
        requireConfirmation: true,
      },
      token,
      execute: async () => {
        const outcome = await this.transport.sendAsUser(input.userId, {
          to: input.to,
          subject: input.subject,
          body: input.body,
          replyTo: input.replyTo,
        });
        if (outcome.status !== 'sent') {
          return { ok: false, errorCode: `GMAIL_${outcome.status.toUpperCase()}` };
        }
        return {
          ok: true,
          value: { messageId: outcome.messageId, scope: GMAIL_SEND_SCOPE },
        };
      },
      verifyPostCondition: async (value) => {
        if (!value?.messageId || value.messageId.trim().length === 0) {
          return { stateMatches: false, detailCode: 'EMPTY_MESSAGE_ID' };
        }
        if (this.transport.verifySentReceipt) {
          const confirmed = await this.transport.verifySentReceipt(input.userId, value.messageId);
          return {
            stateMatches: confirmed,
            observedStateHash: confirmed ? `gmail:${value.messageId}` : undefined,
          };
        }
        return {
          stateMatches: true,
          observedStateHash: `gmail:${value.messageId}`,
        };
      },
    });
    log.info(
      {
        operation: 'send_email',
        ok: result.ok,
        reasonCode: result.reasonCode,
        messageId: result.value?.messageId,
      },
      'Gmail CASA send completed'
    );
    return result;
  }
}
