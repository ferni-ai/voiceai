/**
 * Operations management command.
 */

import { spawnSync } from 'child_process';
import { join } from 'path';
import { argv, runArgv } from '../utils/argv.js';
import { handleAgentLogs } from './logs-commands.js';
import { PROJECT_ROOT, colors, log } from './shared.js';

export async function handleOps(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`🔧 Operations`);

  const cliCommandsDir = join(PROJECT_ROOT, 'apps/cli/src/commands/ops');
  const scriptsDir = join(PROJECT_ROOT, 'scripts');

  if (!subcommand || subcommand === 'status') {
    console.log(`${colors.bold}Operations Commands:${colors.reset}\n`);
    console.log(
      `  ${colors.cyan}ferni ops zombies${colors.reset}      - Cleanup zombie Cloud Run revisions`
    );
    console.log(
      `  ${colors.cyan}ferni ops diagnose${colors.reset}     - Diagnose disconnect issues`
    );
    console.log(
      `  ${colors.cyan}ferni ops health${colors.reset}       - Run health checks with alerts`
    );
    console.log(
      `  ${colors.cyan}ferni ops memory${colors.reset}       - Memory system scheduler management`
    );
    console.log(`  ${colors.cyan}ferni ops ttl-cleanup${colors.reset}  - Run TTL data cleanup`);
    console.log(
      `  ${colors.cyan}ferni ops semantic${colors.reset}     - Semantic store management`
    );
    console.log(
      `  ${colors.cyan}ferni ops scheduler${colors.reset}    - Setup GCP Cloud Scheduler`
    );
    console.log(
      `  ${colors.cyan}ferni ops logs${colors.reset}         - Stream voice agent logs (LiveKit Cloud)`
    );
    console.log(
      `  ${colors.cyan}ferni ops dashboard${colors.reset}    - Generate CI/CD health dashboard`
    );
    console.log(
      `  ${colors.cyan}ferni ops metrics${colors.reset}      - Collect and display CI metrics`
    );
    return;
  }

  if (subcommand === 'zombies') {
    const fix = args.includes('--fix');
    console.log(`${colors.cyan}Checking for zombie revisions...${colors.reset}\n`);
    const cmd = fix
      ? `npx tsx ${cliCommandsDir}/cleanup-zombies.ts --fix`
      : `npx tsx ${cliCommandsDir}/cleanup-zombies.ts`;
    spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
  }

  if (subcommand === 'diagnose') {
    console.log(`${colors.cyan}Diagnosing disconnect issues...${colors.reset}\n`);
    spawnSync('npx', ['tsx', `${cliCommandsDir}/diagnose-disconnects.ts`, ...args.slice(1)], {
      stdio: 'inherit',
    });
  }

  if (subcommand === 'health') {
    const alert = args.includes('--alert');
    console.log(`${colors.cyan}Running health checks...${colors.reset}\n`);
    const cmd = alert
      ? `npx tsx ${cliCommandsDir}/health-check.ts --alert`
      : `npx tsx ${cliCommandsDir}/health-check.ts`;
    spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
  }

  if (subcommand === 'ttl-cleanup') {
    const dryRun = args.includes('--dry-run');
    console.log(`${colors.cyan}Running TTL cleanup...${colors.reset}\n`);
    const cmd = dryRun
      ? `DRY_RUN=true npx tsx ${PROJECT_ROOT}/src/services/data-layer/ttl-cleanup.ts`
      : `npx tsx ${PROJECT_ROOT}/src/services/data-layer/ttl-cleanup.ts`;
    spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
  }

  if (subcommand === 'semantic') {
    const action = args[1] || 'status';
    const dryRun = args.includes('--dry-run');

    if (action === 'deploy') {
      console.log(`${colors.cyan}Deploying semantic store...${colors.reset}\n`);
      const cmd = dryRun
        ? `npx tsx ${scriptsDir}/deploy-semantic-store.ts --dry-run`
        : `npx tsx ${scriptsDir}/deploy-semantic-store.ts`;
      spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
    } else if (action === 'backfill') {
      console.log(`${colors.cyan}Running semantic backfill...${colors.reset}\n`);
      const cmd = dryRun
        ? `npx tsx ${scriptsDir}/backfill-semantic-index.ts --dry-run`
        : `npx tsx ${scriptsDir}/backfill-semantic-index.ts`;
      spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
    } else {
      console.log(`${colors.bold}Semantic Store Commands:${colors.reset}\n`);
      console.log(
        `  ${colors.cyan}ferni ops semantic deploy${colors.reset}    - Deploy semantic store`
      );
      console.log(
        `  ${colors.cyan}ferni ops semantic backfill${colors.reset}  - Run semantic backfill`
      );
    }
  }

  if (subcommand === 'memory' || subcommand.startsWith('memory:')) {
    // Handle memory:xxx shorthand syntax
    const action = subcommand.includes(':') ? subcommand.split(':')[1] : args[1] || 'status';
    const subArgs = subcommand.includes(':') ? args.slice(1) : args.slice(2);
    const dryRun = args.includes('--dry-run');

    if (action === 'deploy-scheduler' || action === 'deploy') {
      console.log(`${colors.cyan}Deploying memory scheduler jobs...${colors.reset}\n`);
      const cmd = dryRun
        ? `npx tsx ${cliCommandsDir}/memory-scheduler.ts deploy --dry-run`
        : `npx tsx ${cliCommandsDir}/memory-scheduler.ts deploy`;
      spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
    } else if (action === 'scheduler-status' || action === 'status') {
      console.log(`${colors.cyan}Checking memory scheduler status...${colors.reset}\n`);
      spawnSync('sh', ['-c', `npx tsx ${cliCommandsDir}/memory-scheduler.ts status`], {
        stdio: 'inherit',
      });
    } else if (action === 'trigger') {
      const jobName = subArgs[0];
      if (!jobName) {
        console.log(
          `${colors.red}Please specify a job name: ferni ops memory:trigger <job-name>${colors.reset}`
        );
        return;
      }
      console.log(`${colors.cyan}Triggering memory job: ${jobName}...${colors.reset}\n`);
      runArgv(argv`npx tsx ${cliCommandsDir}/memory-scheduler.ts trigger ${jobName}`);
    } else if (action === 'list') {
      console.log(`${colors.cyan}Available memory jobs:${colors.reset}\n`);
      spawnSync('sh', ['-c', `npx tsx ${cliCommandsDir}/memory-scheduler.ts list`], {
        stdio: 'inherit',
      });
    } else {
      console.log(`${colors.bold}Memory System Commands:${colors.reset}\n`);
      console.log(
        `  ${colors.cyan}ferni ops memory:deploy-scheduler${colors.reset}  - Deploy all memory scheduler jobs`
      );
      console.log(
        `  ${colors.cyan}ferni ops memory:scheduler-status${colors.reset}  - Show scheduler job status`
      );
      console.log(
        `  ${colors.cyan}ferni ops memory:trigger <job>${colors.reset}     - Manually trigger a job`
      );
      console.log(
        `  ${colors.cyan}ferni ops memory:list${colors.reset}              - List available jobs`
      );
      console.log(`\n${colors.dim}Options:${colors.reset}`);
      console.log(`  ${colors.dim}--dry-run${colors.reset}  Preview changes without applying`);
    }
  }

  if (subcommand === 'scheduler') {
    const dryRun = args.includes('--dry-run');
    console.log(`${colors.cyan}Setting up GCP Cloud Scheduler...${colors.reset}\n`);
    const cmd = dryRun
      ? `npx tsx ${cliCommandsDir}/setup-health-scheduler.ts --dry-run`
      : `npx tsx ${cliCommandsDir}/setup-health-scheduler.ts`;
    spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
  }

  if (subcommand === 'logs') {
    await handleAgentLogs(args.slice(1));
  }

  if (subcommand === 'dashboard') {
    const json = args.includes('--json');
    const open = args.includes('--open');
    const publish = args.includes('--publish');
    const outputArg = args.find((a) => a.startsWith('--output='));
    const output = outputArg ? outputArg.split('=')[1] : undefined;

    console.log(`${colors.cyan}Generating CI/CD dashboard...${colors.reset}\n`);
    const flags = [json && '--json', open && '--open', publish && '--publish'];
    if (output) flags.push(`--output=${output}`);
    runArgv([
      ...argv`npx tsx ${cliCommandsDir}/ci-dashboard.ts`,
      ...flags.filter((f): f is string => !!f),
    ]);
  }

  if (subcommand === 'metrics') {
    console.log(`${colors.cyan}Collecting CI metrics...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/devops/collect_ci_metrics.ts`], {
      stdio: 'inherit',
    });
  }
}
