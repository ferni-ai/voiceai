/**
 * System diagnostics and health check commands.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  GCP_PROJECT,
  PROJECT_ROOT,
  Spinner,
  colors,
  execCommand,
  icons,
  log,
  messages,
} from './shared.js';

export async function handleDoctor(args: string[]): Promise<void> {
  const subcommand = args[0] || 'all';

  log.header(`${icons.doctor} System Diagnostics`);

  let issues = 0;
  let warnings = 0;

  // Environment checks
  if (subcommand === 'all' || subcommand === 'env') {
    console.log(`${colors.bold}Environment:${colors.reset}\n`);

    const envChecks = [
      { name: 'Node.js', cmd: 'node --version', expected: /^v\d+\.\d+/, required: true },
      { name: 'npm', cmd: 'npm --version', expected: /^\d+/, required: true },
      { name: 'TypeScript', cmd: 'npx tsc --version', expected: /Version/, required: true },
      {
        name: 'gcloud CLI',
        cmd: 'gcloud --version 2>/dev/null | head -1',
        expected: /Google Cloud SDK/,
        required: true,
      },
      {
        name: 'Docker',
        cmd: 'docker --version 2>/dev/null',
        expected: /Docker version/,
        required: false,
      },
      {
        name: 'Firebase CLI',
        cmd: 'firebase --version 2>/dev/null',
        expected: /\d+\.\d+/,
        required: false,
      },
      {
        name: 'gh CLI',
        cmd: 'gh --version 2>/dev/null | head -1',
        expected: /gh version/,
        required: false,
      },
    ];

    for (const check of envChecks) {
      const result = execCommand(check.cmd);
      if (check.expected.test(result)) {
        console.log(
          `  ${colors.green}${icons.success}${colors.reset} ${check.name}: ${colors.dim}${result.split('\n')[0]}${colors.reset}`
        );
      } else if (check.required) {
        console.log(
          `  ${colors.red}${icons.error}${colors.reset} ${check.name}: ${colors.dim}not found (required)${colors.reset}`
        );
        issues++;
      } else {
        console.log(
          `  ${colors.yellow}${icons.warning}${colors.reset} ${check.name}: ${colors.dim}not found (optional)${colors.reset}`
        );
        warnings++;
      }
    }
    console.log();
  }

  // API checks
  if (subcommand === 'all' || subcommand === 'apis') {
    console.log(`${colors.bold}GCP APIs:${colors.reset}\n`);

    const apis = [
      'run.googleapis.com',
      'cloudbuild.googleapis.com',
      'secretmanager.googleapis.com',
      'firestore.googleapis.com',
      'logging.googleapis.com',
    ];

    for (const api of apis) {
      const spinner = new Spinner(`Checking ${api}...`);
      spinner.start();
      const result = execCommand(
        `gcloud services list --enabled --filter="name:${api}" --format="value(name)" --project=${GCP_PROJECT} 2>/dev/null`
      );
      if (result.includes(api)) {
        spinner.stop(true);
      } else {
        spinner.stop(false);
        console.log(`    ${colors.dim}Enable with: gcloud services enable ${api}${colors.reset}`);
        warnings++;
      }
    }
    console.log();
  }

  // Project files check
  if (subcommand === 'all' || subcommand === 'env') {
    console.log(`${colors.bold}Project Files:${colors.reset}\n`);

    const files = [
      { path: '.env', required: true, desc: 'Environment variables' },
      { path: 'package.json', required: true, desc: 'Package manifest' },
      { path: 'apps/web/package.json', required: true, desc: 'Frontend package' },
      { path: 'design-system/dist/tokens.css', required: false, desc: 'Design tokens' },
      { path: '.env.production', required: false, desc: 'Production env' },
    ];

    for (const file of files) {
      const exists = existsSync(join(PROJECT_ROOT, file.path));
      if (exists) {
        console.log(`  ${colors.green}${icons.success}${colors.reset} ${file.path}`);
      } else if (file.required) {
        console.log(
          `  ${colors.red}${icons.error}${colors.reset} ${file.path} ${colors.dim}(${file.desc} - required)${colors.reset}`
        );
        issues++;
      } else {
        console.log(
          `  ${colors.yellow}${icons.warning}${colors.reset} ${file.path} ${colors.dim}(${file.desc} - optional)${colors.reset}`
        );
        warnings++;
      }
    }
    console.log();
  }

  // Environment variables check
  if (subcommand === 'all' || subcommand === 'env') {
    console.log(`${colors.bold}Required Environment Variables:${colors.reset}\n`);

    const envPath = join(PROJECT_ROOT, '.env');
    let envContent = '';
    try {
      envContent = readFileSync(envPath, 'utf-8');
    } catch {
      log.error(messages.missingEnvFile());
      issues++;
    }

    const requiredVars = [
      'LIVEKIT_API_KEY',
      'LIVEKIT_API_SECRET',
      'LIVEKIT_URL',
      'GOOGLE_API_KEY',
      'CARTESIA_API_KEY',
    ];

    for (const varName of requiredVars) {
      const hasVar =
        envContent.includes(`${varName}=`) &&
        !envContent.includes(`${varName}=\n`) &&
        !envContent.includes(`${varName}=""`);
      if (hasVar) {
        console.log(`  ${colors.green}${icons.success}${colors.reset} ${varName}`);
      } else {
        console.log(
          `  ${colors.red}${icons.error}${colors.reset} ${varName} ${colors.dim}(missing or empty)${colors.reset}`
        );
        issues++;
      }
    }
    console.log();
  }

  // Summary
  console.log(`${colors.bold}Summary:${colors.reset}\n`);
  if (issues === 0 && warnings === 0) {
    console.log(`  ${colors.green}${icons.success} All checks passed!${colors.reset}`);
  } else {
    if (issues > 0) {
      console.log(`  ${colors.red}${icons.error} ${issues} issue(s) found${colors.reset}`);
    }
    if (warnings > 0) {
      console.log(`  ${colors.yellow}${icons.warning} ${warnings} warning(s)${colors.reset}`);
    }
  }
  console.log();
}

export async function runHealthCheck(): Promise<void> {
  await handleDoctor(['all']);
}
