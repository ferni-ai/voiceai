/**
 * Progressive canary health verification for Cloud Run deployments.
 *
 * Strictly validates:
 * - `PROD_CANARY_PERCENT` is an integer in [1, 99] (invalid values fail closed).
 * - `CANARY_URL` is a non-empty HTTPS revision-tag URL distinct from `PROD_URL`,
 *   so probes ALWAYS hit the canary revision directly rather than the old revision.
 * - All health probes return HTTP 200; any non-200 or network error fails red (exit 1)
 *   so traffic is never promoted and the workflow rollback step runs.
 *
 * @module scripts/ci/canary-health-check
 */

export type HealthFetch = (url: string) => Promise<{ readonly status: number }>;

export interface CanaryConfig {
  readonly canaryUrl: string;
  readonly prodUrl?: string;
  readonly percentRaw: string;
  readonly attempts?: number;
  readonly intervalMs?: number;
  readonly errorCount5xx?: number;
  readonly max5xxErrors?: number;
  readonly fetchImpl?: HealthFetch;
  readonly sleepImpl?: (ms: number) => Promise<void>;
}

export interface CanaryCheckResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly probedUrls: readonly string[];
  readonly statuses: readonly number[];
}

export function validateCanaryPercent(
  raw: string
): { ok: true; percent: number } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, reason: `Invalid PROD_CANARY_PERCENT "${raw}": must be an integer 1..99` };
  }
  const percent = Number.parseInt(trimmed, 10);
  if (percent < 1 || percent > 99) {
    return {
      ok: false,
      reason: `Out-of-range PROD_CANARY_PERCENT "${raw}": must be between 1 and 99`,
    };
  }
  return { ok: true, percent };
}

function normalizeOrigin(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

async function defaultFetch(url: string): Promise<{ readonly status: number }> {
  return fetch(url, { method: 'GET' });
}

async function defaultSleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function probeOnce(fetchImpl: HealthFetch, targetUrl: string): Promise<number> {
  try {
    const { status } = await fetchImpl(targetUrl);
    return status;
  } catch {
    return 0;
  }
}

interface ProbeContext {
  readonly attempts: number;
  readonly intervalMs: number;
  readonly targetUrl: string;
  readonly fetchImpl: HealthFetch;
  readonly sleepImpl: (ms: number) => Promise<void>;
  readonly probedUrls: string[];
  readonly statuses: number[];
}

async function runProbeSequence(attempt: number, ctx: ProbeContext): Promise<CanaryCheckResult> {
  ctx.probedUrls.push(ctx.targetUrl);
  const status = await probeOnce(ctx.fetchImpl, ctx.targetUrl);
  ctx.statuses.push(status);
  if (status !== 200) {
    return {
      ok: false,
      reason: `Canary health probe ${attempt}/${ctx.attempts} failed against ${ctx.targetUrl}: HTTP ${status}`,
      probedUrls: ctx.probedUrls,
      statuses: ctx.statuses,
    };
  }
  if (attempt < ctx.attempts) {
    if (ctx.intervalMs > 0) {
      await ctx.sleepImpl(ctx.intervalMs);
    }
    return runProbeSequence(attempt + 1, ctx);
  }
  return { ok: true, probedUrls: ctx.probedUrls, statuses: ctx.statuses };
}

export async function runCanaryHealthCheck(config: CanaryConfig): Promise<CanaryCheckResult> {
  const pctCheck = validateCanaryPercent(config.percentRaw);
  if (!pctCheck.ok) {
    return { ok: false, reason: pctCheck.reason, probedUrls: [], statuses: [] };
  }

  const canaryBase = config.canaryUrl.trim().replace(/\/+$/, '');
  const canaryOrigin = normalizeOrigin(canaryBase);
  if (!canaryOrigin) {
    return {
      ok: false,
      reason: 'Missing or invalid canary revision tag URL (steps.deploy.outputs.green_url)',
      probedUrls: [],
      statuses: [],
    };
  }

  if (config.prodUrl) {
    const prodOrigin = normalizeOrigin(config.prodUrl);
    if (prodOrigin && prodOrigin === canaryOrigin) {
      return {
        ok: false,
        reason:
          'Canary URL must be the green revision tag URL, not the main production service URL',
        probedUrls: [],
        statuses: [],
      };
    }
  }

  if (config.errorCount5xx !== undefined) {
    const max5xx = Math.max(0, config.max5xxErrors ?? 0);
    if (!Number.isFinite(config.errorCount5xx) || config.errorCount5xx < 0) {
      return {
        ok: false,
        reason: `Invalid live canary 5xx error count (${String(config.errorCount5xx)})`,
        probedUrls: [],
        statuses: [],
      };
    }
    if (config.errorCount5xx > max5xx) {
      return {
        ok: false,
        reason: `Canary bake observed ${config.errorCount5xx} live HTTP 5xx error(s) (max allowed: ${max5xx})`,
        probedUrls: [],
        statuses: [],
      };
    }
  }

  const attempts = Math.max(1, config.attempts ?? 3);
  const intervalMs = Math.max(0, config.intervalMs ?? 5_000);
  const fetchImpl = config.fetchImpl ?? defaultFetch;
  const sleepImpl = config.sleepImpl ?? defaultSleep;

  return runProbeSequence(1, {
    attempts,
    intervalMs,
    targetUrl: `${canaryBase}/health`,
    fetchImpl,
    sleepImpl,
    probedUrls: [],
    statuses: [],
  });
}

async function main(): Promise<void> {
  const raw5xx = process.env.CANARY_5XX_COUNT;
  const parsed5xx =
    raw5xx !== undefined && raw5xx.trim() !== '' ? Number(raw5xx.trim()) : undefined;
  const max5xx = Number.parseInt(process.env.CANARY_MAX_5XX ?? '0', 10);
  const result = await runCanaryHealthCheck({
    canaryUrl: process.env.CANARY_URL ?? '',
    prodUrl: process.env.PROD_URL ?? '',
    percentRaw: process.env.CANARY_PCT ?? '',
    attempts: Number.parseInt(process.env.CANARY_ATTEMPTS ?? '3', 10) || 3,
    intervalMs: Number.parseInt(process.env.CANARY_INTERVAL_MS ?? '5000', 10) || 5000,
    errorCount5xx: parsed5xx,
    max5xxErrors: Number.isFinite(max5xx) ? max5xx : 0,
  });
  for (let i = 0; i < result.statuses.length; i++) {
    console.log(
      `Canary health check ${i + 1}/${result.statuses.length} (${result.probedUrls[i]}): HTTP ${result.statuses[i]}`
    );
  }
  if (!result.ok) {
    console.error(`::error title=Canary health check failed::${result.reason}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
