/**
 * Validation suite orchestration command.
 */

import { spawnSync } from 'child_process';
import { join } from 'path';
import { runArgv } from '../utils/argv.js';
import { PROJECT_ROOT, colors, icons, log } from './shared.js';

export async function handleValidate(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';
  const subArgs = args.slice(1);

  // Handle E2E validation
  if (subcommand === 'e2e') {
    const { handleValidateE2E } = await import('../commands/validate/validate-e2e.js');
    await handleValidateE2E(subArgs);
    return;
  }

  // Handle Memory E2E validation
  if (subcommand === 'memory-e2e' || subcommand === 'memory') {
    const { runMemoryE2EValidation } = await import('../commands/validate/validate-memory-e2e.js');
    const options = {
      mode: subArgs.includes('--quick')
        ? ('quick' as const)
        : subArgs.includes('--thorough')
          ? ('thorough' as const)
          : ('standard' as const),
      userId: subArgs.includes('--user') ? subArgs[subArgs.indexOf('--user') + 1] : undefined,
      cleanup: subArgs.includes('--cleanup'),
      reportFormat:
        subArgs.includes('--report') && subArgs[subArgs.indexOf('--report') + 1] === 'json'
          ? ('json' as const)
          : ('console' as const),
    };
    await runMemoryE2EValidation(options);
    return;
  }

  // Handle Memory Intelligence validation
  if (subcommand === 'memory-intelligence' || subcommand === 'mem-intel') {
    const { runMemoryIntelligenceValidation } =
      await import('../commands/validate/validate-memory-intelligence.js');
    const modeArg = subArgs.find((a) =>
      ['timing', 'phrasing', 'learning', 'e2e', 'all'].includes(a)
    );
    const options = {
      mode: (modeArg as 'timing' | 'phrasing' | 'learning' | 'e2e' | 'all') || 'all',
      reportFormat:
        subArgs.includes('--report') && subArgs[subArgs.indexOf('--report') + 1] === 'json'
          ? ('json' as const)
          : ('console' as const),
    };
    await runMemoryIntelligenceValidation(options);
    return;
  }

  // Handle Associative Cortex validation
  if (subcommand === 'cortex' || subcommand === 'associative-cortex') {
    const { runAssociativeCortexValidation } =
      await import('../commands/validate/validate-associative-cortex.js');
    const modeArg = subArgs.find((a) =>
      ['activation', 'links', 'narratives', 'connections', 'all'].includes(a)
    );
    const options = {
      mode: (modeArg as 'activation' | 'links' | 'narratives' | 'connections' | 'all') || 'all',
      reportFormat:
        subArgs.includes('--report') && subArgs[subArgs.indexOf('--report') + 1] === 'json'
          ? ('json' as const)
          : ('console' as const),
    };
    await runAssociativeCortexValidation(options);
    return;
  }

  // Handle Memory Lifecycle validation
  if (subcommand === 'lifecycle' || subcommand === 'memory-lifecycle') {
    const { runMemoryLifecycleValidation } =
      await import('../commands/validate/validate-memory-lifecycle.js');
    const modeArg = subArgs.find((a) =>
      ['decay', 'consolidation', 'health', 'jobs', 'all'].includes(a)
    );
    const options = {
      mode: (modeArg as 'decay' | 'consolidation' | 'health' | 'jobs' | 'all') || 'all',
      reportFormat:
        subArgs.includes('--report') && subArgs[subArgs.indexOf('--report') + 1] === 'json'
          ? ('json' as const)
          : ('console' as const),
    };
    await runMemoryLifecycleValidation(options);
    return;
  }

  // Handle Tools E2E validation
  if (subcommand === 'tools-e2e' || subcommand === 'tools') {
    // Import and run the tools E2E validator
    const validateToolsPath = join(
      PROJECT_ROOT,
      'apps',
      'cli',
      'src',
      'commands',
      'validate',
      'validate-tools-e2e.ts'
    );
    runArgv(['npx', 'tsx', validateToolsPath, ...subArgs]);
    return;
  }

  // Handle NL Routing validation
  if (subcommand === 'nl-routing' || subcommand === 'routing') {
    // Import and run the NL routing validator
    const validateNLPath = join(
      PROJECT_ROOT,
      'apps',
      'cli',
      'src',
      'commands',
      'validate',
      'validate-nl-routing.ts'
    );
    runArgv(['npx', 'tsx', validateNLPath, ...subArgs]);
    return;
  }

  // For other validations, delegate to the legacy validate script
  const validateScriptsDir = join(PROJECT_ROOT, 'apps', 'cli', 'src', 'commands', 'validate');

  log.header(`${icons.check} Validation`);

  if (!subcommand || subcommand === 'status') {
    console.log(`${colors.bold}Validate Commands:${colors.reset}\n`);
    console.log(
      `  ${colors.cyan}ferni validate voices${colors.reset}         - Validate voice IDs`
    );
    console.log(
      `  ${colors.cyan}ferni validate humanization${colors.reset}   - Validate humanization pipeline`
    );
    console.log(
      `  ${colors.cyan}ferni validate integrations${colors.reset}   - Validate external integrations`
    );
    console.log(
      `  ${colors.cyan}ferni validate persistence${colors.reset}    - Verify Firestore persistence`
    );
    console.log(
      `  ${colors.cyan}ferni validate e2e${colors.reset}            - E2E validation (tools, commands, API)`
    );
    console.log(
      `  ${colors.cyan}ferni validate e2e --ci${colors.reset}       - E2E with CI threshold check`
    );
    console.log(
      `  ${colors.cyan}ferni validate memory-e2e${colors.reset}     - Memory pipeline E2E (key moments, insights, etc.)`
    );
    console.log(
      `  ${colors.cyan}ferni validate memory-e2e --quick${colors.reset}     Quick mode (5 turns)`
    );
    console.log(
      `  ${colors.cyan}ferni validate memory-e2e --thorough${colors.reset}  Thorough mode (16+ turns)`
    );
    console.log(
      `  ${colors.cyan}ferni validate tools-e2e${colors.reset}      - Tool execution E2E (via /api/chat/tool)`
    );
    console.log(
      `  ${colors.cyan}ferni validate tools-e2e --quick${colors.reset}      Quick mode (~30 core tools)`
    );
    console.log(
      `  ${colors.cyan}ferni validate nl-routing${colors.reset}     - NL → Tool routing (via /api/chat/message)`
    );
    console.log(
      `  ${colors.cyan}ferni validate nl-routing --quick${colors.reset}     Quick mode (~40 core cases)`
    );
    console.log(
      `  ${colors.cyan}ferni validate memory-intelligence${colors.reset}    - Memory Intelligence system validation`
    );
    console.log(
      `  ${colors.cyan}ferni validate cortex${colors.reset}         - Associative Cortex validation`
    );
    console.log(
      `  ${colors.cyan}ferni validate lifecycle${colors.reset}      - Memory Lifecycle validation`
    );
    console.log(
      `  ${colors.cyan}ferni validate all${colors.reset}            - Run all validations`
    );
    return;
  }

  // Map subcommands to scripts
  const scripts: Record<string, string> = {
    voices: 'validate-voice-ids.ts',
    humanization: 'validate-humanization.ts',
    integrations: 'validate-integrations.ts',
    persistence: 'verify-persistence.ts',
  };

  if (subcommand === 'all') {
    // Run all validations including E2E and Memory E2E
    console.log(`${colors.cyan}Running all validations...${colors.reset}\n`);

    for (const [name, script] of Object.entries(scripts)) {
      console.log(`\n${colors.bold}━━━ ${name.toUpperCase()} ━━━${colors.reset}\n`);
      const scriptPath = join(validateScriptsDir, script);
      spawnSync('sh', ['-c', `npx tsx ${scriptPath}`], { stdio: 'inherit' });
    }

    // Run E2E validation
    console.log(`\n${colors.bold}━━━ E2E ━━━${colors.reset}\n`);
    const { handleValidateE2E } = await import('../commands/validate/validate-e2e.js');
    await handleValidateE2E([]);

    // Run Memory E2E validation
    console.log(`\n${colors.bold}━━━ MEMORY E2E ━━━${colors.reset}\n`);
    const { runMemoryE2EValidation } = await import('../commands/validate/validate-memory-e2e.js');
    await runMemoryE2EValidation({ mode: 'quick', cleanup: true });
    return;
  }

  const script = scripts[subcommand];
  if (!script) {
    log.error(`Unknown validation: ${subcommand}`);
    console.log(`\nAvailable: ${Object.keys(scripts).join(', ')}, e2e, all`);
    process.exit(1);
  }

  console.log(`${colors.cyan}Running ${subcommand} validation...${colors.reset}\n`);
  const scriptPath = join(validateScriptsDir, script);
  spawnSync('sh', ['-c', `npx tsx ${scriptPath}`], { stdio: 'inherit' });
}
