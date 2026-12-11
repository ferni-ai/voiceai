#!/usr/bin/env npx tsx
/**
 * CI & local audit for feature-flag graduation governance and stale dark launches.
 *
 * Matches `scripts/flags/expiry.ts` conventions:
 *   pnpm flags:graduation                # validate manifest + report stale dark launches
 *   pnpm flags:graduation --json         # machine-readable JSON report
 *   pnpm flags:graduation --strict       # fail exit 1 on any stale/expired finding
 *   pnpm flags:graduation --today=YYYY-MM-DD --stale-days=30
 */
import { pathToFileURL } from 'node:url';

import { FLAG_MANIFEST } from '../../src/config/flag-manifest.js';
import { FLAG_EXPIRY_BACKFILL } from '../../src/config/flag-lifecycle-backfill.js';
import {
  GRADUATION_MANIFEST,
  getGraduationEntry,
  validateGraduationManifest,
  type GraduationManifestEntry,
} from '../../src/config/flag-graduation-manifest.js';
import {
  DEFAULT_STALE_WINDOW_DAYS,
  detectStaleFlags,
  type GraduationFlagKind,
  type StaleFlagAuditReport,
  type StaleFlagInput,
} from '../../src/config/flag-graduation-policy.js';
import { createLogger } from '../../src/utils/safe-logger.js';

const log = createLogger({ module: 'flag-graduation-check' });

export interface GraduationCheckCliOptions {
  readonly today: string;
  readonly staleWindowDays: number;
  readonly strict: boolean;
  readonly json: boolean;
  readonly manifestEntries?: readonly GraduationManifestEntry[];
}

export interface GraduationCheckResult {
  readonly exitCode: number;
  readonly manifestErrors: readonly string[];
  readonly audit: StaleFlagAuditReport;
  readonly wave0Count: number;
  readonly deferredCount: number;
  readonly retireCount: number;
}

interface ManifestLikeEntry {
  readonly default: string;
  readonly owner: string;
  readonly kind?: GraduationFlagKind;
  readonly expires?: string;
  readonly firstSeen?: string;
}

function buildStaleInputs(
  manifestMap: Readonly<Record<string, ManifestLikeEntry>>,
  entriesByFlag: ReadonlyMap<string, GraduationManifestEntry>
): StaleFlagInput[] {
  const inputs: StaleFlagInput[] = [];
  for (const flag of Object.keys(manifestMap).sort()) {
    const entry = manifestMap[flag];
    const backfill = FLAG_EXPIRY_BACKFILL[flag];
    const kind: GraduationFlagKind = entry.kind ?? 'experiment';
    const expiresOn = entry.expires ?? backfill?.expires;
    const firstSeen = entry.firstSeen ?? backfill?.firstSeen;
    const grad = entriesByFlag.get(flag);

    inputs.push({
      flag,
      kind,
      defaultValue: entry.default,
      owner: entry.owner,
      expiresOn,
      firstSeen,
      disposition: grad?.disposition,
      deferredWave: grad?.wave ?? null,
    });
  }
  return inputs;
}

/**
 * Executes manifest integrity validation and stale-flag dark-launch detection.
 */
