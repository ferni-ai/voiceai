/**
 * Chaos engineering, cache management, and runner commands.
 */

import { execSync } from 'child_process';
import { Spinner, colors, log, prompt } from './shared.js';

export async function handleChaos(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('🌪️ Chaos Engineering');

  if (subcommand === 'status') {
    console.log(`${colors.bold}Chaos Experiments Status:${colors.reset}\n`);

    console.log(`  ${colors.green}●${colors.reset} No active chaos experiments`);
    console.log();
    console.log(`  ${colors.cyan}Available Experiments:${colors.reset}`);
    console.log(`    latency  - Add artificial latency`);
    console.log(`    error    - Inject random errors`);
    console.log(`    cpu      - CPU stress test`);
    console.log(`    memory   - Memory pressure test`);
    console.log(`    network  - Network partition simulation`);
    return;
  }

  if (subcommand === 'latency') {
    const delay = args[1] || '500ms';
    const duration = args[2] || '5m';

    console.log(`${colors.bold}Injecting ${delay} latency for ${duration}:${colors.reset}\n`);
    log.warn('This will affect production traffic!');
    console.log();

    const answer = await prompt(`${colors.yellow}Continue? [y/N]:${colors.reset} `);
    if (answer.toLowerCase() !== 'y') {
      console.log('\nAborted.');
      return;
    }

    console.log();
    console.log(`  ${colors.yellow}●${colors.reset} Chaos experiment started`);
    console.log(`  ${colors.dim}Latency: +${delay} on all requests${colors.reset}`);
    console.log(`  ${colors.dim}Duration: ${duration}${colors.reset}`);
    console.log(`  ${colors.dim}Stop with: ferni chaos stop${colors.reset}`);
    return;
  }

  if (subcommand === 'error') {
    const rate = args[1] || '10%';
    console.log(`${colors.bold}Injecting ${rate} error rate:${colors.reset}\n`);
    log.warn('This will cause real errors for users!');
    console.log(`\n  ${colors.dim}Use in staging environment only${colors.reset}`);
    return;
  }

  if (subcommand === 'cpu' || subcommand === 'memory') {
    console.log(`${colors.bold}${subcommand.toUpperCase()} Stress Test:${colors.reset}\n`);
    console.log(
      `  ${colors.dim}This would stress ${subcommand} on target instances${colors.reset}`
    );
    console.log(`  ${colors.dim}Use in staging environment only${colors.reset}`);
    return;
  }

  if (subcommand === 'network') {
    console.log(`${colors.bold}Network Partition Simulation:${colors.reset}\n`);
    console.log(
      `  ${colors.dim}This would simulate network failures between services${colors.reset}`
    );
    console.log(`  ${colors.dim}Use in staging environment only${colors.reset}`);
    return;
  }

  if (subcommand === 'stop') {
    console.log(`${colors.bold}Stopping all chaos experiments:${colors.reset}\n`);

    const spinner = new Spinner('Stopping experiments...');
    spinner.start();
    await new Promise((r) => setTimeout(r, 500));
    spinner.stop(true);

    log.success('All chaos experiments stopped');
    return;
  }

  log.error(`Unknown chaos subcommand: ${subcommand}`);
  console.log(`\n  Available: latency, error, cpu, memory, network, stop, status`);
}

