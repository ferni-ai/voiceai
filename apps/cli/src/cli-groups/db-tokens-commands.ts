/**
 * Database and design-token management commands.
 */

import { spawn, spawnSync } from 'child_process';
import {
  FIRESTORE_CONSOLE_DB,
  GCP_PROJECT,
  PROJECT_ROOT,
  Spinner,
  colors,
  execCommand,
  icons,
  log,
  messages,
} from './shared.js';

export async function handleDb(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`${icons.database} Database Operations`);

  if (subcommand === 'status') {
    console.log(`${colors.bold}Firestore Status:${colors.reset}\n`);

    const spinner = new Spinner('Checking Firestore...');
    spinner.start();
    const result = execCommand(
      `gcloud firestore databases describe --project=${GCP_PROJECT} 2>/dev/null`
    );
    spinner.stop(!!result);

    if (result) {
      const lines = result.split('\n');
      lines.forEach((line) => {
        if (line.includes(':')) {
          const [key, value] = line.split(':').map((s) => s.trim());
          if (key && value) {
            console.log(`    ${colors.dim}${key}:${colors.reset} ${value}`);
          }
        }
      });
    }
    console.log();

    // Check collections
    console.log(`${colors.bold}Collections (estimate):${colors.reset}\n`);
    const collections = ['users', 'sessions', 'memories', 'conversations', 'goals'];
    for (const col of collections) {
      console.log(`  ${colors.dim}${icons.bullet}${colors.reset} ${col}`);
    }
    console.log();
    log.info(
      `View in console: https://console.cloud.google.com/firestore/databases/${FIRESTORE_CONSOLE_DB}/data?project=${GCP_PROJECT}`
    );
  }

  if (subcommand === 'backup') {
    log.info('Creating Firestore backup...');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const bucket = `gs://${GCP_PROJECT}-firestore-backups`;

    log.step(`Backup location: ${bucket}/${timestamp}`);

    const cmd = `gcloud firestore export ${bucket}/${timestamp} --project=${GCP_PROJECT} 2>&1`;
    log.info('Run this command to create a backup:');
    console.log(`\n  ${colors.cyan}${cmd}${colors.reset}\n`);
    log.warn('Note: Requires the firestore-backups bucket to exist');
  }

  if (subcommand === 'users') {
    log.info('User statistics require running a query script.');
    log.step('To get user stats, run:');
    console.log(`\n  ${colors.cyan}npx tsx scripts/db-stats.ts${colors.reset}\n`);
  }

  if (subcommand === 'migrate') {
    log.info('Database migrations:');
    console.log(
      `\n  ${colors.cyan}npx tsx scripts/migrate-memories.ts${colors.reset} - Migrate memory format`
    );
    console.log(
      `  ${colors.cyan}npx tsx scripts/migrate-users.ts${colors.reset} - Migrate user schema\n`
    );
  }

  if (subcommand === 'query') {
    log.info('Interactive query mode not yet implemented.');
    log.step('Use Firebase console for queries:');
    console.log(
      `\n  ${colors.cyan}https://console.cloud.google.com/firestore/databases/${FIRESTORE_CONSOLE_DB}/data?project=${GCP_PROJECT}${colors.reset}\n`
    );
  }
}

export async function handleTokens(args: string[]): Promise<void> {
  const subcommand = args[0] || 'sync';

  log.header(`🎨 Design Tokens`);

  if (subcommand === 'sync') {
    console.log(`${colors.bold}Syncing all design tokens...${colors.reset}\n`);

    const spinner = new Spinner('Building design system...');
    spinner.start();

    const result = spawnSync('npm', ['run', 'tokens:sync'], {
      cwd: PROJECT_ROOT,
      stdio: 'pipe',
      shell: true,
    });

    if (result.status === 0) {
      spinner.stop(true);
      log.success(messages.allDone());
    } else {
      spinner.stop(false);
      console.log(result.stderr?.toString() || result.stdout?.toString());
    }
  }

  if (subcommand === 'check') {
    console.log(`${colors.bold}Checking for token drift...${colors.reset}\n`);

    const driftResult = spawnSync('node', ['design-system/check-drift.js'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });

    console.log();

    const brandResult = spawnSync('node', ['design-system/check-brand.js'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });

    if (driftResult.status === 0 && brandResult.status === 0) {
      console.log();
      log.success(messages.validationPassed());
    }
  }

  if (subcommand === 'version') {
    const versionType = args[1];
    const changes = args.slice(2);

    if (!versionType) {
      // Show current version
      const result = spawnSync('npm', ['run', 'tokens:version', '--', '--current'], {
        cwd: PROJECT_ROOT,
        stdio: 'pipe',
        shell: true,
      });
      const version = result.stdout?.toString().trim().split('\n').pop();
      console.log(`Current token version: ${colors.bold}${colors.green}${version}${colors.reset}`);
      console.log(
        `\n${colors.dim}Bump version with: ferni tokens version <patch|minor|major> "change description"${colors.reset}`
      );
      return;
    }

    if (!['patch', 'minor', 'major'].includes(versionType)) {
      log.error(`Invalid version type: ${versionType}`);
      log.info('Use: patch, minor, or major');
      return;
    }

    if (changes.length === 0) {
      log.error('Please provide at least one change description');
      log.info('Example: ferni tokens version patch "Fixed button colors"');
      return;
    }

    const versionArgs = ['run', 'tokens:version', '--', versionType, ...changes];
    spawnSync('npm', versionArgs, { cwd: PROJECT_ROOT, stdio: 'inherit' });
  }

  if (subcommand === 'watch') {
    console.log(`${colors.bold}Starting token file watcher...${colors.reset}\n`);
    log.info('Watching for changes in design-system/tokens/');
    log.info('Press Ctrl+C to stop\n');

    spawn('npm', ['run', 'tokens:watch'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
      shell: true,
    });
  }

  if (subcommand === 'brand') {
    console.log(`${colors.bold}Checking brand alignment...${colors.reset}\n`);

    spawnSync('node', ['design-system/check-brand.js'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }
}
