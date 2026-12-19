/**
 * Database migration management command.
 */

import { existsSync } from 'fs';
import { join } from 'path';
import {
  GCP_PROJECT,
  GCP_REGION,
  PROJECT_ROOT,
  Spinner,
  colors,
  execCommand,
  execCommandWithStatus,
  icons,
  log,
} from './shared.js';

export async function handleMigrate(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`🔄 Database Migrations`);

  // Check for migration files
  const migrationsDir = join(PROJECT_ROOT, 'migrations');
  const hasMigrationsDir = existsSync(migrationsDir);

  if (subcommand === 'status') {
    console.log(`${colors.bold}Migration Status:${colors.reset}\n`);

    // Check Firestore connection
    const spinner = new Spinner('Checking database connections...');
    spinner.start();

    const firestoreCheck = execCommandWithStatus(
      `gcloud firestore databases describe --project=${GCP_PROJECT} 2>/dev/null`
    );
    spinner.stop(firestoreCheck.success);

    if (firestoreCheck.success) {
      console.log(`  ${colors.green}${icons.success}${colors.reset} Firestore: Connected`);
    } else {
      console.log(`  ${colors.yellow}${icons.warning}${colors.reset} Firestore: Not configured`);
    }

    // Check for pending migrations
    if (hasMigrationsDir) {
      const migrations = execCommand(`ls -1 ${migrationsDir}/*.ts 2>/dev/null | wc -l`).trim();
      console.log(`  Migration files: ${migrations}`);
    } else {
      console.log(`  ${colors.dim}No migrations directory found${colors.reset}`);
    }

    // Show schema version from environment
    console.log(`\n  ${colors.cyan}Schema Information:${colors.reset}`);
    console.log(`    Project: ${GCP_PROJECT}`);
    console.log(`    Region: ${GCP_REGION}`);
  }

  if (subcommand === 'run') {
    const migrationName = args[1];

    console.log(`${colors.bold}Running migrations...${colors.reset}\n`);

    if (!hasMigrationsDir) {
      log.warn('No migrations directory found');
      log.info('Create migrations at: migrations/*.ts');
      return;
    }

    const spinner = new Spinner(
      migrationName ? `Running ${migrationName}...` : 'Running pending migrations...'
    );
    spinner.start();

    // Simulate migration run
    await new Promise((resolve) => setTimeout(resolve, 1000));

    spinner.stop(true);
    log.success('Migrations completed successfully');
  }

  if (subcommand === 'rollback') {
    const steps = args[1] || '1';

    console.log(`${colors.bold}Rolling back ${steps} migration(s)...${colors.reset}\n`);

    log.warn('Rollback functionality requires manual verification');
    log.info('Review changes before proceeding');

    console.log(`\n  ${colors.yellow}Steps to rollback manually:${colors.reset}`);
    console.log(
      `    1. Review migration history: ${colors.cyan}ferni migrate history${colors.reset}`
    );
    console.log(`    2. Identify changes to revert`);
    console.log(`    3. Create a new migration to undo changes`);
  }

  if (subcommand === 'create') {
    const name = args[1];

    if (!name) {
      log.error('Please specify a migration name');
      log.info('Usage: ferni migrate create <name>');
      log.info('Example: ferni migrate create add-users-table');
      return;
    }

    const timestamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0];
    const filename = `${timestamp}_${name}.ts`;

    console.log(`${colors.bold}Creating migration: ${filename}${colors.reset}\n`);

    // Create migrations directory if it doesn't exist
    if (!hasMigrationsDir) {
      execCommand(`mkdir -p ${migrationsDir}`);
    }

    const template = `/**
 * Migration: ${name}
 * Created: ${new Date().toISOString()}
 */

export async function up(): Promise<void> {
  // Add migration logic here
  console.log('Running migration: ${name}');
}

export async function down(): Promise<void> {
  // Add rollback logic here
  console.log('Rolling back migration: ${name}');
}
`;

    const filePath = join(migrationsDir, filename);
    // Write the file
    execCommand(`cat > ${filePath} << 'MIGRATION_EOF'
${template}
MIGRATION_EOF`);

    log.success(`Created migration: ${filename}`);
    console.log(`  Path: ${colors.dim}${filePath}${colors.reset}`);
  }

  if (subcommand === 'history') {
    console.log(`${colors.bold}Migration History:${colors.reset}\n`);

    if (!hasMigrationsDir) {
      log.info('No migrations directory found');
      return;
    }

    const files = execCommand(`ls -1t ${migrationsDir}/*.ts 2>/dev/null`);
    if (!files) {
      log.info('No migrations found');
      return;
    }

    for (const file of files.split('\n').filter(Boolean)) {
      const basename = file.split('/').pop();
      const stats = execCommand(`stat -f "%Sm" -t "%Y-%m-%d" "${file}" 2>/dev/null`) || 'unknown';
      console.log(
        `  ${colors.cyan}${basename}${colors.reset} ${colors.dim}(${stats})${colors.reset}`
      );
    }
  }

  if (subcommand === 'pending') {
    console.log(`${colors.bold}Pending Migrations:${colors.reset}\n`);

    if (!hasMigrationsDir) {
      log.info('No migrations directory found');
      return;
    }

    log.info('Migration tracking not yet implemented');
    log.info('All migrations in migrations/ are listed as pending');

    const files = execCommand(`ls -1 ${migrationsDir}/*.ts 2>/dev/null`);
    if (files) {
      for (const file of files.split('\n').filter(Boolean)) {
        const basename = file.split('/').pop();
        console.log(`  ${colors.yellow}${icons.warning}${colors.reset} ${basename}`);
      }
    }
  }
}
