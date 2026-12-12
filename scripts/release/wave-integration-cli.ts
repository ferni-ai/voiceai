import { DEFAULT_MANIFEST_PATH } from './release-train-schema.ts';
import {
  ALL_GATE_NAMES,
  type GateName,
  type WaveIntegrationReport,
} from './wave-integration-types.ts';

export interface WaveCheckCliOptions {
  readonly wave?: string;
  readonly branches: readonly string[];
  readonly baseRef?: string;
  readonly remote: string;
  readonly manifestPath: string;
  readonly prStatePath?: string;
  readonly firestoreDeployed: readonly string[];
  readonly crisisApproved: readonly string[];
  readonly runUnitTests: boolean;
  readonly skipGates: readonly GateName[];
  readonly bisectOnFailure: boolean;
  readonly json: boolean;
}

export interface WaveCheckCliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const VALID_GATE_SET = new Set<string>(ALL_GATE_NAMES);

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function parseGateNames(raw: string): GateName[] {
  const parsed: GateName[] = [];
  for (const name of splitCsv(raw)) {
    if (!VALID_GATE_SET.has(name)) {
      throw new Error(`Unknown gate "${name}". Valid gates: ${ALL_GATE_NAMES.join(', ')}`);
    }
    parsed.push(name as GateName);
  }
  return parsed;
}

interface MutableCliState {
  wave?: string;
  branches: string[];
  baseRef?: string;
  remote: string;
  manifestPath: string;
  prStatePath?: string;
  firestoreDeployed: string[];
  crisisApproved: string[];
  runUnitTests: boolean;
  skipGates: GateName[];
  bisectOnFailure: boolean;
  json: boolean;
}

const VALUE_FLAGS = new Set([
  '--wave',
  '--branches',
  '--base',
  '--remote',
  '--manifest',
  '--pr-state',
  '--firestore-deployed',
  '--crisis-approved',
  '--skip-gates',
]);

function consumeValueFlag(flag: string, value: string, state: MutableCliState): boolean {
  if (flag === '--wave') state.wave = value;
  else if (flag === '--branches') state.branches.push(...splitCsv(value));
  else if (flag === '--base') state.baseRef = value;
  else if (flag === '--remote') state.remote = value;
  else if (flag === '--manifest') state.manifestPath = value;
  else if (flag === '--pr-state') state.prStatePath = value;
  else if (flag === '--firestore-deployed') state.firestoreDeployed.push(...splitCsv(value));
  else if (flag === '--crisis-approved') state.crisisApproved.push(...splitCsv(value));
  else if (flag === '--skip-gates') state.skipGates.push(...parseGateNames(value));
  else return false;
  return true;
}

export function parseWaveCheckArgs(argv: readonly string[]): WaveCheckCliOptions {
  const state: MutableCliState = {
    branches: [],
    remote: 'origin',
    manifestPath: DEFAULT_MANIFEST_PATH,
    firestoreDeployed: [],
    crisisApproved: [],
    runUnitTests: false,
    skipGates: [],
    bisectOnFailure: true,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    else if (arg === '--run-unit-tests') state.runUnitTests = true;
    else if (arg === '--no-bisect') state.bisectOnFailure = false;
    else if (arg === '--json') state.json = true;
    else if (arg.includes('=')) {
      const eq = arg.indexOf('=');
      if (!consumeValueFlag(arg.slice(0, eq), arg.slice(eq + 1), state)) {
        throw new Error(`Unknown argument: "${arg}"`);
      }
    } else if (VALUE_FLAGS.has(arg) && argv[i + 1] !== undefined) {
      consumeValueFlag(arg, argv[++i], state);
    } else {
      throw new Error(`Unknown or incomplete argument: "${arg}"`);
    }
  }
  return state;
}

function appendMergeFailureLines(report: WaveIntegrationReport, lines: string[]): void {
  if (report.mergeResult.ok) return;
  if (report.mergeResult.conflictingFiles.length > 0) {
    lines.push(`Conflicting files: ${report.mergeResult.conflictingFiles.join(', ')}`);
    return;
  }
  const failedStep = report.mergeResult.steps.find((s) => s.status !== 'merged');
  if (failedStep?.detail) lines.push(`Merge error detail: ${failedStep.detail.split('\n')[0]}`);
}

export function formatWaveIntegrationReport(report: WaveIntegrationReport): string {
  const branchSummary =
    report.targetBranches.map((b) => (b.prId ? `${b.prId}:${b.branch}` : b.branch)).join(', ') ||
    '(none)';
  const lines: string[] = [
    `Wave Integration Check: ${report.ok ? 'PASS' : 'FAIL'} (${report.repo}, base=${report.baseRef} @ ${report.baseSha.slice(0, 12)}, wave=${report.waveId ?? 'custom'})`,
    `Target branches (${report.targetBranches.length}): ${branchSummary}`,
    `Merge phase: ${report.mergeResult.ok ? 'CLEAN' : `FAILED on ${report.mergeResult.failedBranch ?? 'unknown'}`} | cleanup: ${report.cleanedUp ? 'ok' : 'FAILED'}`,
  ];

  appendMergeFailureLines(report, lines);

  if (report.gates.length > 0) {
    lines.push('', 'Semantic Verification Gates:');
    for (const gate of report.gates) {
      lines.push(
        `  - [${gate.status.toUpperCase()}] ${gate.gate} (${gate.durationMs}ms): ${gate.summary}`
      );
      if (gate.status === 'failed' && gate.output) {
        const preview = gate.output.split('\n').slice(0, 8).join('\n    ');
        lines.push(`    ${preview}`);
      }
    }
  }

  if (report.bisection.length > 0) {
    lines.push('', 'Failure Bisection:');
    for (const finding of report.bisection) {
      lines.push(
        `  - [${finding.kind}] ${finding.gate}: ${finding.detail} (probes=${finding.probesRun})`
      );
    }
  }

  return `${lines.join('\n')}\n`;
}
