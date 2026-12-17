/**
 * Local development server orchestration command.
 */

import { spawn } from 'child_process';
import { DEV_PORTS, PROJECT_ROOT, Spinner, colors, execCommand, log } from './shared.js';

export async function handleDev(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`🛠️ Development Workflow`);

  if (subcommand === 'status' || subcommand === 'ports') {
    console.log(`${colors.bold}Development Server Status:${colors.reset}\n`);

    for (const [name, port] of Object.entries(DEV_PORTS)) {
      const spinner = new Spinner(`Checking ${name} (port ${port})...`);
      spinner.start();
      const result = execCommand(`lsof -i :${port} -t 2>/dev/null`);
      const isRunning = !!result.trim();
      spinner.stop(isRunning);
      if (isRunning) {
        const pids = result.trim().split('\n');
        console.log(`    ${colors.dim}PID: ${pids.join(', ')}${colors.reset}`);
      }
    }

    console.log();
    log.info('Start servers with: ferni dev start');
    log.info('Stop servers with: ferni dev stop');
  }

  if (subcommand === 'start') {
    const target = args[1] || 'all';

    if (target === 'all') {
      console.log(`${colors.bold}Starting all development servers...${colors.reset}\n`);

      log.step('UI Server (port 3002)');
      log.step('Frontend (port 3004)');
      console.log();

      spawn('npm', ['run', 'dev:full'], {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
        shell: true,
      });
    } else if (target === 'frontend') {
      log.info('Starting frontend only...');
      spawn('npm', ['run', 'dev', '--prefix', 'apps/web'], {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
        shell: true,
      });
    } else if (target === 'agent') {
      log.info('Starting voice agent...');
      spawn('npm', ['run', 'dev'], {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
        shell: true,
      });
    } else if (target === 'storybook') {
      log.info('Starting Storybook...');
      spawn('npm', ['run', 'storybook'], {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
        shell: true,
      });
    } else {
      log.error(`Unknown target: ${target}`);
      log.info('Available: all, frontend, agent, storybook');
    }
  }

  if (subcommand === 'stop') {
    console.log(`${colors.bold}Stopping development servers...${colors.reset}\n`);

    const pidsByService: Record<string, string> = {};

    // Phase 1: Send SIGTERM to all running services (graceful shutdown)
    for (const [name, port] of Object.entries(DEV_PORTS)) {
      const pids = execCommand(`lsof -i :${port} -t 2>/dev/null`);
      if (pids.trim()) {
        pidsByService[name] = pids.trim();
        const spinner = new Spinner(`Sending SIGTERM to ${name} (port ${port})...`);
        spinner.start();
        execCommand(`lsof -i :${port} -t | xargs kill 2>/dev/null`);
        spinner.stop(true);
      }
    }

    // Phase 2: Wait up to 5s for graceful shutdown (LiveKit disconnect, etc.)
    if (Object.keys(pidsByService).length > 0) {
      const spinner = new Spinner('Waiting for graceful shutdown (up to 5s)...');
      spinner.start();

      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        let allDead = true;
        for (const [, port] of Object.entries(DEV_PORTS)) {
          const remaining = execCommand(`lsof -i :${port} -t 2>/dev/null`);
          if (remaining.trim()) {
            allDead = false;
            break;
          }
        }
        if (allDead) break;
        execCommand('sleep 0.5');
      }
      spinner.stop(true);

      // Phase 3: Force-kill anything still running
      for (const [name, port] of Object.entries(DEV_PORTS)) {
        const remaining = execCommand(`lsof -i :${port} -t 2>/dev/null`);
        if (remaining.trim()) {
          const spinner2 = new Spinner(`Force-killing ${name} (port ${port})...`);
          spinner2.start();
          execCommand(`lsof -i :${port} -t | xargs kill -9 2>/dev/null`);
          spinner2.stop(true);
        }
      }
    }

    console.log();
    log.success('All servers stopped');
  }

  if (subcommand === 'restart') {
    log.info('Restarting development servers...');
    await handleDev(['stop']);
    console.log();
    await handleDev(['start', args[1] || 'all']);
  }

  if (subcommand === 'frontend') {
    await handleDev(['start', 'frontend']);
  }

  if (subcommand === 'agent') {
    await handleDev(['start', 'agent']);
  }

  if (subcommand === 'cursor') {
    // Output commands for Cursor AI agent to start servers in separate terminals
    console.log(`
${colors.bold}${colors.cyan}╔═══════════════════════════════════════════════════════════════╗
║           CURSOR TERMINAL MODE - Dev Servers                   ║
╚═══════════════════════════════════════════════════════════════╝${colors.reset}

${colors.bold}For Cursor AI agents:${colors.reset} Start each server in a separate background
terminal so logs can be watched individually.

${colors.bold}${colors.cyan}Commands to run in separate terminals:${colors.reset}

${colors.yellow}# Terminal 1: UI Server (port 3002)${colors.reset}
${colors.green}pnpm ui-server${colors.reset}

${colors.yellow}# Terminal 2: Vite Frontend (port 3004)${colors.reset}
${colors.green}cd apps/web && pnpm dev${colors.reset}

${colors.yellow}# Terminal 3: Voice Agent (LiveKit worker)${colors.reset}
${colors.green}LOG_FULL_RESPONSES=true pnpm dev${colors.reset}

${colors.bold}${colors.cyan}Health check after starting:${colors.reset}
${colors.dim}curl -s http://localhost:3002/health && echo ""
curl -s http://localhost:3004/ | head -c 100${colors.reset}

${colors.bold}${colors.cyan}Stop all servers:${colors.reset}
${colors.dim}ferni dev stop${colors.reset}
`);
  }
}
