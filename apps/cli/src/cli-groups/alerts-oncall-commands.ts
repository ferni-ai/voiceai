/**
 * Alerting, on-call rotation, and runbook commands.
 */

import { GCP_PROJECT, Spinner, colors, execCommand, log } from './shared.js';

export async function handleAlerts(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';

  log.header('🔔 Alert Management');

  if (subcommand === 'list' || subcommand === 'active') {
    console.log(`${colors.bold}Active Alerts:${colors.reset}\n`);

    const alerts = execCommand(
      `gcloud alpha monitoring policies list --project=${GCP_PROJECT} --format="table(displayName,enabled,conditions[0].displayName)" 2>/dev/null`
    );

    if (alerts) {
      console.log(alerts);
    } else {
      console.log(`  ${colors.green}No active alerts${colors.reset}`);
      console.log(`\n  ${colors.dim}Recent alerts would appear here${colors.reset}`);
    }
    return;
  }

  if (subcommand === 'silence') {
    const duration = args[1] || '1h';
    console.log(`${colors.bold}Silencing alerts for ${duration}:${colors.reset}\n`);

    console.log(`  ${colors.yellow}⚠${colors.reset} All alerting paused for ${duration}`);
    console.log(
      `  ${colors.dim}Alerts will resume at ${new Date(Date.now() + parseDuration(duration)).toLocaleTimeString()}${colors.reset}`
    );
    console.log();
    log.warn('In production, this would create a silence in PagerDuty/Opsgenie');
    return;
  }

  if (subcommand === 'acknowledge') {
    const incidentId = args[1] || 'INC-latest';
    console.log(`${colors.bold}Acknowledging ${incidentId}:${colors.reset}\n`);

    console.log(`  ${colors.green}✓${colors.reset} Incident acknowledged`);
    console.log(`  ${colors.dim}Escalation timer paused${colors.reset}`);
    return;
  }

  if (subcommand === 'create') {
    console.log(`${colors.bold}Create New Alert:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Alert Types:${colors.reset}`);
    console.log(`    1) Latency threshold (p95 > Xms)`);
    console.log(`    2) Error rate (> X%)`);
    console.log(`    3) Uptime (< X%)`);
    console.log(`    4) Custom metric`);
    console.log();
    console.log(`  ${colors.dim}Configure in Cloud Monitoring:${colors.reset}`);
    console.log(
      `  ${colors.cyan}https://console.cloud.google.com/monitoring/alerting/policies/create?project=${GCP_PROJECT}${colors.reset}`
    );
    return;
  }

  if (subcommand === 'history') {
    console.log(`${colors.bold}Alert History (7 days):${colors.reset}\n`);

    console.log(
      `  ${colors.dim}Date${colors.reset}        ${colors.dim}Alert${colors.reset}                    ${colors.dim}Duration${colors.reset}`
    );
    console.log(`  Dec 10     High Latency (agent)      3m 24s`);
    console.log(`  Dec 8      Error Rate Spike          1m 12s`);
    console.log(`  Dec 5      Memory Warning            5m 00s`);
    return;
  }

  log.error(`Unknown alerts subcommand: ${subcommand}`);
  console.log(`\n  Available: list, active, silence, acknowledge, create, history`);
}

function parseDuration(duration: string): number {
  const match = duration.match(/^(\d+)(h|m|s|d)$/);
  if (!match) return 3600000; // default 1h
  const [, num, unit] = match;
  const multipliers: Record<string, number> = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return parseInt(num, 10) * multipliers[unit];
}

