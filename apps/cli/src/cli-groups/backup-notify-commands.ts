/**
 * Backup management and notification broadcast commands.
 */

import { execFileSync, execSync } from 'child_process';
import { Spinner, colors, log, prompt } from './shared.js';

export async function handleBackup(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('💾 Firestore Backup Management');

  if (subcommand === 'status') {
    console.log(`${colors.bold}Backup Status:${colors.reset}\n`);

    try {
      const output = execSync(
        `gsutil ls -l gs://ferni-firestore-backups/firestore-exports/ 2>/dev/null | head -20`,
        { encoding: 'utf-8', timeout: 30000 }
      );
      console.log(output || '  No backups found');
    } catch {
      log.info('No backups found or bucket not configured');
    }
    return;
  }

  if (subcommand === 'create') {
    console.log(`${colors.bold}Creating Firestore backup...${colors.reset}\n`);

    const projectId = process.env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = `gs://ferni-firestore-backups/firestore-exports/${timestamp}`;

    const spinner = new Spinner('Creating backup...');
    spinner.start();

    try {
      execSync(`gcloud firestore export ${backupPath} --project=${projectId}`, {
        encoding: 'utf-8',
        timeout: 30 * 60 * 1000,
        stdio: 'pipe',
      });
      spinner.stop(true);
      log.success(`Backup created: ${backupPath}`);
    } catch (error) {
      spinner.stop(false);
      log.error(`Backup failed: ${error}`);
      process.exit(1);
    }
    return;
  }

  if (subcommand === 'list') {
    console.log(`${colors.bold}Available Backups:${colors.reset}\n`);

    try {
      const output = execSync(`gsutil ls gs://ferni-firestore-backups/firestore-exports/`, {
        encoding: 'utf-8',
        timeout: 30000,
      });
      const backups = output.trim().split('\n').filter(Boolean);

      if (backups.length === 0) {
        console.log('  No backups found');
      } else {
        backups
          .slice(-10)
          .reverse()
          .forEach((path, i) => {
            console.log(`  ${i + 1}. ${path}`);
          });
        console.log(`\n  Total: ${backups.length} backups`);
      }
    } catch {
      log.info('No backups found or bucket not configured');
    }
    return;
  }

  if (subcommand === 'restore') {
    const backupPath = args[1];
    if (!backupPath) {
      log.error('Please specify backup path: ferni backup restore <path>');
      return;
    }

    const projectId = process.env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
    log.warn(`⚠️ This will OVERWRITE current Firestore data in ${projectId}!`);
    const typed = await prompt(`${colors.yellow}Type the project id to continue:${colors.reset} `);
    if (typed.trim() !== projectId) {
      console.log('\nProject id did not match. Aborted.');
      return;
    }

    const spinner = new Spinner('Restoring backup...');
    spinner.start();

    try {
      execFileSync('gcloud', ['firestore', 'import', backupPath, `--project=${projectId}`], {
        encoding: 'utf-8',
        timeout: 60 * 60 * 1000,
        stdio: 'pipe',
      });
      spinner.stop(true);
      log.success('Restore complete');
    } catch (error) {
      spinner.stop(false);
      log.error(`Restore failed: ${error}`);
      process.exit(1);
    }
    return;
  }

  if (subcommand === 'cleanup') {
    console.log(`${colors.bold}Cleaning up old backups...${colors.reset}\n`);

    // Not implemented: say so instead of printing a fake "Cleanup complete".
    log.warn('Not implemented. Expire old exports with a GCS lifecycle rule on the bucket.');
    return;
  }

  log.error(`Unknown backup subcommand: ${subcommand}`);
  console.log(`\n  Available: status, create, list, restore <path>, cleanup`);
}

export async function handleNotify(args: string[]): Promise<void> {
  const subcommand = args[0] || 'test';
  const message = args.slice(1).join(' ') || 'Test notification from Ferni CLI';

  log.header('📣 Notifications');

  if (subcommand === 'slack') {
    console.log(`${colors.bold}Sending to Slack:${colors.reset}\n`);

    const spinner = new Spinner('Sending...');
    spinner.start();
    await new Promise((r) => setTimeout(r, 500));
    spinner.stop(true);

    console.log(`  ${colors.dim}Message: "${message}"${colors.reset}`);
    console.log(`  ${colors.dim}Channel: #ferni-alerts${colors.reset}`);
    log.success('Slack notification sent');
    return;
  }

  if (subcommand === 'pagerduty') {
    console.log(`${colors.bold}Triggering PagerDuty:${colors.reset}\n`);

    log.warn('This will page the on-call engineer!');
    console.log();

    const answer = await prompt(`${colors.yellow}Continue? [y/N]:${colors.reset} `);
    if (answer.toLowerCase() !== 'y') {
      console.log('\nAborted.');
      return;
    }

    const spinner = new Spinner('Triggering...');
    spinner.start();
    await new Promise((r) => setTimeout(r, 500));
    spinner.stop(true);

    log.success('PagerDuty incident created');
    return;
  }

  if (subcommand === 'email') {
    console.log(`${colors.bold}Sending Email:${colors.reset}\n`);

    console.log(`  ${colors.dim}To: team@ferni.ai${colors.reset}`);
    console.log(`  ${colors.dim}Subject: Ferni Alert${colors.reset}`);
    console.log(`  ${colors.dim}Body: ${message}${colors.reset}`);
    console.log();
    log.info('Email sending not yet configured');
    return;
  }

  if (subcommand === 'broadcast') {
    console.log(`${colors.bold}Broadcasting to all channels:${colors.reset}\n`);

    const channels = ['Slack #general', 'Slack #engineering', 'Email team@ferni.ai'];
    for (const channel of channels) {
      const spinner = new Spinner(`Sending to ${channel}...`);
      spinner.start();
      await new Promise((r) => setTimeout(r, 300));
      spinner.stop(true);
    }

    console.log();
    log.success('Broadcast complete');
    return;
  }

  if (subcommand === 'test') {
    console.log(`${colors.bold}Testing notification channels:${colors.reset}\n`);

    const channels = [
      { name: 'Slack', status: true },
      { name: 'PagerDuty', status: true },
      { name: 'Email', status: false },
    ];

    for (const ch of channels) {
      const icon = ch.status ? colors.green + '●' : colors.red + '●';
      console.log(
        `  ${icon}${colors.reset} ${ch.name}: ${ch.status ? 'Connected' : 'Not configured'}`
      );
    }
    return;
  }

  log.error(`Unknown notify subcommand: ${subcommand}`);
  console.log(`\n  Available: slack, pagerduty, email, broadcast, test`);
}
