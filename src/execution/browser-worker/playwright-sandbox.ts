/**
 * Sandboxed Playwright GUI Fallback Worker for API-less Sites.
 *
 * Executes bounded browser errand steps inside an ephemeral incognito context
 * (zero cross-session storage, downloads denied, permissions denied, strict
 * HTTPS egress allowlist), isolates all DOM reads as tainted content, and
 * enforces hard ActionGate T2/T3 checkpoints before ANY form submit, booking
 * commit, or checkout payment.
 *
 * @module execution/browser-worker/playwright-sandbox
 */

import { randomBytes } from 'node:crypto';
import type {
  ActionReasonCode,
  ActionSafetyState,
  ActionTier,
  ConfirmationToken,
} from '../../services/actions/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  BrowserCheckpointGate,
  sanitizeTaintedPageContent,
  type BrowserActionCategory,
  type TaintedPageSnapshot,
} from './checkpoint-gate.js';
import { validateSandboxTargetUrl } from './mcp-first-router.js';

const log = createLogger({ module: 'browser-worker-playwright-sandbox' });

export interface SandboxStep {
  readonly stepId: string;
  readonly category: BrowserActionCategory;
  readonly selector?: string;
  readonly targetUrl?: string;
  readonly draftPayload?: Readonly<Record<string, unknown>>;
  readonly confirmationToken?: ConfirmationToken;
  readonly triggeredByTaintedContent?: boolean;
}

interface PlaywrightSandboxConfig {
  readonly ephemeralIncognito: true;
  readonly allowDownloads: false;
  readonly grantedPermissions: readonly [];
  readonly maxSteps: number;
  readonly timeoutMs: number;
  readonly allowedHosts: readonly string[];
}

export interface PlaywrightDriverPort {
  readonly openContext: (
    config: PlaywrightSandboxConfig
  ) => Promise<{ readonly contextId: string }>;
  readonly executeGuiAction: (
    contextId: string,
    step: SandboxStep
  ) => Promise<{
    readonly ok: boolean;
    readonly rawPageText?: string;
    readonly confirmationCode?: string;
  }>;
  readonly closeContext: (contextId: string) => Promise<void>;
}

export interface SandboxStepResult {
  readonly stepId: string;
  readonly category: BrowserActionCategory;
  readonly status: 'executed' | 'paused_for_checkpoint' | 'blocked';
  readonly requiredTier?: ActionTier;
  readonly reasonCode:
    ActionReasonCode | 'BLOCKED_TAINTED_CONTENT_ACTION' | 'EGRESS_DENIED' | 'STEP_BUDGET_EXCEEDED';
  readonly actionId?: string;
  readonly actionHash?: string;
  readonly expiresAt?: number;
  readonly snapshot?: TaintedPageSnapshot;
  readonly confirmationCode?: string;
}

export interface PlaywrightSandboxRunResult {
  readonly ok: boolean;
  readonly status: 'completed' | 'paused_for_checkpoint' | 'blocked';
  readonly sessionId: string;
  readonly steps: readonly SandboxStepResult[];
  readonly pausedCheckpoint?: SandboxStepResult;
  readonly snapshots: readonly TaintedPageSnapshot[];
}

export class PlaywrightSandbox {
  private readonly driver: PlaywrightDriverPort;
  private readonly checkpointGate: BrowserCheckpointGate;
  private readonly maxSteps: number;
  private readonly timeoutMs: number;

  constructor(deps: {
    readonly driver: PlaywrightDriverPort;
    readonly checkpointGate?: BrowserCheckpointGate;
    readonly maxSteps?: number;
    readonly timeoutMs?: number;
  }) {
    this.driver = deps.driver;
    this.checkpointGate = deps.checkpointGate ?? new BrowserCheckpointGate();
    this.maxSteps = deps.maxSteps ?? 20;
    this.timeoutMs = deps.timeoutMs ?? 45_000;
  }

