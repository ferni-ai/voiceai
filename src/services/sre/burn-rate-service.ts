/**
 * Fleet 6-SLI burn-rate evaluation service and Glass-to-Glass trace waterfall.
 *
 * Fail-loud (`'data_unavailable'`), `AlertIncidents` dedupe + `opsAlert()`,
 * gated by `SRE_BURN_RATE_ALERTS` (`default: 'off'`), strictly zero PII.
 *
 * @module services/sre/burn-rate-service
 */
import {
  evaluateAllSlos,
  evaluateSloBurn,
  isSloBurnAlertsEnabled,
} from '../../observability/slo/burn-rate-engine.js';
import {
  REQUIRED_SLO_IDS,
  loadDefaultSloCatalog,
  parseSloCatalog,
} from '../../observability/slo/slo-catalog.js';
import { createLogger } from '../../utils/safe-logger.js';
import { AlertIncidents } from '../analytics/call-quality-incidents.js';
import { opsAlert } from '../platform/ops-alert.js';

import { dispatchEscalations, toSliResult, toUnavailableResult } from './burn-rate-alerts.js';
import { sanitizeErrorCode } from './burn-rate-bigquery.js';
import { createDefaultSloSources, queryWaterfallPercentiles } from './burn-rate-sources.js';

import type { Env } from '../../config/env-flag.js';
import type {
  AllSlosBurnEvaluation,
  SloBurnBreach,
  SloWindowSamples,
} from '../../observability/slo/burn-rate-engine.js';
import type { BurnSeverity, SloCatalog, SloId } from '../../observability/slo/slo-catalog.js';
import type { BurnEscalationRecord, EscalateFn, SliEvaluationResult } from './burn-rate-alerts.js';
import type { BqQueryRunner } from './burn-rate-bigquery.js';
import type {
  CloudRunMetricsReader,
  HopPercentiles,
  SloSampleSourceMap,
} from './burn-rate-sources.js';

const log = createLogger({ module: 'sre-burn-rate-service' });
const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000;
const SEVERITY_WEIGHT: Readonly<Record<BurnSeverity, number>> = { page: 2, ticket: 1 };
const defaultIncidents = new AlertIncidents();

type FleetStatus = 'disabled' | 'ok' | 'breached' | 'data_unavailable';

export interface SloBurnReport {
  readonly enabled: boolean;
  readonly status: FleetStatus;
  readonly catalogVersion: number;
  readonly highestSeverity: BurnSeverity | null;
  readonly slos: readonly SliEvaluationResult[];
  readonly breaches: readonly SloBurnBreach[];
  readonly unavailableSlos: readonly SloId[];
  readonly escalations: readonly BurnEscalationRecord[];
  readonly evaluatedAtIso: string;
}

export interface TraceWaterfallReport {
  readonly status: 'ok' | 'data_unavailable';
  readonly windowMinutes: number;
  readonly sampleCount: number | null;
  readonly hops: readonly HopPercentiles[];
  readonly reason: string | null;
  readonly collectedAtIso: string;
}

interface BurnRateServiceOptions {
  readonly env?: Env;
  readonly nowMs?: number;
  readonly deployEnv?: 'prod' | 'dev';
  readonly projectId?: string;
  readonly uiServiceName?: string;
  readonly timeoutMs?: number;
  readonly catalog?: SloCatalog;
  readonly sources?: Partial<SloSampleSourceMap>;
  readonly runBqQuery?: BqQueryRunner;
  readonly readCloudRun?: CloudRunMetricsReader;
  readonly incidents?: AlertIncidents;
  readonly escalate?: EscalateFn;
  readonly cooldownMs?: number;
  readonly notify?: boolean;
}

interface TraceWaterfallOptions {
  readonly windowMinutes?: number;
  readonly deployEnv?: 'prod' | 'dev';
  readonly projectId?: string;
  readonly timeoutMs?: number;
  readonly nowMs?: number;
  readonly runBqQuery?: BqQueryRunner;
}

interface FetchSlosInput {
  readonly catalog: SloCatalog;
  readonly defaultSources: SloSampleSourceMap;
  readonly overrides: Partial<SloSampleSourceMap> | undefined;
  readonly env: Env;
  readonly now: number;
  readonly evaluatedAtIso: string;
}

function resolveIso(nowMs: number | undefined): { readonly now: number; readonly iso: string } {
  const now = nowMs ?? Date.now();
  if (!Number.isFinite(now)) throw new RangeError('nowMs must be a finite timestamp');
  return { now, iso: new Date(now).toISOString() };
}

function pickHighestSeverity(breaches: readonly SloBurnBreach[]): BurnSeverity | null {
  let highest: BurnSeverity | null = null;
  for (const breach of breaches) {
    if (highest === null || SEVERITY_WEIGHT[breach.severity] > SEVERITY_WEIGHT[highest]) {
      highest = breach.severity;
    }
  }
  return highest;
}

