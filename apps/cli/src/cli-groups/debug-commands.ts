/**
 * Debugging and diagnostic utilities command.
 */

import { spawn } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  DEV_PORTS,
  GCP_PROJECT,
  GCP_REGION,
  PROJECT_ROOT,
  SERVICES,
  Spinner,
  colors,
  execCommand,
  execCommandWithStatus,
  log,
} from './shared.js';

export async function handleDebug(args: string[]): Promise<void> {
  const subcommand = args[0] || 'health';

  log.header(`🐛 Debug & Troubleshooting`);

  if (subcommand === 'capture') {
    console.log(`${colors.bold}Capturing diagnostic information...${colors.reset}\n`);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const debugDir = join(PROJECT_ROOT, '.debug-captures');
    const captureFile = join(debugDir, `debug-${timestamp}.txt`);

    // Create debug directory if it doesn't exist
    execCommand(`mkdir -p ${debugDir}`);

    let output = `Debug Capture - ${new Date().toISOString()}\n${'='.repeat(60)}\n\n`;

    // System info
    output += `## System Info\n`;
    output += `Node: ${execCommand('node --version')}\n`;
    output += `npm: ${execCommand('npm --version')}\n`;
    output += `OS: ${execCommand('uname -a')}\n\n`;

    // Git status
    output += `## Git Status\n`;
    output += `Branch: ${execCommand('git rev-parse --abbrev-ref HEAD')}\n`;
    output += `Last commit: ${execCommand('git log -1 --oneline')}\n`;
    output += `Status:\n${execCommand('git status --short')}\n\n`;

    // Environment check
    output += `## Environment Variables (presence check)\n`;
    const envVars = [
      'LIVEKIT_API_KEY',
      'LIVEKIT_URL',
      'GOOGLE_API_KEY',
      'CARTESIA_API_KEY',
      'STRIPE_SECRET_KEY',
    ];
    for (const v of envVars) {
      output += `${v}: ${process.env[v] ? '✓ set' : '✗ missing'}\n`;
    }
    output += '\n';

    // Service status
    output += `## Service Status\n`;
    for (const [name, service] of Object.entries(SERVICES)) {
      const status = execCommand(
        `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.conditions[0].status)" 2>/dev/null`
      );
      output += `${name}: ${status === 'True' ? '✓ healthy' : '✗ unhealthy or not found'}\n`;
    }
    output += '\n';

    // Recent errors
    output += `## Recent Errors (last 10)\n`;
    const errors = execCommand(
      `gcloud logging read "resource.type=cloud_run_revision AND severity>=ERROR" --limit=10 --project=${GCP_PROJECT} --format="table(timestamp,textPayload)" 2>/dev/null`
    );
    output += errors || 'No recent errors found\n';

    // Write to file
    const { writeFileSync } = await import('fs');
    writeFileSync(captureFile, output);

    log.success(`Debug capture saved to: ${captureFile}`);
    console.log(`\n${colors.dim}View with: cat ${captureFile}${colors.reset}`);
  }

  if (subcommand === 'logs') {
    console.log(`${colors.bold}Tailing logs from all services...${colors.reset}\n`);
    log.info('Press Ctrl+C to stop\n');

    const cmd = `gcloud logging tail "resource.type=cloud_run_revision" --project=${GCP_PROJECT} 2>/dev/null`;
    spawn('sh', ['-c', cmd], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }

  if (subcommand === 'errors') {
    console.log(`${colors.bold}Recent Errors:${colors.reset}\n`);

    const limit = args[1] || '20';

    const spinner = new Spinner('Fetching error logs...');
    spinner.start();

    const result = execCommand(
      `gcloud logging read "resource.type=cloud_run_revision AND severity>=ERROR" --limit=${limit} --project=${GCP_PROJECT} --format="table(timestamp,resource.labels.service_name,textPayload)" 2>/dev/null`
    );

    spinner.stop(true);

    if (result) {
      console.log(result);
    } else {
      log.success('No recent errors found!');
    }
  }

  if (subcommand === 'health') {
    console.log(`${colors.bold}System Health Check:${colors.reset}\n`);

    // Check Cloud Run services
    console.log(`  ${colors.cyan}Cloud Run Services:${colors.reset}`);
    for (const [name, service] of Object.entries(SERVICES)) {
      const spinner = new Spinner(`  Checking ${name}...`);
      spinner.start();

      const urlCmd = `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.url)" 2>/dev/null`;
      const url = execCommand(urlCmd);

      if (url) {
        const healthResult = execCommandWithStatus(
          `curl -s -o /dev/null -w "%{http_code}" "${url}/health" --max-time 5 2>/dev/null`
        );
        spinner.stop(healthResult.output === '200');
        if (healthResult.output !== '200') {
          console.log(`      ${colors.dim}HTTP ${healthResult.output || 'timeout'}${colors.reset}`);
        }
      } else {
        spinner.stop(false);
        console.log(`      ${colors.dim}Service not found${colors.reset}`);
      }
    }

    // Check local dev servers
    console.log(`\n  ${colors.cyan}Local Dev Servers:${colors.reset}`);
    for (const [name, port] of Object.entries(DEV_PORTS)) {
      const pids = execCommand(`lsof -i :${port} -t 2>/dev/null`);
      const status = pids.trim()
        ? `${colors.green}✓${colors.reset} running (PID: ${pids.trim()})`
        : `${colors.dim}○${colors.reset} not running`;
      console.log(`    ${name} (${port}): ${status}`);
    }

    // Check disk space
    console.log(`\n  ${colors.cyan}Disk Space:${colors.reset}`);
    const diskUsage = execCommand('df -h . | tail -1');
    if (diskUsage) {
      const parts = diskUsage.split(/\s+/);
      console.log(`    Used: ${parts[2]} / ${parts[1]} (${parts[4]})`);
    }

    // Check memory
    console.log(`\n  ${colors.cyan}Memory:${colors.reset}`);
    const memInfo = execCommand('vm_stat 2>/dev/null | head -5');
    if (memInfo) {
      console.log(`    ${colors.dim}${memInfo.split('\n').slice(1).join('\n    ')}${colors.reset}`);
    }
  }

  if (subcommand === 'env') {
    console.log(`${colors.bold}Environment Diagnostics:${colors.reset}\n`);

    // Check .env file
    const envPath = join(PROJECT_ROOT, '.env');
    const envExists = existsSync(envPath);
    console.log(
      `  .env file: ${envExists ? colors.green + '✓ exists' : colors.red + '✗ missing'}${colors.reset}`
    );

    if (envExists) {
      const envContent = readFileSync(envPath, 'utf-8');
      const envLines = envContent.split('\n').filter((l) => l.includes('=') && !l.startsWith('#'));
      console.log(`  Variables defined: ${envLines.length}`);

      // Check critical vars
      console.log(`\n  ${colors.cyan}Critical Variables:${colors.reset}`);
      const critical = [
        { key: 'LIVEKIT_API_KEY', desc: 'LiveKit auth' },
        { key: 'LIVEKIT_API_SECRET', desc: 'LiveKit auth' },
        { key: 'LIVEKIT_URL', desc: 'LiveKit server' },
        { key: 'GOOGLE_API_KEY', desc: 'Gemini AI' },
        { key: 'CARTESIA_API_KEY', desc: 'Voice TTS' },
      ];

      for (const { key, desc } of critical) {
        const hasValue =
          envContent.includes(`${key}=`) && !envContent.match(new RegExp(`${key}=\\s*$`, 'm'));
        const status = hasValue
          ? `${colors.green}✓${colors.reset}`
          : `${colors.red}✗${colors.reset}`;
        console.log(`    ${status} ${key} ${colors.dim}(${desc})${colors.reset}`);
      }
    }

    // Check Node version
    console.log(`\n  ${colors.cyan}Runtime:${colors.reset}`);
    console.log(`    Node: ${execCommand('node --version')}`);
    console.log(`    npm: ${execCommand('npm --version')}`);
  }

  if (subcommand === 'network') {
    console.log(`${colors.bold}Network Diagnostics:${colors.reset}\n`);

    const endpoints = [
      { name: 'Google APIs', url: 'https://www.googleapis.com' },
      { name: 'LiveKit Cloud', url: 'https://cloud.livekit.io' },
      { name: 'Cartesia', url: 'https://api.cartesia.ai' },
      { name: 'Stripe', url: 'https://api.stripe.com' },
      { name: 'Firebase', url: 'https://firebase.google.com' },
    ];

    for (const { name, url } of endpoints) {
      const spinner = new Spinner(`Checking ${name}...`);
      spinner.start();
      const result = execCommandWithStatus(
        `curl -s -o /dev/null -w "%{http_code}" "${url}" --max-time 5 2>/dev/null`
      );
      const success = result.output.startsWith('2') || result.output.startsWith('3');
      spinner.stop(success);
      if (!success) {
        console.log(`    ${colors.dim}HTTP ${result.output || 'timeout'}${colors.reset}`);
      }
    }

    // Check DNS
    console.log(`\n  ${colors.cyan}DNS Resolution:${colors.reset}`);
    const dnsCheck = execCommand('nslookup googleapis.com 2>/dev/null | grep "Address" | tail -1');
    console.log(`    googleapis.com: ${dnsCheck || 'failed'}`);
  }

  if (subcommand === 'voice') {
    // Voice pipeline debugger
    const { handleVoiceDebug } = await import('../features/voice/voice-debug.js');
    await handleVoiceDebug(args.slice(1));
  }
}
