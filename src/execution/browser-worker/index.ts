/**
 * Public entry point for the Sandboxed OSWorld-MCP / Playwright Browser Errand
 * Worker (`src/execution/browser-worker/`).
 *
 * Prioritizes validated MCP/API adapters first, falls back to an isolated
 * ephemeral Playwright sandbox for API-less sites, isolates all DOM content as
 * tainted (`untrusted_external_dom`), and enforces hard ActionGate T2/T3
 * checkpoints before ANY form submit, booking commit, or checkout payment.
 *
 * Strictly gated behind `BROWSER_ERRAND_WORKER` (off by default).
 *
 * @module execution/browser-worker
 */

import type { Env } from '../../config/env-flag.js';
import type {
  ActionReasonCode,
  ActionSafetyState,
  ActionTier,
  ConfirmationToken,
  UnifiedActionGate,
} from '../../services/actions/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  BrowserCheckpointGate,
  requiredTierForBrowserAction,
  type BrowserActionCategory,
  type TaintedPageSnapshot,
} from './checkpoint-gate.js';
import {
  isBrowserErrandWorkerEnabled,
  McpFirstRouter,
  type ErrandSiteDomain,
  type McpRouteAdapter,
} from './mcp-first-router.js';
import {
  PlaywrightSandbox,
  type PlaywrightDriverPort,
  type SandboxStep,
  type SandboxStepResult,
} from './playwright-sandbox.js';

const log = createLogger({ module: 'browser-worker' });

export { isBrowserErrandWorkerEnabled };

export interface BrowserErrandRequest {
  readonly errandId: string;
  readonly userId: string;
  readonly domain: ErrandSiteDomain;
  readonly targetUrl: string;
  readonly primaryCategory: BrowserActionCategory;
  readonly safety: ActionSafetyState;
  readonly mcpParams?: Readonly<Record<string, unknown>>;
  readonly confirmationToken?: ConfirmationToken;
  readonly guiSteps?: readonly SandboxStep[];
  readonly preferGuiFallback?: boolean;
  readonly triggeredByTaintedContent?: boolean;
}

export interface BrowserErrandExecutionResult {
  readonly ok: boolean;
  readonly status: 'completed' | 'paused_for_checkpoint' | 'blocked' | 'disabled';
  readonly routeMode: 'mcp_api' | 'playwright_sandbox' | 'blocked' | 'disabled';
  readonly reasonCode:
    | ActionReasonCode
    | 'BLOCKED_TAINTED_CONTENT_ACTION'
    | 'FLAG_DISABLED'
    | 'EGRESS_DENIED'
    | 'INVALID_URL'
    | 'DRIVER_UNAVAILABLE'
    | 'STEP_BUDGET_EXCEEDED';
  readonly requiredTier?: ActionTier;
  readonly actionId?: string;
  readonly actionHash?: string;
  readonly expiresAt?: number;
  readonly adapterId?: string;
  readonly confirmationCode?: string;
  readonly pausedCheckpoint?: SandboxStepResult;
  readonly snapshots?: readonly TaintedPageSnapshot[];
}

export interface BrowserErrandWorkerDeps {
  readonly router?: McpFirstRouter;
  readonly adapters?: readonly McpRouteAdapter[];
  readonly driver?: PlaywrightDriverPort;
  readonly gate?: UnifiedActionGate;
  readonly allowedHosts?: readonly string[];
  readonly env?: Env;
}