async function fetchAndEvaluateSlos(
  input: FetchSlosInput
): Promise<readonly SliEvaluationResult[]> {
  const { catalog, defaultSources, overrides, env, now, evaluatedAtIso } = input;
  const sloById = new Map(catalog.slos.map((s) => [s.id, s]));
  const samplesBySlo: Partial<Record<SloId, SloWindowSamples>> = {};
  const unavailable = new Map<SloId, string>();

  await Promise.all(
    REQUIRED_SLO_IDS.map(async (sloId) => {
      const slo = sloById.get(sloId);
      if (!slo) return;
      const fetcher = overrides?.[sloId] ?? defaultSources[sloId];
      try {
        samplesBySlo[sloId] = await fetcher(slo);
      } catch (error: unknown) {
        const reason = sanitizeErrorCode(error);
        unavailable.set(sloId, reason);
        log.warn(
          { sloId, source: slo.source, status: 'data_unavailable', reason },
          'SLI data source unavailable during burn-rate evaluation'
        );
      }
    })
  );

  if (unavailable.size === 0) {
    const fleet: AllSlosBurnEvaluation = evaluateAllSlos(catalog, samplesBySlo, {
      env,
      nowMs: now,
    });
    const evalById = new Map(fleet.evaluations.map((ev) => [ev.sloId, ev]));
    return catalog.slos.map((slo) => {
      const ev = evalById.get(slo.id);
      return ev ? toSliResult(slo, ev) : toUnavailableResult(slo, 'missing_eval', evaluatedAtIso);
    });
  }

  return catalog.slos.map((slo) => {
    const reason = unavailable.get(slo.id);
    if (reason !== undefined) return toUnavailableResult(slo, reason, evaluatedAtIso);
    const ev = evaluateSloBurn(slo, catalog.burnWindows, samplesBySlo[slo.id] ?? {}, {
      env,
      nowMs: now,
    });
    return toSliResult(slo, ev);
  });
}

function summarizeFleet(
  slos: readonly SliEvaluationResult[],
  options: BurnRateServiceOptions,
  now: number
): Omit<SloBurnReport, 'enabled' | 'catalogVersion' | 'evaluatedAtIso'> {
  const breaches = slos
    .flatMap((entry) => entry.breaches)
    .sort((a, b) => {
      const delta = SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity];
      return delta !== 0 ? delta : b.burnRateThreshold - a.burnRateThreshold;
    });
  const unavailableSlos = slos
    .filter((entry) => entry.status === 'data_unavailable')
    .map((entry) => entry.sloId);
  const highestSeverity = pickHighestSeverity(breaches);
  const escalations =
    options.notify === false
      ? []
      : dispatchEscalations({
          slos,
          breaches,
          incidents: options.incidents ?? defaultIncidents,
          escalate: options.escalate ?? opsAlert,
          now,
          cooldownMs: options.cooldownMs ?? DEFAULT_COOLDOWN_MS,
        });
  const status: FleetStatus =
    breaches.length > 0 ? 'breached' : unavailableSlos.length > 0 ? 'data_unavailable' : 'ok';

  log.info(
    {
      status,
      sloCount: slos.length,
      breachCount: breaches.length,
      unavailableCount: unavailableSlos.length,
      highestSeverity,
    },
    'Completed SRE 6-SLI burn-rate evaluation'
  );
  return { status, highestSeverity, slos, breaches, unavailableSlos, escalations };
}

function buildDisabledReport(catalogVersion: number, evaluatedAtIso: string): SloBurnReport {
  return {
    enabled: false,
    status: 'disabled',
    catalogVersion,
    highestSeverity: null,
    slos: [],
    breaches: [],
    unavailableSlos: [],
    escalations: [],
    evaluatedAtIso,
  };
}

/** Evaluates all 6 production SLIs; byte-identical NOOP when `SRE_BURN_RATE_ALERTS` is off. */
export async function evaluateFleetSloBurn(
  options: BurnRateServiceOptions = {}
): Promise<SloBurnReport> {
  const env = options.env ?? process.env;
  const { now, iso: evaluatedAtIso } = resolveIso(options.nowMs);
  const catalog = options.catalog ? parseSloCatalog(options.catalog) : loadDefaultSloCatalog();
  if (!isSloBurnAlertsEnabled(env)) return buildDisabledReport(catalog.version, evaluatedAtIso);

  const defaultSources = createDefaultSloSources(options);
  const slos = await fetchAndEvaluateSlos({
    catalog,
    defaultSources,
    overrides: options.sources,
    env,
    now,
    evaluatedAtIso,
  });
  return {
    enabled: true,
    catalogVersion: catalog.version,
    evaluatedAtIso,
    ...summarizeFleet(slos, options, now),
  };
}

/** Fetches p50/p95/p99 hop latency breakdown; fails loud with `'data_unavailable'` on error. */
export async function getTraceWaterfall(
  options: TraceWaterfallOptions = {}
): Promise<TraceWaterfallReport> {
  const windowMinutes = options.windowMinutes ?? 60;
  const { iso: collectedAtIso } = resolveIso(options.nowMs);
  try {
    const { sampleCount, hops } = await queryWaterfallPercentiles({ ...options, windowMinutes });
    log.info({ windowMinutes, sampleCount, status: 'ok' }, 'Fetched voice trace waterfall');
    return { status: 'ok', windowMinutes, sampleCount, hops, reason: null, collectedAtIso };
  } catch (error: unknown) {
    const reason = sanitizeErrorCode(error);
    log.warn({ windowMinutes, status: 'data_unavailable', reason }, 'Trace waterfall unavailable');
    return {
      status: 'data_unavailable',
      windowMinutes,
      sampleCount: null,
      hops: [],
      reason,
      collectedAtIso,
    };
  }
}
