/**
 * Cloud cost analysis and billing command.
 */

import { GCP_PROJECT, colors, execCommand, icons, log } from './shared.js';

export async function handleCosts(args: string[]): Promise<void> {
  const subcommand = args[0] || 'summary';

  log.header(`💰 Cloud Cost Tracking`);

  if (subcommand === 'summary') {
    console.log(`${colors.bold}Cost Summary:${colors.reset}\n`);

    log.info('Fetching billing data...');
    console.log();

    // Link to billing console
    console.log(`  ${colors.cyan}Cloud Billing:${colors.reset}`);
    console.log(`    https://console.cloud.google.com/billing?project=${GCP_PROJECT}`);
    console.log();

    // Show resource estimates
    console.log(`  ${colors.cyan}Active Resources:${colors.reset}`);

    const resources = [
      {
        name: 'Cloud Run Services',
        cmd: `gcloud run services list --project=${GCP_PROJECT} --format="value(name)" 2>/dev/null | wc -l`,
      },
      { name: 'Firestore Database', estimate: 'Standard pricing' },
      { name: 'Cloud Build', estimate: 'Pay per build minute' },
      {
        name: 'Secret Manager',
        cmd: `gcloud secrets list --project=${GCP_PROJECT} --format="value(name)" 2>/dev/null | wc -l`,
      },
    ];

    for (const resource of resources) {
      if (resource.cmd) {
        const count = execCommand(resource.cmd).trim();
        console.log(`    ${icons.bullet} ${resource.name}: ${count} active`);
      } else {
        console.log(`    ${icons.bullet} ${resource.name}: ${resource.estimate}`);
      }
    }

    console.log();
    log.info('For detailed costs, visit the Cloud Billing console');
  }

  if (subcommand === 'breakdown') {
    console.log(`${colors.bold}Cost Breakdown by Service:${colors.reset}\n`);

    console.log(
      `  ${colors.dim}Note: Detailed cost breakdown requires BigQuery export setup${colors.reset}`
    );
    console.log();

    // Show services
    console.log(`  ${colors.cyan}Estimated Cost Drivers:${colors.reset}`);
    console.log(`    1. LiveKit Cloud agents (voice agent) - billed by LiveKit`);
    console.log(`    2. Cloud Run (john-bogle-ui) - Compute + Memory`);
    console.log(`    3. Firestore - Document reads/writes`);
    console.log(`    4. Cloud Build - Build minutes`);
    console.log(`    5. Egress - Network transfer`);

    console.log();
    console.log(`  ${colors.cyan}Cost Console:${colors.reset}`);
    console.log(`    https://console.cloud.google.com/billing?project=${GCP_PROJECT}`);
  }

  if (subcommand === 'forecast') {
    console.log(`${colors.bold}Cost Forecast:${colors.reset}\n`);

    log.info('Cost forecasting requires billing data export to BigQuery');
    console.log();

    console.log(`  ${colors.cyan}To enable forecasting:${colors.reset}`);
    console.log(`    1. Go to Billing > Budget & alerts`);
    console.log(`    2. Enable BigQuery export`);
    console.log(`    3. Use Cost Breakdown dashboard`);

    console.log();
    console.log(`  ${colors.cyan}Quick links:${colors.reset}`);
    console.log(
      `    Budgets: https://console.cloud.google.com/billing/budgets?project=${GCP_PROJECT}`
    );
    console.log(
      `    Reports: https://console.cloud.google.com/billing/reports?project=${GCP_PROJECT}`
    );
  }

  if (subcommand === 'alerts') {
    console.log(`${colors.bold}Budget Alerts:${colors.reset}\n`);

    log.info('Configure budget alerts in Cloud Console:');
    console.log(`\n  https://console.cloud.google.com/billing/budgets?project=${GCP_PROJECT}`);

    console.log();
    console.log(`  ${colors.cyan}Recommended alerts:${colors.reset}`);
    console.log(`    ${icons.bullet} 50% of monthly budget`);
    console.log(`    ${icons.bullet} 90% of monthly budget`);
    console.log(`    ${icons.bullet} 100% of monthly budget`);
  }

  if (subcommand === 'optimize') {
    console.log(`${colors.bold}Cost Optimization Recommendations:${colors.reset}\n`);

    console.log(`  ${colors.cyan}Cloud Run:${colors.reset}`);
    console.log(`    ${icons.bullet} Set min-instances to 0 for non-critical services`);
    console.log(`    ${icons.bullet} Use CPU allocation only during requests`);
    console.log(`    ${icons.bullet} Review memory allocation (currently set to 2Gi)`);

    console.log();
    console.log(`  ${colors.cyan}Firestore:${colors.reset}`);
    console.log(`    ${icons.bullet} Use composite indexes for complex queries`);
    console.log(`    ${icons.bullet} Batch reads/writes when possible`);
    console.log(`    ${icons.bullet} Set up TTL for temporary documents`);

    console.log();
    console.log(`  ${colors.cyan}Cloud Build:${colors.reset}`);
    console.log(`    ${icons.bullet} Use caching for faster builds`);
    console.log(`    ${icons.bullet} Consider using kaniko for container builds`);

    console.log();
    console.log(`  ${colors.cyan}General:${colors.reset}`);
    console.log(`    ${icons.bullet} Enable committed use discounts if usage is predictable`);
    console.log(`    ${icons.bullet} Set up spending limits and alerts`);
  }
}
