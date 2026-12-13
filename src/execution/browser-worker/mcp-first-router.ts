/**
 * OSWorld-MCP Priority Router for Browser Errands.
 *
 * Always prioritizes validated MCP/structured API adapters first, falling back
 * to the sandboxed Playwright GUI worker only for API-less sites (restaurants,
 * clinics, airlines, utilities) that pass strict HTTPS egress validation.
 *
 * Strictly gated behind `BROWSER_ERRAND_WORKER` (off by default).
 *
 * @module execution/browser-worker/mcp-first-router
 */

import { createHash } from 'node:crypto';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { BrowserActionCategory } from './checkpoint-gate.js';

const log = createLogger({ module: 'browser-worker-mcp-router' });

export type ErrandSiteDomain = 'restaurant' | 'clinic' | 'airline' | 'utility' | 'general';

export interface McpRouteAdapter {
  readonly adapterId: string;
  readonly validated: true;
  readonly supportedDomains: readonly ErrandSiteDomain[];
  readonly supportedHosts: readonly string[];
  readonly execute: (input: {
    readonly errandId: string;
    readonly domain: ErrandSiteDomain;
    readonly targetHost: string;
    readonly actionCategory: BrowserActionCategory;
    readonly params: Readonly<Record<string, unknown>>;
  }) => Promise<{
    readonly ok: boolean;
    readonly unsupportedSite?: boolean;
    readonly confirmationCode?: string;
    readonly data?: Readonly<Record<string, unknown>>;
  }>;
}

export interface ErrandRouteSelectionInput {
  readonly errandId: string;
  readonly domain: ErrandSiteDomain;
  readonly targetUrl: string;
  readonly preferGuiFallback?: boolean;
}

export interface ErrandRoutePlan {
  readonly mode: 'mcp_api' | 'playwright_sandbox' | 'blocked' | 'disabled';
  readonly reason:
    | 'validated_mcp_route'
    | 'api_less_gui_fallback'
    | 'egress_policy_denied'
    | 'invalid_url'
    | 'flag_off';
  readonly targetHost?: string;
  readonly adapter?: McpRouteAdapter;
}

const PRIVATE_OR_LOCAL_HOST_PATTERNS: readonly RegExp[] = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(?:1[6-9]|2\d|3[0-1])\./,
  /^0\.0\.0\.0$/,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd00:/i,
];

export function isBrowserErrandWorkerEnabled(env?: Env): boolean {
  return flagOn('BROWSER_ERRAND_WORKER', env);
}

function hostHash(host: string): string {
  return createHash('sha256').update(host.toLowerCase()).digest('hex').slice(0, 10);
}

/**
 * Validates that a browser errand target URL uses HTTPS and points to a public
 * hostname (blocking SSRF, loopback, RFC1918, cloud metadata, and non-HTTP schemes).
 */
export function validateSandboxTargetUrl(
  rawUrl: string,
  allowedHosts?: readonly string[]
): {
  readonly valid: boolean;
  readonly host?: string;
  readonly reason?: 'invalid_url' | 'egress_policy_denied';
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'invalid_url' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'egress_policy_denied' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.')) {
    return { valid: false, reason: 'egress_policy_denied' };
  }

  if (PRIVATE_OR_LOCAL_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    return { valid: false, reason: 'egress_policy_denied' };
  }

  if (allowedHosts && allowedHosts.length > 0) {
    const allowed = allowedHosts.some((entry) => {
      const normalized = entry.toLowerCase().trim();
      return host === normalized || host.endsWith(`.${normalized}`);
    });
    if (!allowed) {
      return { valid: false, reason: 'egress_policy_denied' };
    }
  }

  return { valid: true, host };
}

function hostMatchesAdapter(host: string, adapter: McpRouteAdapter): boolean {
  return adapter.supportedHosts.some((supported) => {
    const norm = supported.toLowerCase().trim();
    return host === norm || host.endsWith(`.${norm}`);
  });
}

export class McpFirstRouter {
  private readonly adapters: McpRouteAdapter[];
  private readonly allowedHosts?: readonly string[];
  private readonly env?: Env;

  constructor(
    options: {
      readonly adapters?: readonly McpRouteAdapter[];
      readonly allowedHosts?: readonly string[];
      readonly env?: Env;
    } = {}
  ) {
    this.adapters = [...(options.adapters ?? [])];
    this.allowedHosts = options.allowedHosts;
    this.env = options.env;
  }

  registerAdapter(adapter: McpRouteAdapter): void {
    if (!adapter.validated) return;
    const idx = this.adapters.findIndex((item) => item.adapterId === adapter.adapterId);
    if (idx >= 0) this.adapters[idx] = adapter;
    else this.adapters.push(adapter);
  }

  selectRoute(input: ErrandRouteSelectionInput): ErrandRoutePlan {
    if (!isBrowserErrandWorkerEnabled(this.env)) {
      return { mode: 'disabled', reason: 'flag_off' };
    }

    const urlCheck = validateSandboxTargetUrl(input.targetUrl, this.allowedHosts);
    if (!urlCheck.valid || !urlCheck.host) {
      const reason = urlCheck.reason ?? 'egress_policy_denied';
      log.warn(
        { errandId: input.errandId, domain: input.domain, routeMode: 'blocked', reason },
        'Browser errand target URL denied by sandbox egress policy'
      );
      return { mode: 'blocked', reason };
    }

    const host = urlCheck.host;
    if (!input.preferGuiFallback) {
      const matched = this.adapters.find(
        (adapter) =>
          adapter.validated &&
          adapter.supportedDomains.includes(input.domain) &&
          hostMatchesAdapter(host, adapter)
      );
      if (matched) {
        log.info(
          {
            errandId: input.errandId,
            domain: input.domain,
            routeMode: 'mcp_api',
            adapterId: matched.adapterId,
            hostHash: hostHash(host),
          },
          'Selected validated MCP/API route for errand'
        );
        return {
          mode: 'mcp_api',
          reason: 'validated_mcp_route',
          targetHost: host,
          adapter: matched,
        };
      }
    }

    log.info(
      {
        errandId: input.errandId,
        domain: input.domain,
        routeMode: 'playwright_sandbox',
        hostHash: hostHash(host),
      },
      'No validated MCP adapter matched; falling back to sandboxed Playwright worker'
    );
    return {
      mode: 'playwright_sandbox',
      reason: 'api_less_gui_fallback',
      targetHost: host,
    };
  }
}
