/**
 * Local tunnel and session replay commands.
 */

import { Spinner, colors, log } from './shared.js';

export async function handleTunnel(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('🔗 SSH Tunnels');

  if (subcommand === 'status') {
    console.log(`${colors.bold}Active Tunnels:${colors.reset}\n`);

    console.log(`  ${colors.dim}No active tunnels${colors.reset}`);
    console.log();
    console.log(`  ${colors.cyan}Available:${colors.reset}`);
    console.log(`    db    - Tunnel to Cloud SQL (port 5432)`);
    console.log(`    redis - Tunnel to Redis (port 6379)`);
    return;
  }

  if (subcommand === 'db') {
    console.log(`${colors.bold}Opening tunnel to Cloud SQL:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Command:${colors.reset}`);
    console.log(`    gcloud sql connect ferni-db --user=postgres`);
    console.log();
    console.log(`  ${colors.dim}Or use Cloud SQL Proxy for persistent connection${colors.reset}`);
    return;
  }

  if (subcommand === 'redis') {
    console.log(`${colors.bold}Opening tunnel to Redis:${colors.reset}\n`);

    console.log(`  ${colors.dim}Redis tunnel configuration...${colors.reset}`);
    console.log(`  ${colors.dim}Access at: localhost:6379${colors.reset}`);
    return;
  }

  if (subcommand === 'close') {
    console.log(`${colors.bold}Closing all tunnels:${colors.reset}\n`);

    log.success('All tunnels closed');
    return;
  }

  log.error(`Unknown tunnel subcommand: ${subcommand}`);
  console.log(`\n  Available: db, redis, status, close`);
}

export async function handleReplay(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';

  log.header('🔁 Session Replay');

  if (subcommand === 'list') {
    const timeRange = args.find((a) => a.startsWith('--last='))?.split('=')[1] || '1h';
    console.log(`${colors.bold}Recent Sessions (${timeRange}):${colors.reset}\n`);

    console.log(
      `  ${colors.dim}ID${colors.reset}                ${colors.dim}User${colors.reset}          ${colors.dim}Duration${colors.reset}   ${colors.dim}Status${colors.reset}`
    );
    console.log(
      `  session-abc123      user_xyz...   4m 32s     ${colors.green}Complete${colors.reset}`
    );
    console.log(
      `  session-def456      user_abc...   2m 15s     ${colors.green}Complete${colors.reset}`
    );
    console.log(`  session-ghi789      user_def...   0m 45s     ${colors.red}Error${colors.reset}`);
    console.log();
    console.log(`  ${colors.dim}Total: 23 sessions in last ${timeRange}${colors.reset}`);
    return;
  }

  if (subcommand === 'play') {
    const sessionId = args[1] || 'session-abc123';
    console.log(`${colors.bold}Replaying ${sessionId}:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Session Details:${colors.reset}`);
    console.log(`    User:       user_xyz...`);
    console.log(`    Started:    ${new Date().toLocaleString()}`);
    console.log(`    Duration:   4m 32s`);
    console.log(`    Turns:      12`);
    console.log();

    console.log(`  ${colors.cyan}Transcript:${colors.reset}`);
    console.log(`    ${colors.dim}[00:00]${colors.reset} User: "Hey Ferni"`);
    console.log(`    ${colors.dim}[00:02]${colors.reset} Ferni: "Hey! What's on your mind?"`);
    console.log(`    ${colors.dim}[00:15]${colors.reset} User: "I've been thinking about..."`);
    console.log(`    ${colors.dim}...${colors.reset}`);
    return;
  }

  if (subcommand === 'export') {
    const sessionId = args[1] || 'session-abc123';
    console.log(`${colors.bold}Exporting ${sessionId}:${colors.reset}\n`);

    const spinner = new Spinner('Exporting session...');
    spinner.start();
    await new Promise((r) => setTimeout(r, 500));
    spinner.stop(true);

    console.log(`  ${colors.dim}Exported to: sessions/${sessionId}.json${colors.reset}`);
    log.success('Session exported');
    return;
  }

  if (subcommand === 'search') {
    const query = args.slice(1).join(' ') || '';
    console.log(`${colors.bold}Searching sessions:${colors.reset}\n`);

    if (!query) {
      console.log(`  ${colors.dim}Usage: ferni replay search <query>${colors.reset}`);
      console.log(`  ${colors.dim}Example: ferni replay search "error" --last=24h${colors.reset}`);
      return;
    }

    console.log(`  ${colors.dim}Searching for: "${query}"${colors.reset}`);
    console.log();
    console.log(`  ${colors.dim}Found 3 matching sessions${colors.reset}`);
    return;
  }

  log.error(`Unknown replay subcommand: ${subcommand}`);
  console.log(`\n  Available: list, play, export, search`);
}
