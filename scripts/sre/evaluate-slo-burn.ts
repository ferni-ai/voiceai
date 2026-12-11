#!/usr/bin/env npx tsx
/**
 * 5-minute SRE SLO burn-rate evaluator CLI (scheduled by `.github/workflows/slo-burn-monitor.yml`).
 *
 * Exit codes: 0 ok/disabled, 1 breached, 2 data_unavailable. Strictly zero PII.
 */
import { writeFileSync } from 'node:fs';

// eslint-disable-next-line no-restricted-imports -- CLI script outside src/
import {
  evaluateFleetSloBurn,
  type SloBurnReport,
} from '../../src/services/sre/burn-rate-service.js';

interface CliArgs {
  readonly deployEnv: 'prod' | 'dev';
  readonly projectId?: string;
  readonly jsonOut?: string;
  readonly dryRun: boolean;
}

function parseCliArgs(argv: readonly string[]): CliArgs {
  let deployEnv: 'prod' | 'dev' = 'prod';
  let projectId: string | undefined;
  let jsonOut: string | undefined;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--env') {
      const next = argv[++i];
      if (next !== 'prod' && next !== 'dev') {
        throw new Error(`Invalid --env value: ${String(next)} (expected prod|dev)`);
      }
      deployEnv = next;
    } else if (arg === '--project') {
      projectId = argv[++i];
    } else if (arg === '--json-out') {
      jsonOut = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { deployEnv, projectId, jsonOut, dryRun };
}

function exitCodeFor(report: SloBurnReport): number {
  if (report.status === 'breached') return 1;
  if (report.status === 'data_unavailable') return 2;
  return 0;
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const report = await evaluateFleetSloBurn({
    deployEnv: args.deployEnv,
    projectId: args.projectId ?? process.env.GOOGLE_CLOUD_PROJECT,
    notify: !args.dryRun,
  });

  if (args.jsonOut) {
    writeFileSync(args.jsonOut, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  process.stdout.write(
    `status=${report.status} enabled=${report.enabled} slos=${report.slos.length} breaches=${report.breaches.length} unavailable=${report.unavailableSlos.length}\n`
  );
  process.exitCode = exitCodeFor(report);
}

void main().catch((error: unknown) => {
  const code = error instanceof Error ? error.name : 'UnknownError';
  process.stderr.write(`slo-burn-evaluator failed (${code})\n`);
  process.exitCode = 2;
});