  private async executeStep(
    contextId: string,
    sessionId: string,
    idx: number,
    step: SandboxStep,
    params: {
      readonly errandId: string;
      readonly userId: string;
      readonly targetHost: string;
      readonly safety: ActionSafetyState;
      readonly allowedHosts: readonly string[];
    }
  ): Promise<SandboxStepResult> {
    if (step.targetUrl && !validateSandboxTargetUrl(step.targetUrl, params.allowedHosts).valid) {
      log.warn(
        { errandId: params.errandId, sessionId, stepIndex: idx, reasonCode: 'EGRESS_DENIED' },
        'Blocked sandbox navigation outside allowed host policy'
      );
      return {
        stepId: step.stepId,
        category: step.category,
        status: 'blocked',
        reasonCode: 'EGRESS_DENIED',
      };
    }

    const gateDecision = await this.checkpointGate.evaluateAndAuthorize(
      {
        errandId: params.errandId,
        userId: params.userId,
        category: step.category,
        targetHost: params.targetHost,
        payload: {
          stepId: step.stepId,
          selector: step.selector ?? '',
          ...(step.draftPayload ?? {}),
        },
        safety: params.safety,
        confirmationToken: step.confirmationToken,
        triggeredByTaintedContent: step.triggeredByTaintedContent,
        idempotencyKey: `${params.errandId}:${step.stepId}`,
      },
      () => this.driver.executeGuiAction(contextId, step)
    );

    if (!gateDecision.allowed) {
      return {
        stepId: step.stepId,
        category: step.category,
        status: gateDecision.paused ? 'paused_for_checkpoint' : 'blocked',
        requiredTier: gateDecision.requiredTier,
        reasonCode: gateDecision.reasonCode,
        actionId: gateDecision.actionId,
        actionHash: gateDecision.actionHash,
        expiresAt: gateDecision.expiresAt,
      };
    }

    const driverOut = gateDecision.value;
    const snapshot =
      driverOut?.rawPageText !== undefined
        ? sanitizeTaintedPageContent(driverOut.rawPageText)
        : undefined;
    return {
      stepId: step.stepId,
      category: step.category,
      status: 'executed',
      requiredTier: gateDecision.requiredTier,
      reasonCode: gateDecision.reasonCode,
      actionId: gateDecision.actionId,
      actionHash: gateDecision.actionHash,
      snapshot,
      confirmationCode: driverOut?.confirmationCode,
    };
  }

  async runSteps(params: {
    readonly errandId: string;
    readonly userId: string;
    readonly targetHost: string;
    readonly safety: ActionSafetyState;
    readonly steps: readonly SandboxStep[];
    readonly allowedHosts?: readonly string[];
  }): Promise<PlaywrightSandboxRunResult> {
    const sessionId = `pw_${randomBytes(6).toString('hex')}`;
    const allowedHosts =
      params.allowedHosts && params.allowedHosts.length > 0
        ? params.allowedHosts
        : [params.targetHost];

    const config: PlaywrightSandboxConfig = {
      ephemeralIncognito: true,
      allowDownloads: false,
      grantedPermissions: [],
      maxSteps: this.maxSteps,
      timeoutMs: this.timeoutMs,
      allowedHosts,
    };

    const { contextId } = await this.driver.openContext(config);
    const results: SandboxStepResult[] = [];
    const snapshots: TaintedPageSnapshot[] = [];

    log.info(
      {
        errandId: params.errandId,
        sessionId,
        stepCount: params.steps.length,
        ephemeralIncognito: true,
      },
      'Opened ephemeral Playwright sandbox context'
    );

    try {
      for (let idx = 0; idx < params.steps.length; idx += 1) {
        const step = params.steps[idx]!;
        if (idx >= this.maxSteps) {
          results.push({
            stepId: step.stepId,
            category: step.category,
            status: 'blocked',
            reasonCode: 'STEP_BUDGET_EXCEEDED',
          });
          log.warn(
            {
              errandId: params.errandId,
              sessionId,
              stepIndex: idx,
              reasonCode: 'STEP_BUDGET_EXCEEDED',
            },
            'Playwright sandbox step budget exceeded'
          );
          return { ok: false, status: 'blocked', sessionId, steps: results, snapshots };
        }

        const stepResult = await this.executeStep(contextId, sessionId, idx, step, {
          errandId: params.errandId,
          userId: params.userId,
          targetHost: params.targetHost,
          safety: params.safety,
          allowedHosts,
        });
        results.push(stepResult);
        if (stepResult.snapshot) snapshots.push(stepResult.snapshot);
        if (stepResult.status !== 'executed') {
          return {
            ok: false,
            status: stepResult.status,
            sessionId,
            steps: results,
            pausedCheckpoint:
              stepResult.status === 'paused_for_checkpoint' ? stepResult : undefined,
            snapshots,
          };
        }
      }

      return { ok: true, status: 'completed', sessionId, steps: results, snapshots };
    } finally {
      await this.driver.closeContext(contextId);
      log.info(
        { errandId: params.errandId, sessionId, executedSteps: results.length },
        'Closed ephemeral Playwright sandbox context'
      );
    }
  }
}
