/**
 * Log viewing, analysis, search, and LiveKit agent logs commands.
 */

import { spawn } from 'child_process';
import {
  LIVEKIT_AGENTS,
  isLkInstalled,
  lkAgentArgs,
  lkEnv,
  resolveAgentEnv,
} from '../utils/livekit-agent.js';
import { argv, captureArgv, runArgv } from '../utils/argv.js';
import { callGeminiRuntime } from './runtime-diagnostics.js';
import {
  GCP_PROJECT,
  GCP_REGION,
  PROJECT_ROOT,
  SERVICES,
  Spinner,
  colors,
  icons,
  log,
  messages,
  prompt,
} from './shared.js';

export async function handleLogs(args: string[]): Promise<void> {
  const subcommand = args[0] || 'agent';
  const tail = args.includes('--tail') || args.includes('-f');
  const limit = args.includes('--limit') ? args[args.indexOf('--limit') + 1] : '50';
  const sinceArg = args.find((a) => a.startsWith('--since='))?.split('=')[1] || '1h';

  log.header(`${icons.log} Logs`);

  // AI-powered log analysis
  if (subcommand === 'analyze') {
    await handleLogsAnalyze(args.slice(1), sinceArg);
    return;
  }

  // Search logs with a query
  if (subcommand === 'search') {
    const query = args[1];
    if (!query) {
      log.error(messages.missingArg('search query', 'ferni agents search "wellness"'));
      console.log(`\n  Usage: ferni logs search "error message"`);
      return;
    }
    await handleLogsSearch(query, sinceArg);
    return;
  }

  if (subcommand === 'agent') {
    await handleAgentLogs(args);
    return;
  }

  const services: string[] = [];
  if (subcommand === 'all') {
    log.info('Cloud Run services only; the voice agent streams with: ferni logs agent\n');
    services.push(...Object.values(SERVICES));
  } else if (subcommand === 'errors') {
    // Show errors from all services
    log.info('Fetching error logs from all services...\n');
    const filter = 'resource.type=cloud_run_revision AND severity>=ERROR';
    const format = 'table(timestamp,resource.labels.service_name,textPayload)';
    runArgv(
      argv`gcloud logging read ${filter} --limit=${limit} --project=${GCP_PROJECT} --format=${format}`,
      true
    );
    return;
  } else {
    const service = SERVICES[subcommand as keyof typeof SERVICES];
    if (!service) {
      log.error(messages.unknownService(subcommand));
      log.info(
        `Available: agent, ${Object.keys(SERVICES).join(', ')}, all, errors, analyze, search`
      );
      return;
    }
    services.push(service);
  }

  for (const service of services) {
    console.log(`${colors.bold}${colors.cyan}━━━ ${service} ━━━${colors.reset}\n`);

    const tailFlag = tail ? '--tail=100' : `--limit=${limit}`;
    const [cmd, ...cmdArgs] =
      argv`gcloud run services logs read ${service} ${tailFlag} --project=${GCP_PROJECT} --region=${GCP_REGION}`;

    if (tail) {
      log.info(`Streaming logs (Ctrl+C to stop)...`);
      const child = spawn(cmd, cmdArgs, { stdio: ['inherit', 'inherit', 'ignore'] });
      await new Promise((resolve) => child.on('close', resolve));
    } else {
      runArgv([cmd, ...cmdArgs], true);
    }
    console.log();
  }
}

