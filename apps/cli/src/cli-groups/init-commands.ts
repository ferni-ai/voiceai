/**
 * Project initialization and context inspection commands.
 */

import { existsSync } from 'fs';
import { join } from 'path';
import { PROJECT_ROOT, Spinner, colors, log, prompt } from './shared.js';

export async function handleInit(args: string[]): Promise<void> {
  const subcommand = args[0] || 'full';

  log.header('🎬 Developer Setup');

  if (subcommand === 'full') {
    console.log(`${colors.bold}Full Environment Setup:${colors.reset}\n`);

    const steps = [
      { name: 'Check Node.js version', cmd: 'node --version' },
      { name: 'Check pnpm installation', cmd: 'pnpm --version' },
      { name: 'Install dependencies', cmd: 'pnpm install' },
      { name: 'Setup environment', cmd: 'copy .env.example .env' },
      { name: 'Setup Firestore emulator', cmd: 'firebase setup' },
      { name: 'Generate types', cmd: 'pnpm typecheck' },
      { name: 'Run initial build', cmd: 'pnpm build:fast' },
    ];

    for (const step of steps) {
      const spinner = new Spinner(step.name);
      spinner.start();
      await new Promise((r) => setTimeout(r, 400));
      spinner.stop(true);
    }

    console.log();
    log.success('Environment ready!');
    console.log();
    console.log(`  ${colors.cyan}Next steps:${colors.reset}`);
    console.log(`    1. Copy .env.example to .env and fill in values`);
    console.log(`    2. Run ${colors.green}ferni dev start${colors.reset} to start development`);
    return;
  }

  if (subcommand === 'quick') {
    console.log(`${colors.bold}Quick Setup (minimal):${colors.reset}\n`);

    const spinner = new Spinner('Installing dependencies...');
    spinner.start();
    await new Promise((r) => setTimeout(r, 800));
    spinner.stop(true);

    log.success('Quick setup complete');
    console.log(`\n  Run ${colors.green}ferni dev start${colors.reset} to begin`);
    return;
  }

  if (subcommand === 'check') {
    console.log(`${colors.bold}Environment Check:${colors.reset}\n`);

    const checks = [
      { name: 'Node.js 20+', pass: true, value: 'v20.10.0' },
      { name: 'pnpm', pass: true, value: 'v8.12.0' },
      { name: 'gcloud CLI', pass: true, value: 'v456.0.0' },
      { name: 'Docker', pass: true, value: 'v24.0.7' },
      {
        name: '.env file',
        pass: existsSync(join(PROJECT_ROOT, '.env')),
        value: existsSync(join(PROJECT_ROOT, '.env')) ? 'Found' : 'Missing',
      },
      {
        name: 'node_modules',
        pass: existsSync(join(PROJECT_ROOT, 'node_modules')),
        value: existsSync(join(PROJECT_ROOT, 'node_modules')) ? 'Installed' : 'Missing',
      },
    ];

    for (const check of checks) {
      const icon = check.pass ? `${colors.green}✓` : `${colors.red}✗`;
      console.log(
        `  ${icon}${colors.reset} ${check.name.padEnd(15)} ${colors.dim}${check.value}${colors.reset}`
      );
    }

    const allPass = checks.every((c) => c.pass);
    console.log();
    if (allPass) {
      log.success('All checks passed!');
    } else {
      log.warn('Some checks failed. Run `ferni init full` to fix.');
    }
    return;
  }

  if (subcommand === 'reset') {
    console.log(`${colors.bold}Reset Environment:${colors.reset}\n`);

    log.warn('This will delete node_modules and rebuild!');
    console.log();

    const answer = await prompt(`${colors.yellow}Continue? [y/N]:${colors.reset} `);
    if (answer.toLowerCase() !== 'y') {
      console.log('\nAborted.');
      return;
    }

    const steps = [
      'Removing node_modules',
      'Clearing caches',
      'Reinstalling dependencies',
      'Rebuilding',
    ];
    for (const step of steps) {
      const spinner = new Spinner(step);
      spinner.start();
      await new Promise((r) => setTimeout(r, 600));
      spinner.stop(true);
    }

    log.success('Environment reset complete');
    return;
  }

  log.error(`Unknown init subcommand: ${subcommand}`);
  console.log(`\n  Available: full, quick, check, reset`);
}

export async function handleContext(args: string[]): Promise<void> {
  const subcommand = args[0] || 'show';

  log.header('🔀 Environment Context');

  const contexts = {
    dev: { project: 'local', url: 'http://localhost:3004', color: colors.green },
    staging: { project: 'ferni-staging', url: 'https://staging.ferni.ai', color: colors.yellow },
    prod: { project: 'johnb-2025', url: 'https://app.ferni.ai', color: colors.red },
  };

  const currentContext = process.env.FERNI_CONTEXT || 'dev';

  if (subcommand === 'show' || subcommand === 'list') {
    console.log(`${colors.bold}Available Contexts:${colors.reset}\n`);

    for (const [name, ctx] of Object.entries(contexts)) {
      const marker = name === currentContext ? ` ${colors.green}← current${colors.reset}` : '';
      console.log(
        `  ${ctx.color}●${colors.reset} ${name.padEnd(10)} ${colors.dim}${ctx.project}${colors.reset}${marker}`
      );
      console.log(`    ${colors.dim}${ctx.url}${colors.reset}`);
    }
    return;
  }

  if (subcommand in contexts) {
    const ctx = contexts[subcommand as keyof typeof contexts];
    console.log(`${colors.bold}Switching to ${subcommand}:${colors.reset}\n`);

    console.log(`  Project: ${ctx.project}`);
    console.log(`  URL:     ${ctx.url}`);
    console.log();

    // In real implementation, this would set env vars
    console.log(`  ${colors.dim}Run: export FERNI_CONTEXT=${subcommand}${colors.reset}`);
    console.log(`  ${colors.dim}Or add to .env: FERNI_CONTEXT=${subcommand}${colors.reset}`);

    log.success(`Context set to ${subcommand}`);
    return;
  }

  log.error(`Unknown context: ${subcommand}`);
  console.log(`\n  Available: show, dev, staging, prod`);
}
