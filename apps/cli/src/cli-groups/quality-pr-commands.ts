/**
 * Quality, PR, tools, commands, and API inspection commands.
 */

import { spawnSync } from 'child_process';
import { PROJECT_ROOT, Spinner, colors, execCommand, log, messages } from './shared.js';

export async function handleQuality(args: string[]): Promise<void> {
  const subcommand = args[0] || 'all';

  log.header(`✅ Quality Checks`);

  const checks = {
    typecheck: { name: 'TypeScript', cmd: 'npm run typecheck' },
    lint: { name: 'ESLint', cmd: 'npm run lint' },
    format: { name: 'Prettier', cmd: 'npm run format:check' },
    test: { name: 'Unit Tests', cmd: 'npm test -- --run' },
    audit: { name: 'Code Quality', cmd: 'npm run audit quality' },
    arch: { name: 'Architecture', cmd: 'npm run quality:arch' },
    'dead-code': { name: 'Dead Code', cmd: 'npm run quality:dead-code' },
    imports: { name: 'Import Complexity', cmd: 'npm run quality:imports' },
    cohesion: { name: 'Module Cohesion', cmd: 'npm run quality:cohesion' },
    'api-surface': { name: 'API Surface', cmd: 'npm run quality:api-surface' },
    complexity: { name: 'Complexity', cmd: 'npm run quality:complexity' },
    naming: { name: 'Naming', cmd: 'npm run quality:naming' },
    jsdoc: { name: 'JSDoc Coverage', cmd: 'npm run quality:jsdoc' },
    bundle: { name: 'Bundle Size', cmd: 'npm run quality:bundle' },
    deps: { name: 'Dependency Freshness', cmd: 'npm run quality:deps' },
  };

  if (subcommand === 'quick') {
    console.log(`${colors.bold}Running quick checks (typecheck + lint)...${colors.reset}\n`);

    for (const key of ['typecheck', 'lint']) {
      const check = checks[key as keyof typeof checks];
      const spinner = new Spinner(`Running ${check.name}...`);
      spinner.start();

      const result = spawnSync('sh', ['-c', check.cmd], {
        cwd: PROJECT_ROOT,
        stdio: 'pipe',
      });

      spinner.stop(result.status === 0);

      if (result.status !== 0) {
        console.log(`\n${result.stdout?.toString() || result.stderr?.toString()}`);
      }
    }
  } else if (subcommand === 'deep') {
    // Deep architecture quality checks
    console.log(`${colors.bold}Running deep architecture quality checks...${colors.reset}\n`);

    const deepChecks = [
      'arch',
      'dead-code',
      'imports',
      'cohesion',
      'api-surface',
      'complexity',
      'naming',
    ];
    let passed = 0;
    let failed = 0;

    for (const key of deepChecks) {
      const check = checks[key as keyof typeof checks];
      const spinner = new Spinner(`Running ${check.name}...`);
      spinner.start();

      const result = spawnSync('sh', ['-c', check.cmd], {
        cwd: PROJECT_ROOT,
        stdio: 'pipe',
      });

      spinner.stop(result.status === 0);

      if (result.status === 0) {
        passed++;
      } else {
        failed++;
        // Show abbreviated output for failures
        const output = result.stdout?.toString() || result.stderr?.toString() || '';
        const lines = output.split('\n');
        const statusLine = lines.find((l: string) => l.includes('STATUS:'));
        if (statusLine) {
          console.log(`  ${colors.dim}${statusLine.trim()}${colors.reset}`);
        }
      }
    }

    console.log();
    if (failed === 0) {
      log.success(`All ${passed} deep checks passed!`);
    } else {
      log.warn(`${failed} check(s) have issues, ${passed} passed`);
      log.info('Run individual checks for details: ferni quality <check>');
    }
  } else if (subcommand === 'all') {
    console.log(`${colors.bold}Running all quality checks...${colors.reset}\n`);

    let passed = 0;
    let failed = 0;

    for (const [key, check] of Object.entries(checks)) {
      const spinner = new Spinner(`Running ${check.name}...`);
      spinner.start();

      const result = spawnSync('sh', ['-c', check.cmd], {
        cwd: PROJECT_ROOT,
        stdio: 'pipe',
      });

      spinner.stop(result.status === 0);

      if (result.status === 0) {
        passed++;
      } else {
        failed++;
        console.log(
          `\n${colors.dim}${result.stdout?.toString().slice(0, 500) || ''}${colors.reset}`
        );
      }
    }

    console.log();
    if (failed === 0) {
      log.success(`All ${passed} checks passed!`);
    } else {
      log.error(messages.validationFailed(failed, `${passed} checks passed.`));
    }
  } else if (checks[subcommand as keyof typeof checks]) {
    const check = checks[subcommand as keyof typeof checks];
    console.log(`${colors.bold}Running ${check.name}...${colors.reset}\n`);

    spawnSync('sh', ['-c', check.cmd], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  } else {
    log.error(messages.unknownCommand(subcommand));
    log.info(`Available: ${Object.keys(checks).join(', ')}, all, quick`);
  }
}

export async function handlePR(args: string[]): Promise<void> {
  const subcommand = args[0] || 'check';

  log.header(`🔀 Pull Request Workflow`);

  // Check if gh CLI is available
  const ghAvailable = execCommand('which gh 2>/dev/null');
  if (!ghAvailable) {
    log.error(messages.missingTool('GitHub CLI (gh)', 'Install from: https://cli.github.com'));
    log.info('Install: brew install gh');
    return;
  }

  if (subcommand === 'check') {
    console.log(`${colors.bold}Running PR readiness checks...${colors.reset}\n`);

    // Run quality checks
    const checks = [
      { name: 'TypeScript', cmd: 'npm run typecheck' },
      { name: 'ESLint', cmd: 'npm run lint' },
      { name: 'Tests', cmd: 'npm test -- --run' },
      { name: 'Token Drift', cmd: 'node design-system/check-drift.js' },
    ];

    let allPassed = true;
    for (const check of checks) {
      const spinner = new Spinner(`${check.name}...`);
      spinner.start();
      const result = spawnSync('sh', ['-c', check.cmd], {
        cwd: PROJECT_ROOT,
        stdio: 'pipe',
      });
      spinner.stop(result.status === 0);
      if (result.status !== 0) allPassed = false;
    }

    console.log();

    // Check git status
    console.log(`${colors.bold}Git Status:${colors.reset}\n`);
    const branch = execCommand('git rev-parse --abbrev-ref HEAD');
    const uncommitted = execCommand('git status --porcelain');
    const behind = execCommand('git rev-list --count HEAD..origin/main 2>/dev/null || echo 0');

    console.log(`  Branch: ${colors.cyan}${branch}${colors.reset}`);
    console.log(
      `  Uncommitted changes: ${uncommitted ? colors.yellow + 'Yes' : colors.green + 'None'}${colors.reset}`
    );
    console.log(
      `  Behind main: ${behind !== '0' ? colors.yellow + behind + ' commits' : colors.green + 'Up to date'}${colors.reset}`
    );

    console.log();
    if (allPassed && !uncommitted && behind === '0') {
      log.success('Ready to create PR!');
      log.info('Run: ferni pr create');
    } else {
      log.warn('Some checks need attention before creating PR');
    }
  }

  if (subcommand === 'create') {
    const title = args.slice(1).join(' ');

    if (!title) {
      log.info('Creating PR interactively...');
    }

    spawnSync('gh', ['pr', 'create', ...(title ? ['--title', title] : [])], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }

  if (subcommand === 'list') {
    console.log(`${colors.bold}Open Pull Requests:${colors.reset}\n`);

    spawnSync('gh', ['pr', 'list'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }

  if (subcommand === 'view') {
    const prNumber = args[1];

    spawnSync('gh', ['pr', 'view', ...(prNumber ? [prNumber] : [])], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }

  if (subcommand === 'merge') {
    const prNumber = args[1];

    spawnSync('gh', ['pr', 'merge', ...(prNumber ? [prNumber] : []), '--squash'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }
}

export async function handleTools(args: string[]): Promise<void> {
  // Delegate to the comprehensive tools command module
  const { handleTools: handler } = await import('../commands/tools/tools.js');
  await handler(args);
}

export async function handleCommands(args: string[]): Promise<void> {
  // Delegate to the commands module
  const { handleCommands: handler } = await import('../commands/commands/commands.js');
  await handler(args);
}

export async function handleApi(args: string[]): Promise<void> {
  // Delegate to the API module
  const { handleApi: handler } = await import('../commands/api/api.js');
  await handler(args);
}
