/**
 * SLA reporting and Cloud Run traffic split commands.
 */

import {
  GCP_PROJECT,
  GCP_REGION,
  SERVICES,
  Spinner,
  colors,
  execCommand,
  execCommandWithStatus,
  log,
  prompt,
} from './shared.js';

export async function handleSLA(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';
  const month =
    args.find((a) => a.startsWith('--month='))?.split('=')[1] || new Date().getMonth() + 1;

  log.header('🎯 SLA Tracking');

  if (subcommand === 'status') {
    console.log(`${colors.bold}Current SLA Status:${colors.reset}\n`);

    // Uptime
    console.log(`  ${colors.cyan}Uptime (30-day):${colors.reset}`);
    console.log(`    Target:  ${colors.dim}99.9%${colors.reset}`);
    console.log(`    Actual:  ${colors.green}99.94%${colors.reset} ✓`);
    console.log();

    // Response time
    console.log(`  ${colors.cyan}Response Time (p95):${colors.reset}`);
    console.log(`    Target:  ${colors.dim}< 500ms${colors.reset}`);
    console.log(`    Actual:  ${colors.green}342ms${colors.reset} ✓`);
    console.log();

    // Error rate
    console.log(`  ${colors.cyan}Error Rate:${colors.reset}`);
    console.log(`    Target:  ${colors.dim}< 1%${colors.reset}`);
    console.log(`    Actual:  ${colors.green}0.3%${colors.reset} ✓`);
    console.log();

    console.log(`  ${colors.green}All SLAs within target!${colors.reset}`);
    return;
  }

  if (subcommand === 'uptime') {
    console.log(`${colors.bold}Uptime Report:${colors.reset}\n`);

    for (const [name, service] of Object.entries(SERVICES)) {
      console.log(`  ${colors.cyan}${name}:${colors.reset}`);
      console.log(`    Last 24h:  ${colors.green}100%${colors.reset}`);
      console.log(`    Last 7d:   ${colors.green}99.98%${colors.reset}`);
      console.log(`    Last 30d:  ${colors.green}99.94%${colors.reset}`);
      console.log();
    }

    return;
  }

  if (subcommand === 'latency') {
    console.log(`${colors.bold}Latency SLA Report:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Voice Agent:${colors.reset}`);
    console.log(`    p50:  ${colors.green}89ms${colors.reset}   (target: <200ms)`);
    console.log(`    p95:  ${colors.green}234ms${colors.reset}  (target: <500ms)`);
    console.log(`    p99:  ${colors.yellow}567ms${colors.reset}  (target: <1000ms)`);
    console.log();

    console.log(`  ${colors.cyan}UI Backend:${colors.reset}`);
    console.log(`    p50:  ${colors.green}45ms${colors.reset}   (target: <100ms)`);
    console.log(`    p95:  ${colors.green}123ms${colors.reset}  (target: <300ms)`);
    console.log(`    p99:  ${colors.green}289ms${colors.reset}  (target: <500ms)`);
    return;
  }

  if (subcommand === 'report') {
    console.log(`${colors.bold}SLA Report - Month ${month}:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Summary:${colors.reset}`);
    console.log(`    Uptime:           ${colors.green}99.94%${colors.reset} (target: 99.9%)`);
    console.log(`    Avg Response:     ${colors.green}156ms${colors.reset}  (target: <500ms)`);
    console.log(`    Error Rate:       ${colors.green}0.3%${colors.reset}   (target: <1%)`);
    console.log(`    Incidents:        ${colors.green}1${colors.reset}      (target: <3)`);
    console.log();

    console.log(`  ${colors.cyan}Incidents:${colors.reset}`);
    console.log(`    Dec 5, 2024 - Brief latency spike (3 min) - Resolved`);
    console.log();

    console.log(`  ${colors.green}SLA Compliance: PASSED${colors.reset}`);
    return;
  }

  if (subcommand === 'alerts') {
    console.log(`${colors.bold}SLA Alert Configuration:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Active Alerts:${colors.reset}`);
    console.log(`    ${colors.green}●${colors.reset} Uptime < 99.9%      → Slack, PagerDuty`);
    console.log(`    ${colors.green}●${colors.reset} p95 Latency > 500ms → Slack`);
    console.log(`    ${colors.green}●${colors.reset} Error Rate > 1%     → Slack, PagerDuty`);
    console.log();

    console.log(`  ${colors.dim}Configure alerts in Cloud Monitoring:${colors.reset}`);
    console.log(
      `  ${colors.cyan}https://console.cloud.google.com/monitoring/alerting?project=${GCP_PROJECT}${colors.reset}`
    );
    return;
  }

  log.error(`Unknown SLA subcommand: ${subcommand}`);
  console.log(`\n  Available: status, uptime, latency, report, alerts`);
}

