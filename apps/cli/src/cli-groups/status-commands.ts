/**
 * Cloud deployment and service status command.
 */

import {
  GCP_PROJECT,
  GCP_REGION,
  SERVICES,
  Spinner,
  colors,
  execCommand,
  execCommandWithStatus,
  icons,
  log,
  printAgentStatus,
} from './shared.js';

export async function handleStatus(args: string[]): Promise<void> {
  const subcommand = args[0] || 'all';

  log.header(`${icons.cloud} Deployment Status`);

  if (subcommand === 'all' || subcommand === 'agent') {
    printAgentStatus();
    if (subcommand === 'agent') return;
  }

  // Check services
  if (subcommand === 'all' || subcommand === 'services') {
    console.log(`${colors.bold}Services:${colors.reset}\n`);

    for (const [name, service] of Object.entries(SERVICES)) {
      const spinner = new Spinner(`Checking ${name}...`);
      spinner.start();

      const cmd = `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.url,status.conditions[0].status)" 2>/dev/null`;
      const result = execCommand(cmd);

      if (result) {
        const [url, status] = result.split('\t');
        spinner.stop(status === 'True');
        console.log(`    URL: ${colors.dim}${url}${colors.reset}`);

        // Get latest revision
        const revCmd = `gcloud run revisions list --service=${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --limit=1 --format="value(name,status.conditions[0].status)" 2>/dev/null`;
        const revResult = execCommand(revCmd);
        if (revResult) {
          const [revName, revStatus] = revResult.split('\t');
          const statusIcon =
            revStatus === 'True'
              ? `${colors.green}●${colors.reset}`
              : `${colors.yellow}●${colors.reset}`;
          console.log(`    Revision: ${colors.dim}${revName}${colors.reset} ${statusIcon}`);
        }
      } else {
        spinner.stop(false);
        console.log(`    ${colors.dim}Not deployed or not accessible${colors.reset}`);
      }
      console.log();
    }
  }

  // Check revisions
  if (subcommand === 'all' || subcommand === 'revisions') {
    console.log(`${colors.bold}Recent Revisions:${colors.reset}\n`);

    for (const [name, service] of Object.entries(SERVICES)) {
      console.log(`  ${colors.cyan}${name}:${colors.reset}`);
      const cmd = `gcloud run revisions list --service=${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --limit=3 --format="table[no-heading](name,status.conditions[0].status,metadata.creationTimestamp)" 2>/dev/null`;
      const result = execCommand(cmd);
      if (result) {
        result.split('\n').forEach((line) => {
          const parts = line.trim().split(/\s+/);
          if (parts.length >= 2) {
            const status =
              parts[1] === 'True'
                ? `${colors.green}✓${colors.reset}`
                : `${colors.yellow}○${colors.reset}`;
            console.log(
              `    ${status} ${parts[0]} ${colors.dim}${parts.slice(2).join(' ')}${colors.reset}`
            );
          }
        });
      }
      console.log();
    }
  }

  // Check traffic
  if (subcommand === 'all' || subcommand === 'traffic') {
    console.log(`${colors.bold}Traffic Distribution:${colors.reset}\n`);

    for (const [name, service] of Object.entries(SERVICES)) {
      console.log(`  ${colors.cyan}${name}:${colors.reset}`);
      const cmd = `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.traffic)" 2>/dev/null`;
      const result = execCommand(cmd);
      if (result) {
        console.log(`    ${result.replace(/;/g, '\n    ')}`);
      } else {
        console.log(`    ${colors.dim}100% to latest${colors.reset}`);
      }
      console.log();
    }
  }

  // Quick health check
  console.log(`${colors.bold}Health Checks:${colors.reset}\n`);
  for (const [name, service] of Object.entries(SERVICES)) {
    const urlCmd = `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.url)" 2>/dev/null`;
    const url = execCommand(urlCmd);
    if (url) {
      const healthUrl = `${url}/health`;
      const spinner = new Spinner(`Checking ${name} health...`);
      spinner.start();
      const healthResult = execCommandWithStatus(
        `curl -s -o /dev/null -w "%{http_code}" "${healthUrl}" 2>/dev/null`
      );
      const isHealthy = healthResult.output === '200';
      spinner.stop(isHealthy);
      if (!isHealthy) {
        console.log(`    ${colors.dim}HTTP ${healthResult.output || 'timeout'}${colors.reset}`);
      }
    }
  }
}