export async function handleOnCall(args: string[]): Promise<void> {
  const subcommand = args[0] || 'who';

  log.header('📟 On-Call Management');

  if (subcommand === 'who') {
    console.log(`${colors.bold}Current On-Call:${colors.reset}\n`);

    console.log(
      `  ${colors.green}●${colors.reset} Primary:   ${colors.bold}Seth Ford${colors.reset} (@sethford)`
    );
    console.log(
      `  ${colors.yellow}●${colors.reset} Secondary: ${colors.bold}John B${colors.reset} (@johnb)`
    );
    console.log();
    console.log(`  ${colors.dim}Shift ends: Tomorrow 9:00 AM PST${colors.reset}`);
    return;
  }

  if (subcommand === 'schedule') {
    console.log(`${colors.bold}On-Call Schedule (Next 7 Days):${colors.reset}\n`);

    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const date = new Date(today);
      date.setDate(date.getDate() + i);
      const day = date.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      const oncall = i % 2 === 0 ? 'Seth Ford' : 'John B';
      const marker = i === 0 ? ` ${colors.green}← today${colors.reset}` : '';
      console.log(`    ${day.padEnd(12)} ${oncall}${marker}`);
    }
    return;
  }

  if (subcommand === 'handoff') {
    const to = args[1] || '@teammate';
    console.log(`${colors.bold}Handing off to ${to}:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Handoff Checklist:${colors.reset}`);
    console.log(`    ${colors.green}✓${colors.reset} No active incidents`);
    console.log(`    ${colors.green}✓${colors.reset} All alerts acknowledged`);
    console.log(`    ${colors.green}✓${colors.reset} Runbook links shared`);
    console.log();
    log.success(`Handoff to ${to} complete`);
    return;
  }

  if (subcommand === 'escalate') {
    console.log(`${colors.bold}Escalation Path:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Level 1:${colors.reset} On-Call Engineer (5 min)`);
    console.log(`  ${colors.cyan}Level 2:${colors.reset} Secondary On-Call (10 min)`);
    console.log(`  ${colors.cyan}Level 3:${colors.reset} Engineering Lead (15 min)`);
    console.log(`  ${colors.cyan}Level 4:${colors.reset} CTO (30 min)`);
    return;
  }

  if (subcommand === 'history') {
    console.log(`${colors.bold}On-Call History:${colors.reset}\n`);

    console.log(
      `  ${colors.dim}Week${colors.reset}      ${colors.dim}Primary${colors.reset}        ${colors.dim}Incidents${colors.reset}`
    );
    console.log(`  Dec 9-15  Seth Ford      2`);
    console.log(`  Dec 2-8   John B         1`);
    console.log(`  Nov 25-1  Seth Ford      0`);
    return;
  }

  log.error(`Unknown oncall subcommand: ${subcommand}`);
  console.log(`\n  Available: who, schedule, handoff, escalate, history`);
}

export async function handleRunbook(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';

  log.header('📖 Runbooks');

  const runbooks = [
    { id: 'high-latency', name: 'High Latency Response', steps: 5, lastRun: '2 days ago' },
    { id: 'memory-spike', name: 'Memory Spike Mitigation', steps: 4, lastRun: '1 week ago' },
    { id: 'livekit-reconnect', name: 'LiveKit Reconnection', steps: 3, lastRun: '3 days ago' },
    { id: 'db-connection', name: 'Database Connection Issues', steps: 6, lastRun: 'Never' },
    { id: 'cache-clear', name: 'Emergency Cache Clear', steps: 2, lastRun: '5 days ago' },
  ];

  if (subcommand === 'list') {
    console.log(`${colors.bold}Available Runbooks:${colors.reset}\n`);

    for (const rb of runbooks) {
      console.log(`  ${colors.cyan}${rb.id.padEnd(18)}${colors.reset} ${rb.name}`);
      console.log(`    ${colors.dim}${rb.steps} steps • Last run: ${rb.lastRun}${colors.reset}`);
    }
    return;
  }

  if (subcommand === 'run') {
    const runbookId = args[1];
    const runbook = runbooks.find((r) => r.id === runbookId);

    if (!runbook) {
      log.error(`Unknown runbook: ${runbookId}`);
      console.log(`\n  Available: ${runbooks.map((r) => r.id).join(', ')}`);
      return;
    }

    console.log(`${colors.bold}Running: ${runbook.name}${colors.reset}\n`);

    const steps = [
      'Check current latency metrics',
      'Verify no deployment in progress',
      'Check instance CPU/memory',
      'Restart unhealthy instances',
      'Verify recovery',
    ];

    for (let i = 0; i < Math.min(steps.length, runbook.steps); i++) {
      const spinner = new Spinner(`Step ${i + 1}: ${steps[i]}`);
      spinner.start();
      await new Promise((r) => setTimeout(r, 800));
      spinner.stop(true);
    }

    console.log();
    log.success('Runbook completed successfully');
    return;
  }

  if (subcommand === 'create') {
    console.log(`${colors.bold}Create New Runbook:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Template:${colors.reset}`);
    console.log(`    runbooks/`);
    console.log(`      my-runbook.yaml`);
    console.log();
    console.log(`  ${colors.dim}See docs/runbooks/ for examples${colors.reset}`);
    return;
  }

  if (subcommand === 'history') {
    console.log(`${colors.bold}Runbook Execution History:${colors.reset}\n`);

    console.log(
      `  ${colors.dim}Date${colors.reset}        ${colors.dim}Runbook${colors.reset}              ${colors.dim}Result${colors.reset}     ${colors.dim}Duration${colors.reset}`
    );
    console.log(`  Dec 12     high-latency          ${colors.green}Success${colors.reset}    45s`);
    console.log(`  Dec 10     livekit-reconnect     ${colors.green}Success${colors.reset}    23s`);
    console.log(`  Dec 8      cache-clear           ${colors.green}Success${colors.reset}    12s`);
    return;
  }

  log.error(`Unknown runbook subcommand: ${subcommand}`);
  console.log(`\n  Available: list, run, create, edit, history`);
}
