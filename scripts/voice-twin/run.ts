#!/usr/bin/env npx tsx
/** CLI runner: npx tsx scripts/voice-twin/run.ts [--trials=3] [--scenario=<id>] [--compact] @module scripts/voice-twin/run */

import { pathToFileURL } from 'node:url';

export interface RunCliOptions { readonly trials: number; readonly scenarioId?: string; readonly compact: boolean }

export function parseRunArgs(argv: readonly string[]): RunCliOptions {
  let trials = 3;
  let scenarioId: string | undefined;
  let compact = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--compact') compact = true;
    else if (arg.startsWith('--trials=')) { const n = Number(arg.slice(9)); if (Number.isInteger(n) && n >= 1) trials = n; }
    else if (arg === '--trials' && argv[i + 1]) { const n = Number(argv[++i]); if (Number.isInteger(n) && n >= 1) trials = n; }
    else if (arg.startsWith('--scenario=')) scenarioId = arg.slice(11);
    else if (arg === '--scenario' && argv[i + 1]) scenarioId = argv[++i];
  }
  return { trials, scenarioId, compact };
}

export async function executeVoiceTwinCli(argv: readonly string[]): Promise<{ readonly exitCode: number; readonly json: string }> {
  if (!process.env.LOG_LEVEL) process.env.LOG_LEVEL = 'silent';
  const [{ BUILT_IN_SCENARIOS }, { runVoiceTwinSuite }] = await Promise.all([import('./scenarios.js'), import('./session-runner.js')]);
  const opts = parseRunArgs(argv);
  const selected = opts.scenarioId ? BUILT_IN_SCENARIOS.filter((s) => s.id === opts.scenarioId) : BUILT_IN_SCENARIOS;
  const indent = opts.compact ? 0 : 2;
  if (selected.length === 0) {
    return { exitCode: 1, json: JSON.stringify({ passed: false, error: `Unknown scenario id: ${opts.scenarioId ?? ''}`, availableScenarios: BUILT_IN_SCENARIOS.map((s) => s.id) }, null, indent) };
  }
  const report = await runVoiceTwinSuite(selected, opts.trials);
  const summary = {
    passed: report.passed, trialsPerScenario: report.trialsPerScenario, scenarioCount: report.scenarioCount, passedScenarios: report.passedScenarios,
    consistency: report.consistency,
    scenarios: report.scenarios.map((s) => ({
      scenarioId: s.scenarioId, scenarioName: s.scenarioName, passed: s.passed, failures: s.failures,
      totalVirtualMs: s.totalVirtualMs, turnCount: s.turns.length, outboundCount: s.outboundLedger.length, actionAuditCount: s.actionAuditCount, digest: s.digest,
    })),
  };
  return { exitCode: report.passed ? 0 : 1, json: JSON.stringify(summary, null, indent) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  executeVoiceTwinCli(process.argv.slice(2))
    .then((r) => { process.stdout.write(`${r.json}\n`); process.exit(r.exitCode); })
    .catch((err: unknown) => { process.stderr.write(`voice-twin runner error: ${err instanceof Error ? err.message : String(err)}\n`); process.exit(1); });
}
