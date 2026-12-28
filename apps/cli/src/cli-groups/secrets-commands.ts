/**
 * Secret Manager inspection and sync command.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { GCP_PROJECT, PROJECT_ROOT, Spinner, colors, execCommand, icons, log } from './shared.js';

export async function handleSecrets(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';

  log.header(`🔐 Secrets Management`);

  // Required secrets for the application
  const requiredSecrets = [
    'LIVEKIT_API_KEY',
    'LIVEKIT_API_SECRET',
    'CARTESIA_API_KEY',
    'GEMINI_API_KEY',
    'STRIPE_SECRET_KEY',
    'FIREBASE_API_KEY',
    'SPOTIFY_CLIENT_ID',
    'SPOTIFY_CLIENT_SECRET',
  ];

  if (subcommand === 'list') {
    console.log(`${colors.bold}Configured Secrets:${colors.reset}\n`);

    // Check GCP Secret Manager
    const spinner = new Spinner('Fetching secrets from Secret Manager...');
    spinner.start();

    const secrets = execCommand(
      `gcloud secrets list --project=${GCP_PROJECT} --format="value(name)" 2>/dev/null`
    );
    spinner.stop(!!secrets);

    if (secrets) {
      console.log(`  ${colors.cyan}GCP Secret Manager:${colors.reset}`);
      for (const secret of secrets.split('\n').filter(Boolean)) {
        console.log(`    ${colors.green}${icons.success}${colors.reset} ${secret}`);
      }
    } else {
      console.log(`  ${colors.dim}No secrets found in GCP Secret Manager${colors.reset}`);
    }

    // Check local .env
    console.log(`\n  ${colors.cyan}Local .env:${colors.reset}`);
    const envPath = join(PROJECT_ROOT, '.env');
    if (existsSync(envPath)) {
      const envContent = readFileSync(envPath, 'utf-8');
      const envKeys = envContent
        .split('\n')
        .filter((line) => line.includes('=') && !line.startsWith('#'))
        .map((line) => line.split('=')[0]);

      for (const key of envKeys) {
        if (
          key.includes('KEY') ||
          key.includes('SECRET') ||
          key.includes('PASSWORD') ||
          key.includes('TOKEN')
        ) {
          console.log(
            `    ${colors.green}${icons.success}${colors.reset} ${key} ${colors.dim}(set)${colors.reset}`
          );
        }
      }
    } else {
      console.log(`    ${colors.yellow}${icons.warning}${colors.reset} No .env file found`);
    }
  }

  if (subcommand === 'check') {
    console.log(`${colors.bold}Secret Health Check:${colors.reset}\n`);

    const envPath = join(PROJECT_ROOT, '.env');
    const envContent = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : '';

    let missing = 0;
    let present = 0;

    for (const secret of requiredSecrets) {
      const hasSecret = envContent.includes(`${secret}=`) && !envContent.includes(`${secret}=\n`);

      if (hasSecret) {
        console.log(`  ${colors.green}${icons.success}${colors.reset} ${secret}`);
        present++;
      } else {
        console.log(
          `  ${colors.red}${icons.error}${colors.reset} ${secret} ${colors.dim}(missing)${colors.reset}`
        );
        missing++;
      }
    }

    console.log();
    if (missing === 0) {
      log.success(`All ${present} required secrets are configured`);
    } else {
      log.warn(`${missing} secrets missing, ${present} configured`);
    }
  }

  if (subcommand === 'rotate') {
    const secretName = args[1];

    if (!secretName) {
      log.error('Please specify a secret to rotate');
      log.info('Usage: ferni secrets rotate <secret-name>');
      log.info('Example: ferni secrets rotate LIVEKIT_API_KEY');
      return;
    }

    console.log(`${colors.bold}Rotating secret: ${secretName}${colors.reset}\n`);

    log.warn('Secret rotation requires manual steps:');
    console.log(`\n  1. Generate new secret value from provider`);
    console.log(`  2. Update GCP Secret Manager:`);
    console.log(
      `     ${colors.cyan}gcloud secrets versions add ${secretName} --data-file=-${colors.reset}`
    );
    console.log(`  3. Redeploy: agent via .claude/skills/deploy-agent/SKILL.md`);
    console.log(`  4. Update local .env file`);
    console.log(`  5. Revoke old secret from provider`);
  }

  if (subcommand === 'sync') {
    console.log(`${colors.bold}Syncing secrets to Cloud Run...${colors.reset}\n`);

    const spinner = new Spinner('Syncing secrets...');
    spinner.start();

    // Get list of secrets from Secret Manager
    const secrets = execCommand(
      `gcloud secrets list --project=${GCP_PROJECT} --format="value(name)" 2>/dev/null`
    );
    spinner.stop(!!secrets);

    if (secrets) {
      log.success('Secrets available for sync');
      console.log(`\n  To sync to Cloud Run, redeploy the service:`);
      console.log(
        `    ${colors.cyan}gh workflow run deploy-production.yml --ref main -f service=ui-server${colors.reset}`
      );
    } else {
      log.warn('No secrets found in Secret Manager');
    }
  }

  if (subcommand === 'audit') {
    console.log(`${colors.bold}Secret Audit:${colors.reset}\n`);

    // Check for secrets in code
    const spinner = new Spinner('Scanning for hardcoded secrets...');
    spinner.start();

    const suspiciousPatterns = execCommand(
      `grep -r --include="*.ts" --include="*.js" -E "(password|secret|apikey|api_key)\\s*[:=]\\s*['\"][^'\"]+['\"]" src/ 2>/dev/null | head -10`
    );
    spinner.stop(!suspiciousPatterns);

    if (suspiciousPatterns) {
      log.warn('Potential hardcoded secrets found:');
      for (const line of suspiciousPatterns.split('\n').filter(Boolean)) {
        console.log(
          `  ${colors.yellow}${icons.warning}${colors.reset} ${line.substring(0, 100)}...`
        );
      }
    } else {
      log.success('No obvious hardcoded secrets detected');
    }

    // Check .env is in .gitignore
    const gitignore = existsSync(join(PROJECT_ROOT, '.gitignore'))
      ? readFileSync(join(PROJECT_ROOT, '.gitignore'), 'utf-8')
      : '';

    if (gitignore.includes('.env')) {
      console.log(`\n  ${colors.green}${icons.success}${colors.reset} .env is in .gitignore`);
    } else {
      console.log(
        `\n  ${colors.red}${icons.error}${colors.reset} .env NOT in .gitignore - add it immediately!`
      );
    }

    // Check for .env files in git
    const envInGit = execCommand('git ls-files | grep -E "\\.env" 2>/dev/null');
    if (envInGit) {
      log.error('.env files are tracked in git!');
      console.log(`  Files: ${envInGit}`);
    } else {
      console.log(`  ${colors.green}${icons.success}${colors.reset} No .env files tracked in git`);
    }
  }

  if (subcommand === 'diff') {
    console.log(`${colors.bold}Environment Differences:${colors.reset}\n`);

    const envPath = join(PROJECT_ROOT, '.env');
    const envExamplePath = join(PROJECT_ROOT, '.env.example');

    if (!existsSync(envExamplePath)) {
      log.warn('No .env.example file found');
      log.info('Run: ferni generate env');
      return;
    }

    const envContent = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : '';
    const exampleContent = readFileSync(envExamplePath, 'utf-8');

    const envKeys = new Set(
      envContent
        .split('\n')
        .filter((line) => line.includes('=') && !line.startsWith('#'))
        .map((line) => line.split('=')[0])
    );

    const exampleKeys = new Set(
      exampleContent
        .split('\n')
        .filter((line) => line.includes('=') && !line.startsWith('#'))
        .map((line) => line.split('=')[0])
    );

    const missingFromEnv = [...exampleKeys].filter((k) => !envKeys.has(k));
    const extraInEnv = [...envKeys].filter((k) => !exampleKeys.has(k));

    if (missingFromEnv.length > 0) {
      console.log(`  ${colors.yellow}Missing from .env:${colors.reset}`);
      missingFromEnv.forEach((k) =>
        console.log(`    ${colors.red}${icons.error}${colors.reset} ${k}`)
      );
    }

    if (extraInEnv.length > 0) {
      console.log(`\n  ${colors.cyan}Extra in .env (not in example):${colors.reset}`);
      extraInEnv.forEach((k) => console.log(`    ${colors.blue}${icons.info}${colors.reset} ${k}`));
    }

    if (missingFromEnv.length === 0 && extraInEnv.length === 0) {
      log.success('.env and .env.example are in sync');
    }
  }
}