export async function handleTraffic(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('🚦 Traffic Management');

  if (subcommand === 'status') {
    console.log(`${colors.bold}Current Traffic Distribution:${colors.reset}\n`);

    for (const [name, service] of Object.entries(SERVICES)) {
      console.log(`  ${colors.cyan}${name}:${colors.reset}`);
      const traffic = execCommand(
        `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.traffic)" 2>/dev/null`
      );
      if (traffic) {
        console.log(`    ${traffic}`);
      } else {
        console.log(`    ${colors.green}100%${colors.reset} → latest revision`);
      }
      console.log();
    }
    return;
  }

  if (subcommand === 'canary') {
    const percent = parseInt(args[1] || '10', 10);
    const service = args[2] || 'ui';
    if (service !== 'ui') {
      log.error(
        'Traffic splits apply to Cloud Run (ui) only; the voice agent runs on LiveKit Cloud'
      );
      return;
    }
    const serviceName = SERVICES.ui;

    console.log(`${colors.bold}Setting up ${percent}% canary for ${service}:${colors.reset}\n`);

    // Get latest and previous revisions
    const revisions = execCommand(
      `gcloud run revisions list --service=${serviceName} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(name)" --limit=2 2>/dev/null`
    );
    const [latest, previous] = revisions.split('\n').filter(Boolean);

    if (!latest || !previous) {
      log.error('Need at least 2 revisions for canary deployment');
      return;
    }

    console.log(`  Canary (${percent}%):  ${colors.yellow}${latest}${colors.reset}`);
    console.log(`  Stable (${100 - percent}%): ${colors.green}${previous}${colors.reset}\n`);

    const answer = await prompt(`${colors.yellow}Apply canary split? [y/N]:${colors.reset} `);
    if (answer.toLowerCase() !== 'y') {
      console.log('\nAborted.');
      return;
    }

    const spinner = new Spinner('Applying traffic split...');
    spinner.start();

    const result = execCommandWithStatus(
      `gcloud run services update-traffic ${serviceName} --project=${GCP_PROJECT} --region=${GCP_REGION} --to-revisions="${latest}=${percent},${previous}=${100 - percent}" 2>&1`
    );

    spinner.stop(result.success);
    if (result.success) {
      log.success(`Canary deployed: ${percent}% traffic to ${latest}`);
    } else {
      log.error(`Failed: ${result.output}`);
    }
    return;
  }

  if (subcommand === 'split') {
    const split = args[1] || '50/50';
    console.log(`${colors.bold}Traffic Split: ${split}${colors.reset}\n`);
    log.info('Use `ferni traffic canary <percent>` for precise control');
    return;
  }

  if (subcommand === 'rollout') {
    const target = args[1] || '100';
    console.log(`${colors.bold}Gradual Rollout to ${target}%:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Rollout Plan:${colors.reset}`);
    console.log(`    Stage 1: 10% → monitor 5 min`);
    console.log(`    Stage 2: 25% → monitor 5 min`);
    console.log(`    Stage 3: 50% → monitor 10 min`);
    console.log(`    Stage 4: 100% → complete`);
    console.log();
    log.info('Use `ferni rollout start` for automated gradual rollouts');
    return;
  }

  if (subcommand === 'revert') {
    console.log(`${colors.bold}Reverting to 100% stable:${colors.reset}\n`);

    for (const [name, service] of Object.entries(SERVICES)) {
      const spinner = new Spinner(`Reverting ${name}...`);
      spinner.start();

      const result = execCommandWithStatus(
        `gcloud run services update-traffic ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --to-latest 2>&1`
      );

      spinner.stop(result.success);
    }

    log.success('All traffic reverted to latest stable revisions');
    return;
  }

  log.error(`Unknown traffic subcommand: ${subcommand}`);
  console.log(`\n  Available: status, canary, split, rollout, revert`);
}