export function runFlagGraduationCheck(options: GraduationCheckCliOptions): GraduationCheckResult {
  const entries = options.manifestEntries ?? GRADUATION_MANIFEST;
  const manifestMap = FLAG_MANIFEST as Readonly<Record<string, ManifestLikeEntry>>;
  const registeredFlags = new Set(Object.keys(manifestMap));
  const manifestErrors = validateGraduationManifest(registeredFlags, entries);

  const entriesByFlag =
    options.manifestEntries !== undefined
      ? new Map(entries.map((entry) => [entry.flag, entry]))
      : new Map(
          entries
            .map((entry) => {
              const resolved = getGraduationEntry(entry.flag);
              return resolved ? ([entry.flag, resolved] as const) : null;
            })
            .filter((pair): pair is readonly [string, GraduationManifestEntry] => pair !== null)
        );

  const inputs = buildStaleInputs(manifestMap, entriesByFlag);
  const audit = detectStaleFlags(inputs, {
    today: options.today,
    staleWindowDays: options.staleWindowDays,
  });

  const strictBlockingCount =
    audit.counts.expired + audit.counts.missingExpiry + audit.counts.darkLaunchStale;
  const hasBlockingFailure =
    manifestErrors.length > 0 || (options.strict && strictBlockingCount > 0);
  const exitCode = hasBlockingFailure ? 1 : 0;

  let wave0Count = 0;
  let deferredCount = 0;
  let retireCount = 0;
  for (const entry of entries) {
    if (entry.disposition === 'promote_wave0') wave0Count++;
    else if (entry.disposition === 'defer_wave8_12') deferredCount++;
    else if (entry.disposition === 'retire') retireCount++;
  }

  log.info(
    {
      today: options.today,
      strict: options.strict,
      exitCode,
      manifestErrorCount: manifestErrors.length,
      totalInspected: audit.totalInspected,
      expiredCount: audit.counts.expired,
      missingExpiryCount: audit.counts.missingExpiry,
      darkLaunchStaleCount: audit.counts.darkLaunchStale,
      retireCount: audit.counts.retireCandidate,
    },
    'flag graduation check completed'
  );

  return {
    exitCode,
    manifestErrors,
    audit,
    wave0Count,
    deferredCount,
    retireCount,
  };
}

export function parseCliArgs(argv: readonly string[]): GraduationCheckCliOptions {
  const todayArg = argv.find((a) => a.startsWith('--today='))?.slice('--today='.length);
  const staleArg = argv.find((a) => a.startsWith('--stale-days='))?.slice('--stale-days='.length);
  const parsedStale = staleArg ? Number.parseInt(staleArg, 10) : DEFAULT_STALE_WINDOW_DAYS;
  const staleWindowDays =
    Number.isFinite(parsedStale) && parsedStale > 0 ? parsedStale : DEFAULT_STALE_WINDOW_DAYS;

  return {
    today: todayArg ?? new Date().toISOString().slice(0, 10),
    staleWindowDays,
    strict: argv.includes('--strict'),
    json: argv.includes('--json'),
  };
}

function formatTextReport(result: GraduationCheckResult): string {
  const lines: string[] = [
    `Flag Graduation Audit (${result.audit.today}, stale window: ${result.audit.staleWindowDays}d)`,
    `  Registered flags inspected : ${result.audit.totalInspected}`,
    `  Wave 0 promotion manifest  : ${result.wave0Count}`,
    `  Wave 8-12 deferred         : ${result.deferredCount}`,
    `  Retire candidates          : ${result.retireCount}`,
    `  Manifest validation errors : ${result.manifestErrors.length}`,
    `  Expired experiments        : ${result.audit.counts.expired}`,
    `  Missing expiry dates       : ${result.audit.counts.missingExpiry}`,
    `  Stale dark launches        : ${result.audit.counts.darkLaunchStale}`,
  ];

  if (result.manifestErrors.length > 0) {
    lines.push('', 'Manifest Errors:');
    for (const err of result.manifestErrors) {
      lines.push(`  - ${err}`);
    }
  }

  if (result.audit.findings.length > 0) {
    lines.push('', 'Top Findings (first 25):');
    for (const f of result.audit.findings.slice(0, 25)) {
      const detail =
        f.daysDark !== undefined
          ? `${f.daysDark}d dark`
          : f.expiresOn
            ? `expires ${f.expiresOn}`
            : 'no expiry';
      lines.push(`  - [${f.reason}] ${f.flag} (${f.owner}, ${detail}): ${f.remediation}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

function main(): void {
  const options = parseCliArgs(process.argv.slice(2));
  const result = runFlagGraduationCheck(options);
  const output = options.json ? `${JSON.stringify(result, null, 2)}\n` : formatTextReport(result);
  process.stdout.write(output);
  process.exit(result.exitCode);
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  main();
}