async function runValidatedMcpRoute(
  request: BrowserErrandRequest,
  adapter: McpRouteAdapter,
  targetHost: string,
  checkpointGate: BrowserCheckpointGate
): Promise<BrowserErrandExecutionResult | null> {
  const mcpOutcome = await checkpointGate.evaluateAndAuthorize(
    {
      errandId: request.errandId,
      userId: request.userId,
      category: request.primaryCategory,
      targetHost,
      payload: {
        adapterId: adapter.adapterId,
        ...(request.mcpParams ?? {}),
      },
      safety: request.safety,
      confirmationToken: request.confirmationToken,
      triggeredByTaintedContent: request.triggeredByTaintedContent,
      idempotencyKey: `${request.errandId}:mcp:${adapter.adapterId}`,
    },
    () =>
      adapter.execute({
        errandId: request.errandId,
        domain: request.domain,
        targetHost,
        actionCategory: request.primaryCategory,
        params: request.mcpParams ?? {},
      })
  );

  if (!mcpOutcome.allowed) {
    return {
      ok: false,
      status: mcpOutcome.paused ? 'paused_for_checkpoint' : 'blocked',
      routeMode: 'mcp_api',
      reasonCode: mcpOutcome.reasonCode,
      requiredTier: mcpOutcome.requiredTier,
      actionId: mcpOutcome.actionId,
      actionHash: mcpOutcome.actionHash,
      expiresAt: mcpOutcome.expiresAt,
      adapterId: adapter.adapterId,
    };
  }

  if (mcpOutcome.value?.unsupportedSite) return null;

  log.info(
    { errandId: request.errandId, routeMode: 'mcp_api', adapterId: adapter.adapterId },
    'Completed browser errand via validated MCP route'
  );
  return {
    ok: mcpOutcome.value?.ok === true,
    status: mcpOutcome.value?.ok ? 'completed' : 'blocked',
    routeMode: 'mcp_api',
    reasonCode: mcpOutcome.reasonCode,
    requiredTier: mcpOutcome.requiredTier,
    actionId: mcpOutcome.actionId,
    actionHash: mcpOutcome.actionHash,
    adapterId: adapter.adapterId,
    confirmationCode: mcpOutcome.value?.confirmationCode,
  };
}

export async function executeBrowserErrand(
  request: BrowserErrandRequest,
  deps: BrowserErrandWorkerDeps = {}
): Promise<BrowserErrandExecutionResult> {
  if (!isBrowserErrandWorkerEnabled(deps.env)) {
    return {
      ok: false,
      status: 'disabled',
      routeMode: 'disabled',
      reasonCode: 'FLAG_DISABLED',
    };
  }

  const router =
    deps.router ??
    new McpFirstRouter({
      adapters: deps.adapters,
      allowedHosts: deps.allowedHosts,
      env: deps.env,
    });
  const checkpointGate = new BrowserCheckpointGate(deps.gate);
  const plan = router.selectRoute({
    errandId: request.errandId,
    domain: request.domain,
    targetUrl: request.targetUrl,
    preferGuiFallback: request.preferGuiFallback,
  });

  if (plan.mode === 'disabled') {
    return { ok: false, status: 'disabled', routeMode: 'disabled', reasonCode: 'FLAG_DISABLED' };
  }
  if (plan.mode === 'blocked' || !plan.targetHost) {
    return {
      ok: false,
      status: 'blocked',
      routeMode: 'blocked',
      reasonCode: plan.reason === 'invalid_url' ? 'INVALID_URL' : 'EGRESS_DENIED',
    };
  }

  if (plan.mode === 'mcp_api' && plan.adapter) {
    const mcpResult = await runValidatedMcpRoute(
      request,
      plan.adapter,
      plan.targetHost,
      checkpointGate
    );
    if (mcpResult) return mcpResult;
  }

  if (!deps.driver) {
    log.warn(
      {
        errandId: request.errandId,
        routeMode: 'playwright_sandbox',
        requiredTier: requiredTierForBrowserAction(request.primaryCategory),
        reasonCode: 'DRIVER_UNAVAILABLE',
      },
      'Playwright sandbox fallback requested but no driver port configured'
    );
    return {
      ok: false,
      status: 'blocked',
      routeMode: 'playwright_sandbox',
      reasonCode: 'DRIVER_UNAVAILABLE',
    };
  }

  const sandbox = new PlaywrightSandbox({
    driver: deps.driver,
    checkpointGate,
  });

  const guiResult = await sandbox.runSteps({
    errandId: request.errandId,
    userId: request.userId,
    targetHost: plan.targetHost,
    safety: request.safety,
    steps: request.guiSteps ?? [],
    allowedHosts: deps.allowedHosts ?? [plan.targetHost],
  });

  const lastStep = guiResult.steps[guiResult.steps.length - 1];
  log.info(
    {
      errandId: request.errandId,
      routeMode: 'playwright_sandbox',
      status: guiResult.status,
      stepCount: guiResult.steps.length,
    },
    'Completed Playwright sandbox errand run'
  );

  return {
    ok: guiResult.ok,
    status: guiResult.status,
    routeMode: 'playwright_sandbox',
    reasonCode: lastStep?.reasonCode ?? 'ALLOWED_T0_READ',
    requiredTier: lastStep?.requiredTier,
    actionId: lastStep?.actionId,
    actionHash: lastStep?.actionHash,
    expiresAt: lastStep?.expiresAt,
    confirmationCode: lastStep?.confirmationCode,
    pausedCheckpoint: guiResult.pausedCheckpoint,
    snapshots: guiResult.snapshots,
  };
}
