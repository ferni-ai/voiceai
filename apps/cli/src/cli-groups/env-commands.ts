/**
 * Environment configuration and diff command.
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

export async function handleEnv(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';

  log.header(`${icons.env} Environment Variables`);

  const envPath = join(PROJECT_ROOT, '.env');
  const envExamplePath = join(PROJECT_ROOT, '.env.example');

  if (subcommand === 'list') {
    console.log(`${colors.bold}Current .env variables:${colors.reset}\n`);

    if (!existsSync(envPath)) {
      log.error(messages.missingEnvFile());
      log.info(`Create one with: cp .env.example .env`);
      return;
    }

    const content = readFileSync(envPath, 'utf-8');
    const lines = content.split('\n').filter((l) => l.trim() && !l.startsWith('#'));

    let currentSection = '';
    for (const line of lines) {
      if (line.includes('=')) {
        const [key, ...valueParts] = line.split('=');
        const value = valueParts.join('=');
        const hasValue = value && value !== '""' && value !== "''";
        const icon = hasValue
          ? `${colors.green}●${colors.reset}`
          : `${colors.yellow}○${colors.reset}`;
        const maskedValue = hasValue
          ? `${colors.dim}[set]${colors.reset}`
          : `${colors.dim}[empty]${colors.reset}`;
        console.log(`  ${icon} ${key} ${maskedValue}`);
      }
    }
    console.log();
    log.info(`Total: ${lines.length} variables`);
  }

  if (subcommand === 'check') {
    console.log(`${colors.bold}Checking required variables:${colors.reset}\n`);

    const required = [
      { key: 'LIVEKIT_API_KEY', desc: 'LiveKit authentication' },
      { key: 'LIVEKIT_API_SECRET', desc: 'LiveKit authentication' },
      { key: 'LIVEKIT_URL', desc: 'LiveKit server URL' },
      { key: 'GOOGLE_API_KEY', desc: 'Google AI/Gemini' },
      { key: 'CARTESIA_API_KEY', desc: 'Text-to-speech' },
    ];

    const optional = [
      { key: 'OPENAI_API_KEY', desc: 'OpenAI (fallback)' },
      { key: 'ANTHROPIC_API_KEY', desc: 'Anthropic Claude' },
      { key: 'STRIPE_SECRET_KEY', desc: 'Payments' },
      { key: 'SPOTIFY_CLIENT_ID', desc: 'Spotify integration' },
      { key: 'TWILIO_ACCOUNT_SID', desc: 'SMS/Voice' },
    ];

    let content = '';
    try {
      content = readFileSync(envPath, 'utf-8');
    } catch {
      log.error(messages.missingEnvFile());
      return;
    }

    console.log(`  ${colors.bold}Required:${colors.reset}`);
    let missingRequired = 0;
    for (const { key, desc } of required) {
      const regex = new RegExp(`^${key}=.+`, 'm');
      const hasValue = regex.test(content);
      if (hasValue) {
        console.log(
          `    ${colors.green}${icons.success}${colors.reset} ${key} ${colors.dim}(${desc})${colors.reset}`
        );
      } else {
        console.log(
          `    ${colors.red}${icons.error}${colors.reset} ${key} ${colors.dim}(${desc})${colors.reset}`
        );
        missingRequired++;
      }
    }

    console.log(`\n  ${colors.bold}Optional:${colors.reset}`);
    for (const { key, desc } of optional) {
      const regex = new RegExp(`^${key}=.+`, 'm');
      const hasValue = regex.test(content);
      if (hasValue) {
        console.log(
          `    ${colors.green}${icons.success}${colors.reset} ${key} ${colors.dim}(${desc})${colors.reset}`
        );
      } else {
        console.log(
          `    ${colors.dim}${icons.bullet}${colors.reset} ${key} ${colors.dim}(${desc})${colors.reset}`
        );
      }
    }

    console.log();
    if (missingRequired > 0) {
      log.error(`${missingRequired} required variable(s) missing`);
    } else {
      log.success(messages.readyToGo());
    }
  }

  if (subcommand === 'diff') {
    console.log(`${colors.bold}Comparing .env with .env.example:${colors.reset}\n`);

    if (!existsSync(envExamplePath)) {
      log.error('.env.example not found');
      return;
    }
    if (!existsSync(envPath)) {
      log.error('.env not found');
      return;
    }

    const exampleContent = readFileSync(envExamplePath, 'utf-8');
    const envContent = readFileSync(envPath, 'utf-8');

    const getKeys = (content: string) =>
      content
        .split('\n')
        .filter((l) => l.includes('=') && !l.startsWith('#'))
        .map((l) => l.split('=')[0].trim());

    const exampleKeys = new Set(getKeys(exampleContent));
    const envKeys = new Set(getKeys(envContent));

    const missing = [...exampleKeys].filter((k) => !envKeys.has(k));
    const extra = [...envKeys].filter((k) => !exampleKeys.has(k));

    if (missing.length === 0 && extra.length === 0) {
      log.success('No differences found');
    } else {
      if (missing.length > 0) {
        console.log(`  ${colors.red}Missing in .env:${colors.reset}`);
        missing.forEach((k) => console.log(`    ${colors.red}-${colors.reset} ${k}`));
      }
      if (extra.length > 0) {
        console.log(`  ${colors.yellow}Extra in .env (not in example):${colors.reset}`);
        extra.forEach((k) => console.log(`    ${colors.yellow}+${colors.reset} ${k}`));
      }
    }
  }

  if (subcommand === 'secrets') {
    console.log(`${colors.bold}GCP Secret Manager:${colors.reset}\n`);

    const spinner = new Spinner('Fetching secrets...');
    spinner.start();
    const result = execCommand(
      `gcloud secrets list --project=${GCP_PROJECT} --format="table(name,createTime)" 2>/dev/null`
    );
    spinner.stop(!!result);

    if (result) {
      console.log(result);
    } else {
      log.info('No secrets found or not authenticated');
    }

    console.log();
    log.info(
      `Manage secrets: https://console.cloud.google.com/security/secret-manager?project=${GCP_PROJECT}`
    );
  }

  if (subcommand === 'sync') {
    log.info('Syncing environment with Cloud Run...');
    log.step('This will update Cloud Run services with .env values');
    console.log();
    log.warn('Not yet implemented - use deploy command instead');
  }
}
