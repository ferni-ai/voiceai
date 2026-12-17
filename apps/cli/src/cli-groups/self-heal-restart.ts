/**
 * Service restart and anomaly detection commands.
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
  refuseAgentMutation,
} from './shared.js';

export async function handleRestartService(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header('🔄 Service Restart');

  if (subcommand === 'status') {
    console.log(`${colors.bold}Service Restart Status:${colors.reset}\n`);

    for (const [name, service] of Object.entries(SERVICES)) {
      const spinner = new Spinner(`Checking ${name}...`);
      spinner.start();

      const cmd = `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.conditions[0].status,status.latestReadyRevisionName)" 2>/dev/null`;
      const result = execCommand(cmd);

      if (result) {
        const [status, revision] = result.split('\t');
        spinner.stop(status === 'True');
        console.log(`    Revision: ${colors.dim}${revision}${colors.reset}`);
      } else {
        spinner.stop(false);
        console.log(`    ${colors.dim}Not accessible${colors.reset}`);
      }
      console.log();
    }
    return;
  }

  if (subcommand === 'history') {
    console.log(`${colors.bold}Recent Restarts:${colors.reset}\n`);
    log.info('Restart history is tracked in the backend. Check logs for details.');
    console.log(
      `\n  ${colors.cyan}gcloud logging read "resource.type=cloud_run_revision AND restart" --limit=10${colors.reset}`
    );
    return;
  }

  if (subcommand === 'agent') refuseAgentMutation();

  // Restart a specific service
  const serviceName = subcommand === 'ui' ? SERVICES.ui : null;

  if (!serviceName) {
    log.error(`Unknown service: ${subcommand}`);
    console.log(`\n  Available: ui`);
    return;
  }

  const force = args.includes('--force') || args.includes('-f');
  const reason =
    args.find((a) => a.startsWith('--reason='))?.split('=')[1] || 'Manual restart via CLI';

  console.log(`${colors.bold}Restarting ${subcommand}...${colors.reset}\n`);

  if (!force) {
    log.warn('This will trigger a rolling restart (new revision deployment)');
    console.log(`\n  Service: ${colors.cyan}${serviceName}${colors.reset}`);
    console.log(`  Reason:  ${colors.dim}${reason}${colors.reset}`);
    console.log(`\n  Add ${colors.cyan}--force${colors.reset} to skip confirmation`);

    const answer = await prompt(`\n${colors.yellow}Continue? [y/N]:${colors.reset} `);
    if (answer.toLowerCase() !== 'y') {
      console.log('\nAborted.');
      return;
    }
  }

  const spinner = new Spinner('Triggering restart...');
  spinner.start();

  // Add an annotation to force new revision
  const timestamp = Date.now();
  const cmd = `gcloud run services update ${serviceName} \
    --project=${GCP_PROJECT} \
    --region=${GCP_REGION} \
    --update-annotations="run.googleapis.com/restart-timestamp=${timestamp}" \
    --format="value(status.latestCreatedRevisionName)" 2>&1`;

  const result = execCommandWithStatus(cmd);

  if (result.success && result.output) {
    spinner.stop(true);
    console.log(`\n  New revision: ${colors.green}${result.output.trim()}${colors.reset}`);
    log.success(`Service ${subcommand} restart triggered`);

    // Wait for revision to be ready
    const waitSpinner = new Spinner('Waiting for revision to be ready...');
    waitSpinner.start();

    // Poll for ready status (max 2 minutes)
    let ready = false;
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const statusCmd = `gcloud run services describe ${serviceName} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.conditions[0].status)" 2>/dev/null`;
      const statusResult = execCommand(statusCmd);
      if (statusResult === 'True') {
        ready = true;
        break;
      }
    }

    waitSpinner.stop(ready);
    if (ready) {
      log.success('Service is ready');
    } else {
      log.warn('Service may still be starting. Check with: ferni status');
    }
  } else {
    spinner.stop(false);
    log.error('Restart failed');
    console.log(`\n  ${colors.dim}${result.output}${colors.reset}`);
  }
}

export async function handleAnomalies(args: string[]): Promise<void> {
  const subcommand = args[0] || 'recent';

  console.log(`${colors.bold}Anomaly Detection:${colors.reset}\n`);

  // Try to reach the health endpoint
  const serviceUrl = process.env.FERNI_SERVICE_URL || 'https://app.ferni.ai';

  if (subcommand === 'recent') {
    console.log(`  ${colors.dim}Anomaly history is stored in the backend.${colors.reset}`);
    console.log(`\n  ${colors.bold}To view anomalies:${colors.reset}`);
    console.log(
      `    1. Check Cloud Monitoring: ${colors.cyan}https://console.cloud.google.com/monitoring${colors.reset}`
    );
    console.log(
      `    2. Check logs: ${colors.cyan}ferni logs agent | grep -i anomaly${colors.reset}`
    );
    console.log(`    3. Check circuits: ${colors.cyan}ferni circuits open${colors.reset}`);
  }

  if (subcommand === 'service') {
    const serviceName = args[1];
    if (!serviceName) {
      log.error('Please specify a service name');
      console.log(`\n  Usage: ${colors.cyan}ferni anomalies service <name>${colors.reset}`);
      console.log(`  Example: ${colors.cyan}ferni anomalies service livekit${colors.reset}`);
      return;
    }

    console.log(`  ${colors.bold}Anomalies for ${serviceName}:${colors.reset}`);
    console.log(`\n  Check logs with:`);
    console.log(
      `    ${colors.cyan}gcloud logging read "jsonPayload.service=\\"${serviceName}\\" AND jsonPayload.type=\\"anomaly\\"" --limit=20${colors.reset}`
    );
  }

  if (subcommand === 'stats') {
    console.log(`  ${colors.bold}Anomaly Statistics:${colors.reset}`);
    console.log(`\n  ${colors.dim}Statistics are tracked in Cloud Monitoring.${colors.reset}`);
    console.log(`\n  View dashboard:`);
    console.log(
      `    ${colors.cyan}https://console.cloud.google.com/monitoring/dashboards?project=${GCP_PROJECT}${colors.reset}`
    );
  }

  console.log();
}
