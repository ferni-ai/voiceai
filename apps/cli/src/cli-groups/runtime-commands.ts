/**
 * Runtime hub, status, memory, sessions, and uptime formatting.
 */

import { existsSync } from 'fs';
import {
  handleRuntimeAnalyze,
  handleRuntimeEnv,
  handleRuntimeHealth,
  handleRuntimeLogs,
} from './runtime-diagnostics.js';
import { handleRuntimeWatch } from './runtime-watch.js';
import { colors, execCommandWithStatus, icons, log } from './shared.js';

export async function handleRuntime(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('📦 Container Runtime');

  // Detect if running inside a container
  const isContainer = existsSync('/.dockerenv') || Boolean(process.env.KUBERNETES_SERVICE_HOST);
  const containerMode = isContainer ? 'container' : 'local';

  if (!isContainer && subcommand !== 'help') {
    console.log(`  ${colors.dim}Running in ${containerMode} mode${colors.reset}\n`);
  }

  switch (subcommand) {
    case 'status':
      await handleRuntimeStatus(isContainer);
      break;
    case 'memory':
      await handleRuntimeMemory();
      break;
    case 'sessions':
      await handleRuntimeSessions(isContainer);
      break;
    case 'env':
      await handleRuntimeEnv();
      break;
    case 'logs':
      await handleRuntimeLogs();
      break;
    case 'health':
      await handleRuntimeHealth(isContainer);
      break;
    case 'analyze':
    case 'ai':
    case 'diagnose':
      await handleRuntimeAnalyze(isContainer);
      break;
    case 'watch':
    case 'monitor':
      await handleRuntimeWatch(isContainer, args.slice(1));
      break;
    default:
      console.log(`${colors.bold}Runtime Commands:${colors.reset}\n`);
      console.log(`  ${colors.cyan}status${colors.reset}     Process status (uptime, memory, pid)`);
      console.log(`  ${colors.cyan}memory${colors.reset}     Detailed memory usage`);
      console.log(`  ${colors.cyan}sessions${colors.reset}   Active LiveKit sessions`);
      console.log(`  ${colors.cyan}env${colors.reset}        Runtime environment variables`);
      console.log(`  ${colors.cyan}logs${colors.reset}       Recent process logs`);
      console.log(`  ${colors.cyan}health${colors.reset}     Health check endpoints`);
      console.log(
        `  ${colors.cyan}analyze${colors.reset}    ${colors.magenta}AI-powered${colors.reset} diagnostics & recommendations`
      );
      console.log(
        `  ${colors.cyan}watch${colors.reset}      ${colors.magenta}AI-powered${colors.reset} background monitoring with Ferni alerts`
      );
  }
}

async function handleRuntimeStatus(isContainer: boolean): Promise<void> {
  console.log(`${colors.bold}Process Status:${colors.reset}\n`);

  // Basic process info
  const uptime = process.uptime();
  const uptimeStr = formatUptime(uptime);
  const memUsage = process.memoryUsage();
  const heapUsedMB = (memUsage.heapUsed / 1024 / 1024).toFixed(1);
  const heapTotalMB = (memUsage.heapTotal / 1024 / 1024).toFixed(1);
  const rssMB = (memUsage.rss / 1024 / 1024).toFixed(1);

  console.log(`  ${colors.green}${icons.success}${colors.reset} PID: ${process.pid}`);
  console.log(`  ${colors.green}${icons.success}${colors.reset} Uptime: ${uptimeStr}`);
  console.log(`  ${colors.green}${icons.success}${colors.reset} Node: ${process.version}`);
  console.log(
    `  ${colors.green}${icons.success}${colors.reset} Platform: ${process.platform} ${process.arch}`
  );
  console.log(
    `  ${colors.green}${icons.success}${colors.reset} Heap: ${heapUsedMB}MB / ${heapTotalMB}MB`
  );
  console.log(`  ${colors.green}${icons.success}${colors.reset} RSS: ${rssMB}MB`);

  // Container-specific info
  if (isContainer) {
    console.log(`\n${colors.bold}Container Info:${colors.reset}\n`);

    const hostname = process.env.HOSTNAME || 'unknown';
    const revision = process.env.K_REVISION || process.env.CLOUD_RUN_REVISION || 'unknown';
    const service = process.env.K_SERVICE || process.env.CLOUD_RUN_SERVICE || 'unknown';
    const cpuLimit = process.env.CLOUD_RUN_CPU_LIMIT || 'unknown';
    const memLimit = process.env.CLOUD_RUN_MEMORY_LIMIT || 'unknown';

    console.log(`  ${colors.cyan}${icons.info}${colors.reset} Hostname: ${hostname}`);
    console.log(`  ${colors.cyan}${icons.info}${colors.reset} Service: ${service}`);
    console.log(`  ${colors.cyan}${icons.info}${colors.reset} Revision: ${revision}`);
    console.log(`  ${colors.cyan}${icons.info}${colors.reset} CPU Limit: ${cpuLimit}`);
    console.log(`  ${colors.cyan}${icons.info}${colors.reset} Memory Limit: ${memLimit}`);
  }

  // Persona info
  const personaId = process.env.PERSONA_ID || process.env.AGENT_ID || 'not set';
  console.log(`\n${colors.bold}Agent Config:${colors.reset}\n`);
  console.log(`  ${colors.cyan}${icons.info}${colors.reset} Persona: ${personaId}`);
  console.log(
    `  ${colors.cyan}${icons.info}${colors.reset} Node Options: ${process.env.NODE_OPTIONS || 'default'}`
  );

  console.log();
}