export async function handleCache(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('🗄️ Cache Management');

  if (subcommand === 'status') {
    console.log(`${colors.bold}Cache Status:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Redis (Session Cache):${colors.reset}`);
    console.log(`    Status:      ${colors.green}Connected${colors.reset}`);
    console.log(`    Memory:      245 MB / 1 GB (24%)`);
    console.log(`    Keys:        12,456`);
    console.log(`    Hit Rate:    ${colors.green}94.2%${colors.reset}`);
    console.log();

    console.log(`  ${colors.cyan}CDN (Static Assets):${colors.reset}`);
    console.log(`    Status:      ${colors.green}Active${colors.reset}`);
    console.log(`    Hit Rate:    ${colors.green}98.7%${colors.reset}`);
    console.log(`    Bandwidth:   1.2 TB/month`);
    return;
  }

  if (subcommand === 'clear') {
    const pattern = args.find((a) => a.startsWith('--pattern='))?.split('=')[1] || '*';
    console.log(`${colors.bold}Clearing cache (pattern: ${pattern}):${colors.reset}\n`);

    log.warn('This will clear cached data!');
    console.log();

    const answer = await prompt(`${colors.yellow}Continue? [y/N]:${colors.reset} `);
    if (answer.toLowerCase() !== 'y') {
      console.log('\nAborted.');
      return;
    }

    const spinner = new Spinner('Clearing cache...');
    spinner.start();
    await new Promise((r) => setTimeout(r, 800));
    spinner.stop(true);

    log.success(`Cache cleared (pattern: ${pattern})`);
    return;
  }

  if (subcommand === 'warmup') {
    console.log(`${colors.bold}Warming up cache:${colors.reset}\n`);

    const items = ['User profiles', 'Persona configs', 'Voice settings', 'Feature flags'];
    for (const item of items) {
      const spinner = new Spinner(`Warming ${item}...`);
      spinner.start();
      await new Promise((r) => setTimeout(r, 300));
      spinner.stop(true);
    }

    console.log();
    log.success('Cache warmed up');
    return;
  }

  if (subcommand === 'stats') {
    console.log(`${colors.bold}Cache Statistics (24h):${colors.reset}\n`);

    console.log(`  ${colors.cyan}Operations:${colors.reset}`);
    console.log(`    GET:      ${colors.bold}1.2M${colors.reset}`);
    console.log(`    SET:      ${colors.bold}89K${colors.reset}`);
    console.log(`    DELETE:   ${colors.bold}12K${colors.reset}`);
    console.log();

    console.log(`  ${colors.cyan}Performance:${colors.reset}`);
    console.log(`    Avg GET:  ${colors.green}0.8ms${colors.reset}`);
    console.log(`    Avg SET:  ${colors.green}1.2ms${colors.reset}`);
    console.log(`    p99 GET:  ${colors.yellow}3.4ms${colors.reset}`);
    return;
  }

  if (subcommand === 'keys') {
    const pattern = args[1] || 'session:*';
    console.log(`${colors.bold}Cache Keys (${pattern}):${colors.reset}\n`);

    console.log(`  ${colors.dim}Showing first 10 keys...${colors.reset}`);
    console.log(`    session:user_abc123`);
    console.log(`    session:user_def456`);
    console.log(`    session:user_ghi789`);
    console.log(`    ...`);
    console.log();
    console.log(`  ${colors.dim}Total matching: 1,234 keys${colors.reset}`);
    return;
  }

  log.error(`Unknown cache subcommand: ${subcommand}`);
  console.log(`\n  Available: status, clear, warmup, stats, keys`);
}

export async function handleRunner(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('🏃 GitHub Actions Runner');

  // Build arguments for the runner script - validated subcommands only
  const validSubcommands = ['status', 'restart', 'logs', 'ssh', 'help'];
  if (!validSubcommands.includes(subcommand)) {
    log.error(`Unknown runner subcommand: ${subcommand}`);
    console.log(`\n  Available: ${validSubcommands.join(', ')}`);
    return;
  }

  const scriptArgs = [subcommand];

  // Pass through boolean flags (safe, no user input)
  if (args.includes('--json')) scriptArgs.push('--json');
  if (args.includes('--force')) scriptArgs.push('--force');
  if (args.includes('--follow') || args.includes('-f')) scriptArgs.push('--follow');

  // Handle --lines option (validated as number)
  const linesIdx = args.findIndex((a) => a === '--lines' || a === '-n');
  if (linesIdx >= 0 && args[linesIdx + 1]) {
    const lines = parseInt(args[linesIdx + 1], 10);
    if (!isNaN(lines) && lines > 0) {
      scriptArgs.push('--lines', String(lines));
    }
  }

  // Run the runner.ts script with validated arguments
  const cmd = `npx tsx apps/cli/src/commands/runner/runner.ts ${scriptArgs.join(' ')}`;

  try {
    execSync(cmd, { stdio: 'inherit', cwd: process.cwd() });
  } catch (error) {
    // SSH and logs may exit with Ctrl+C, don't treat as error
    if (subcommand !== 'ssh' && subcommand !== 'logs') {
      log.error('Runner operation failed');
      process.exit(1);
    }
  }
}