async function handleLogsAnalyze(args: string[], since: string): Promise<void> {
  const service = args[0] || 'all';

  console.log(`${colors.bold}🤖 AI Log Analysis${colors.reset}\n`);
  console.log(`  ${colors.dim}Analyzing logs from last ${since}...${colors.reset}\n`);

  const spinner = new Spinner('Fetching logs...');
  spinner.start();

  // Fetch recent logs
  let logQuery = 'resource.type=cloud_run_revision';
  if (service !== 'all') {
    const svcName = SERVICES[service as keyof typeof SERVICES] || service;
    logQuery += ` AND resource.labels.service_name="${svcName}"`;
  }

  const logsJson = captureArgv(
    argv`gcloud logging read ${logQuery} --limit=200 --project=${GCP_PROJECT} --format=json --freshness=${since}`
  );

  spinner.stop(!!logsJson);

  if (!logsJson || logsJson === '[]') {
    log.warn('No logs found in the specified time range');
    return;
  }

  let logs: any[];
  try {
    logs = JSON.parse(logsJson);
  } catch {
    log.error('Failed to parse logs');
    return;
  }

  // Summarize logs for AI analysis
  const errorLogs = logs.filter((l: any) => l.severity === 'ERROR' || l.severity === 'WARNING');
  const logSummary = {
    total: logs.length,
    errors: logs.filter((l: any) => l.severity === 'ERROR').length,
    warnings: logs.filter((l: any) => l.severity === 'WARNING').length,
    timeRange: since,
    sampleErrors: errorLogs.slice(0, 10).map((l: any) => ({
      timestamp: l.timestamp,
      severity: l.severity,
      message:
        l.textPayload || l.jsonPayload?.message || JSON.stringify(l.jsonPayload).slice(0, 200),
    })),
  };

  console.log(`\n  ${colors.cyan}Log Summary:${colors.reset}`);
  console.log(`    Total entries:  ${logSummary.total}`);
  console.log(`    Errors:         ${colors.red}${logSummary.errors}${colors.reset}`);
  console.log(`    Warnings:       ${colors.yellow}${logSummary.warnings}${colors.reset}\n`);

  if (logSummary.errors === 0 && logSummary.warnings === 0) {
    console.log(
      `  ${colors.green}🌿 All clear! No errors or warnings in the logs.${colors.reset}\n`
    );
    return;
  }

  // AI analysis
  const spinner2 = new Spinner('Analyzing with AI...');
  spinner2.start();

  try {
    const prompt = `You are Ferni, a helpful and friendly companion analyzing production logs.

Analyze these log entries and provide:
1. A brief summary of what's happening (2-3 sentences)
2. Any patterns you notice (repeated errors, timing issues, etc.)
3. Actionable recommendations (1-3 bullet points)

Keep your response concise, friendly, and actionable. Use your warm Ferni voice.

Log Summary:
${JSON.stringify(logSummary, null, 2)}`;

    const analysis = await callGeminiRuntime(prompt);
    spinner2.stop(true);

    console.log(`  ${colors.green}🌿 Ferni's Analysis:${colors.reset}\n`);
    console.log(`  ${analysis.split('\n').join('\n  ')}\n`);
  } catch (error) {
    spinner2.stop(false);

    // Fallback: basic analysis without AI
    console.log(`  ${colors.yellow}AI unavailable, showing basic analysis:${colors.reset}\n`);
    if (logSummary.sampleErrors.length > 0) {
      console.log(`  ${colors.cyan}Recent errors:${colors.reset}`);
      logSummary.sampleErrors.slice(0, 5).forEach((e: any) => {
        const time = new Date(e.timestamp).toLocaleTimeString();
        console.log(`    ${colors.dim}[${time}]${colors.reset} ${e.message.slice(0, 80)}...`);
      });
    }
  }
}

async function handleLogsSearch(query: string, since: string): Promise<void> {
  console.log(`${colors.bold}🔍 Log Search${colors.reset}\n`);
  console.log(`  Query: "${colors.cyan}${query}${colors.reset}"`);
  console.log(`  Range: ${since}\n`);

  const spinner = new Spinner('Searching logs...');
  spinner.start();

  // Search across all services
  // JSON.stringify quotes the query for the logging filter language (no shell involved).
  const filter = `resource.type=cloud_run_revision AND textPayload=~${JSON.stringify(query)}`;
  const format = 'table(timestamp,resource.labels.service_name,severity,textPayload)';

  spinner.stop(true);

  console.log();
  const result = runArgv(
    argv`gcloud logging read ${filter} --limit=50 --project=${GCP_PROJECT} --format=${format} --freshness=${since}`,
    true
  );

  if (result.status !== 0) {
    log.warn('Search completed with no results or errors');
  }
}

export async function handleAgentLogs(args: string[]): Promise<void> {
  const target = LIVEKIT_AGENTS[resolveAgentEnv(args, 'prod')];
  console.log(
    `${colors.bold}Voice agent logs: ${target.project} (${target.agentId})${colors.reset}\n`
  );
  if (!isLkInstalled()) {
    log.error(messages.missingTool('lk', 'brew install livekit-cli'));
    return;
  }
  const errorsOnly = args.includes('--errors');
  log.info(`Streaming${errorsOnly ? ' errors' : ''} (Ctrl+C to stop)...\n`);
  const lkCmd = ['lk', ...lkAgentArgs('logs', target)].join(' ');
  const child = errorsOnly
    ? spawn('sh', ['-c', `${lkCmd} 2>&1 | grep --line-buffered -iE "error|fatal"`], {
        cwd: PROJECT_ROOT,
        env: lkEnv(),
        stdio: 'inherit',
      })
    : spawn('lk', lkAgentArgs('logs', target), {
        cwd: PROJECT_ROOT,
        env: lkEnv(),
        stdio: 'inherit',
      });
  await new Promise((resolve) => child.on('close', resolve));
}