async function handleRuntimeMemory(): Promise<void> {
  console.log(`${colors.bold}Memory Usage:${colors.reset}\n`);

  const mem = process.memoryUsage();
  const formatMB = (bytes: number) => (bytes / 1024 / 1024).toFixed(2);

  const metrics = [
    { name: 'RSS (Total)', value: mem.rss, desc: 'Total memory allocated to process' },
    { name: 'Heap Total', value: mem.heapTotal, desc: 'V8 heap allocated' },
    { name: 'Heap Used', value: mem.heapUsed, desc: 'V8 heap actively used' },
    { name: 'External', value: mem.external, desc: 'C++ objects bound to JS' },
    { name: 'Array Buffers', value: mem.arrayBuffers, desc: 'ArrayBuffer memory' },
  ];

  for (const m of metrics) {
    const pct = ((m.value / mem.rss) * 100).toFixed(0);
    const bar = createMemoryBar(parseInt(pct));
    console.log(
      `  ${m.name.padEnd(15)} ${formatMB(m.value).padStart(8)}MB  ${bar}  ${colors.dim}${m.desc}${colors.reset}`
    );
  }

  // Heap statistics if available
  if (typeof (process as any).memoryUsage.heap === 'function') {
    try {
      const heapStats = (process as any).memoryUsage.heap();
      console.log(`\n${colors.bold}V8 Heap Statistics:${colors.reset}\n`);
      console.log(`  Total Heap Size: ${formatMB(heapStats.total_heap_size)}MB`);
      console.log(`  Used Heap Size: ${formatMB(heapStats.used_heap_size)}MB`);
      console.log(`  Heap Size Limit: ${formatMB(heapStats.heap_size_limit)}MB`);
    } catch {
      // V8 heap stats not available
    }
  }

  // GC hint
  console.log(
    `\n${colors.dim}Tip: Run 'node --expose-gc' to enable manual GC via global.gc()${colors.reset}`
  );
  console.log();
}

function createMemoryBar(pct: number): string {
  const width = 20;
  const filled = Math.round((Math.min(pct, 100) / 100) * width);
  const empty = width - filled;
  const color = pct > 80 ? colors.red : pct > 60 ? colors.yellow : colors.green;
  return `${color}${'█'.repeat(filled)}${colors.dim}${'░'.repeat(empty)}${colors.reset} ${pct}%`;
}

async function handleRuntimeSessions(isContainer: boolean): Promise<void> {
  console.log(`${colors.bold}LiveKit Sessions:${colors.reset}\n`);

  // Try to hit the local health endpoint for session info
  const healthUrl = isContainer ? 'http://localhost:8080/health' : 'http://localhost:3002/health';

  try {
    const result = execCommandWithStatus(`curl -s "${healthUrl}" 2>/dev/null`);
    if (result.success && result.output) {
      try {
        const data = JSON.parse(result.output);
        if (data.sessions !== undefined) {
          console.log(
            `  ${colors.green}${icons.success}${colors.reset} Active Sessions: ${data.sessions || 0}`
          );
        }
        if (data.workers !== undefined) {
          console.log(
            `  ${colors.green}${icons.success}${colors.reset} Workers: ${data.workers || 0}`
          );
        }
        if (data.status) {
          console.log(`  ${colors.green}${icons.success}${colors.reset} Status: ${data.status}`);
        }
      } catch {
        console.log(`  ${colors.dim}Raw response: ${result.output}${colors.reset}`);
      }
    } else {
      console.log(
        `  ${colors.yellow}${icons.warning}${colors.reset} Health endpoint not reachable`
      );
      console.log(`  ${colors.dim}Tried: ${healthUrl}${colors.reset}`);
    }
  } catch {
    console.log(
      `  ${colors.yellow}${icons.warning}${colors.reset} Could not query health endpoint`
    );
  }

  // Show LiveKit config
  const livekitUrl = process.env.LIVEKIT_URL || 'not set';
  console.log(`\n${colors.bold}LiveKit Config:${colors.reset}\n`);
  console.log(`  ${colors.cyan}${icons.info}${colors.reset} URL: ${livekitUrl}`);
  console.log(
    `  ${colors.cyan}${icons.info}${colors.reset} API Key: ${process.env.LIVEKIT_API_KEY ? '****' + process.env.LIVEKIT_API_KEY.slice(-4) : 'not set'}`
  );
  console.log(
    `  ${colors.cyan}${icons.info}${colors.reset} API Secret: ${process.env.LIVEKIT_API_SECRET ? '****(hidden)' : 'not set'}`
  );

  console.log();
}

export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);

  return parts.join(' ');
}
