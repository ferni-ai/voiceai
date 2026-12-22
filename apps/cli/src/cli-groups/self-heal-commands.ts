/**
 * Self-healing hub, health checks, and circuit breaker commands.
 */

import { execSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import { handleDiagnose } from './self-heal-diagnose.js';
import { handleAnomalies, handleRestartService } from './self-heal-restart.js';
import {
  PROJECT_ROOT,
  Spinner,
  colors,
  execCommandWithStatus,
  icons,
  log,
  messages,
} from './shared.js';

export async function handleSelfHeal(args: string[]): Promise<void> {
  const subcommand = args[0] || 'health';

  log.header('🏥 Self-Healing System');

  switch (subcommand) {
    case 'health':
      await handleSelfHealHealth(args.slice(1));
      break;
    case 'circuits':
      await handleCircuits(args.slice(1));
      break;
    case 'restart':
      await handleRestartService(args.slice(1));
      break;
    case 'diagnose':
      await handleDiagnose(args.slice(1));
      break;
    case 'anomalies':
      await handleAnomalies(args.slice(1));
      break;
    default:
      log.error(`Unknown subcommand: ${subcommand}`);
      console.log(`\n  Available: health, circuits, restart, diagnose, anomalies`);
  }
}

async function handleSelfHealHealth(args: string[]): Promise<void> {
  const service = args[0];

  console.log(`${colors.bold}Service Health Monitors:${colors.reset}\n`);

  // Check if backend is running by trying to import the modules
  try {
    const healthModulePath = join(
      PROJECT_ROOT,
      'dist',
      'services',
      'self-healing',
      'health-monitors.js'
    );

    if (!existsSync(healthModulePath)) {
      log.warn('Backend not built. Building now...');
      execSync('npm run build', { cwd: PROJECT_ROOT, stdio: 'inherit' });
    }

    // Try to reach the health endpoint
    const serviceUrl = process.env.FERNI_SERVICE_URL || 'https://app.ferni.ai';
    const healthUrl = `${serviceUrl}/health/circuits`;

    const spinner = new Spinner('Checking health endpoint...');
    spinner.start();

    const response = execCommandWithStatus(`curl -s "${healthUrl}" 2>/dev/null`);
    spinner.stop(response.success);

    if (response.success && response.output) {
      try {
        const data = JSON.parse(response.output);

        // Overall status
        const statusColor =
          data.status === 'healthy'
            ? colors.green
            : data.status === 'degraded'
              ? colors.yellow
              : colors.red;
        console.log(
          `\n  ${colors.bold}Overall:${colors.reset} ${statusColor}${data.status.toUpperCase()}${colors.reset}`
        );

        // Summary
        if (data.summary) {
          console.log(`\n  ${colors.bold}Summary:${colors.reset}`);
          console.log(`    Total Clients: ${data.summary.totalClients}`);
          console.log(`    Healthy: ${colors.green}${data.summary.healthyClients}${colors.reset}`);
          if (data.summary.openCircuits > 0) {
            console.log(
              `    Open Circuits: ${colors.red}${data.summary.openCircuits}${colors.reset}`
            );
          }
          if (data.summary.halfOpenCircuits > 0) {
            console.log(
              `    Half-Open: ${colors.yellow}${data.summary.halfOpenCircuits}${colors.reset}`
            );
          }
        }

        // HTTP Clients
        if (data.httpClients && data.httpClients.length > 0) {
          console.log(`\n  ${colors.bold}HTTP Clients:${colors.reset}`);
          for (const client of data.httpClients) {
            const stateColor =
              client.state === 'closed'
                ? colors.green
                : client.state === 'half_open'
                  ? colors.yellow
                  : colors.red;
            const stateIcon =
              client.state === 'closed'
                ? icons.success
                : client.state === 'half_open'
                  ? icons.warning
                  : icons.error;
            console.log(
              `    ${stateColor}${stateIcon}${colors.reset} ${client.name.padEnd(20)} ${colors.dim}${client.successRate} (${client.totalRequests} requests)${colors.reset}`
            );
          }
        }

        // Unhealthy services
        if (data.unhealthyServices && data.unhealthyServices.length > 0) {
          console.log(`\n  ${colors.bold}${colors.red}Unhealthy Services:${colors.reset}`);
          for (const svc of data.unhealthyServices) {
            console.log(`    ${colors.red}${icons.error}${colors.reset} ${svc}`);
          }
        }
      } catch {
        console.log(response.output);
      }
    } else {
      log.warn('Could not reach health endpoint. Running local checks...');

      // Fallback: check critical services directly
      const checks = [
        { name: 'LiveKit', env: 'LIVEKIT_URL', checkFn: async () => !!process.env.LIVEKIT_URL },
        {
          name: 'Cartesia',
          env: 'CARTESIA_API_KEY',
          checkFn: async () => !!process.env.CARTESIA_API_KEY,
        },
        {
          name: 'Gemini',
          env: 'GOOGLE_API_KEY',
          checkFn: async () => !!process.env.GOOGLE_API_KEY,
        },
        {
          name: 'Deepgram',
          env: 'DEEPGRAM_API_KEY',
          checkFn: async () => !!process.env.DEEPGRAM_API_KEY,
        },
        {
          name: 'OpenAI',
          env: 'OPENAI_API_KEY',
          checkFn: async () => !!process.env.OPENAI_API_KEY,
        },
      ];

      for (const check of checks) {
        const hasKey = process.env[check.env];
        const icon = hasKey
          ? `${colors.green}${icons.success}${colors.reset}`
          : `${colors.yellow}${icons.warning}${colors.reset}`;
        const status = hasKey ? 'configured' : 'not configured';
        console.log(`    ${icon} ${check.name.padEnd(15)} ${colors.dim}${status}${colors.reset}`);
      }
    }
  } catch (error) {
    log.error(messages.healthCheckFailed((error as Error).message));
  }

  console.log();
}

export async function handleCircuits(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  console.log(`${colors.bold}Circuit Breakers:${colors.reset}\n`);

  // Try to reach the health endpoint
  const serviceUrl = process.env.FERNI_SERVICE_URL || 'https://app.ferni.ai';
  const healthUrl = `${serviceUrl}/health/circuits`;

  const spinner = new Spinner('Fetching circuit status...');
  spinner.start();

  const response = execCommandWithStatus(`curl -s "${healthUrl}" 2>/dev/null`);
  spinner.stop(response.success);

  if (!response.success || !response.output) {
    log.error(messages.healthCheckFailed('Could not reach the service. Is it running?'));
    console.log(`\n  Ensure the service is running at ${serviceUrl}`);
    return;
  }

  try {
    const data = JSON.parse(response.output);

    if (subcommand === 'status' || subcommand === 'all') {
      // Show all circuits
      if (data.httpClients && data.httpClients.length > 0) {
        for (const client of data.httpClients) {
          const stateColor =
            client.state === 'closed'
              ? colors.green
              : client.state === 'half_open'
                ? colors.yellow
                : colors.red;
          const stateIcon =
            client.state === 'closed' ? '●' : client.state === 'half_open' ? '◐' : '○';
          console.log(
            `  ${stateColor}${stateIcon}${colors.reset} ${client.name.padEnd(25)} ${stateColor}${client.state.padEnd(10)}${colors.reset} ${colors.dim}${client.successRate}${colors.reset}`
          );
        }
      } else {
        log.info('No circuit breakers registered');
      }
    }

    if (subcommand === 'open') {
      // Show only open/degraded circuits
      const unhealthy = (data.httpClients || []).filter(
        (c: { state: string }) => c.state !== 'closed'
      );

      if (unhealthy.length === 0) {
        console.log(`  ${colors.green}${icons.success}${colors.reset} All circuits are healthy`);
      } else {
        console.log(`  ${colors.bold}${colors.red}Degraded Circuits:${colors.reset}\n`);
        for (const client of unhealthy) {
          const stateColor = client.state === 'half_open' ? colors.yellow : colors.red;
          console.log(
            `    ${stateColor}${icons.warning}${colors.reset} ${client.name}: ${client.state}`
          );
        }
      }
    }

    if (subcommand === 'stats') {
      console.log(`\n  ${colors.bold}Statistics:${colors.reset}`);
      console.log(`    Total Clients:    ${data.summary?.totalClients || 0}`);
      console.log(
        `    Healthy:          ${colors.green}${data.summary?.healthyClients || 0}${colors.reset}`
      );
      console.log(
        `    Open:             ${colors.red}${data.summary?.openCircuits || 0}${colors.reset}`
      );
      console.log(
        `    Half-Open:        ${colors.yellow}${data.summary?.halfOpenCircuits || 0}${colors.reset}`
      );
    }

    if (subcommand === 'reset') {
      const circuitName = args[1];
      if (!circuitName) {
        log.error('Please specify a circuit name to reset');
        console.log(`\n  Usage: ${colors.cyan}ferni circuits reset <circuit-name>${colors.reset}`);
        return;
      }
      log.warn(`Circuit reset not yet implemented via CLI. Use the admin API.`);
    }
  } catch {
    log.error('Invalid response from health endpoint');
    console.log(response.output);
  }

  console.log();
}
