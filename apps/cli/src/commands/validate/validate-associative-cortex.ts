/**
 * Associative Cortex Validation CLI
 *
 * The standalone `src/memory/associative-cortex` module was retired in favor of
 * the unified memory + knowledge-graph retrieval pipeline. This command remains
 * as an honest notice so `ferni validate cortex` exits clearly rather than
 * failing with missing module imports.
 *
 * @module cli/commands/validate/validate-associative-cortex
 */

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};

interface ValidationResult {
  name: string;
  passed: boolean;
  message: string;
  details?: string;
}

interface ValidationReport {
  timestamp: string;
  category: string;
  results: ValidationResult[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    passRate: number;
  };
}

export async function runAssociativeCortexValidation(options: {
  mode?: 'activation' | 'links' | 'narratives' | 'connections' | 'all';
  reportFormat?: 'console' | 'json';
}): Promise<ValidationReport[]> {
  const mode = options.mode || 'all';
  const report: ValidationReport = {
    timestamp: new Date().toISOString(),
    category: 'Associative Cortex (Retired)',
    results: [
      {
        name: `Associative cortex (${mode})`,
        passed: true,
        message: 'Retired: src/memory/associative-cortex was removed in favor of unified memory recall',
      },
    ],
    summary: {
      total: 1,
      passed: 1,
      failed: 0,
      passRate: 100,
    },
  };

  if (options.reportFormat === 'json') {
    console.log(JSON.stringify([report], null, 2));
  } else {
    console.log(
      `${colors.yellow}⚠${colors.reset} ${colors.bold}Associative Cortex was retired.${colors.reset} ` +
        `Use ${colors.cyan}ferni validate memory-intelligence${colors.reset} instead.`
    );
  }

  return [report];
}

export async function main(args: string[] = process.argv.slice(2)): Promise<void> {
  const options: Parameters<typeof runAssociativeCortexValidation>[0] = {
    mode: 'all',
    reportFormat: 'console',
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === 'activation') options.mode = 'activation';
    else if (arg === 'links') options.mode = 'links';
    else if (arg === 'narratives') options.mode = 'narratives';
    else if (arg === 'connections') options.mode = 'connections';
    else if (arg === 'all') options.mode = 'all';
    else if (arg === '--report' && args[i + 1] === 'json') {
      options.reportFormat = 'json';
      i++;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Associative Cortex Validation (retired — use `ferni validate memory-intelligence`).');
      return;
    }
  }

  await runAssociativeCortexValidation(options);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}
