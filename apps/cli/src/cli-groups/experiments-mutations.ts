/**
 * Experiment mutation subcommands (create, start, pause, resume, complete, promote, delete).
 */

import { colors, log, Spinner } from './shared.js';

async function postExperimentAction(
  apiBase: string,
  expId: string,
  action: string,
  label: string,
  pastTense: string,
  body?: Record<string, unknown>
): Promise<void> {
  const spinner = new Spinner(`${label} ${expId}...`);
  spinner.start();

  const init: RequestInit = { method: 'POST' };
  if (body) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${apiBase}/${expId}/${action}`, init);
  spinner.stop(response.ok);

  if (!response.ok) {
    const error = (await response.json()) as { error?: string };
    log.error(error.error || response.statusText);
    return;
  }

  log.success(`Experiment ${expId} ${pastTense}`);
}

/** Handle experiment mutation subcommands. Returns true if subcommand was handled. */
export async function handleExperimentMutation(
  subcommand: string,
  args: string[],
  apiBase: string
): Promise<boolean> {
  if (subcommand === 'create') {
    console.log(`${colors.bold}Create New Experiment:${colors.reset}\n`);
    console.log(`  ${colors.cyan}Usage:${colors.reset}`);
    console.log(`    ferni experiments create -i <id> -n <name> -t <type> [-v <variants>]`);
    console.log();
    console.log(`  ${colors.cyan}Options:${colors.reset}`);
    console.log(`    -i, --id <id>        Experiment ID (required)`);
    console.log(`    -n, --name <name>    Experiment name (required)`);
    console.log(`    -t, --type <type>    Type: ab, bandit, or rollout (required)`);
    console.log(
      `    -v, --variants       Comma-separated variant names (default: control,treatment)`
    );
    console.log(`    --auto-promote       Enable auto-promotion when winner detected`);
    console.log(`    --dry-run            Preview without creating`);
    console.log();
    console.log(`  ${colors.cyan}Example:${colors.reset}`);
    console.log(`    ferni experiments create -i voice-speed-v1 -n "Voice Speed Test" -t ab`);
    console.log();
    console.log(
      `  ${colors.dim}For full CLI support, use the Commander-based command:${colors.reset}`
    );
    console.log(
      `    ${colors.cyan}npx ts-node apps/cli/src/commands/experiments/experiments.ts create --help${colors.reset}`
    );
    return true;
  }

  if (subcommand === 'start') {
    const expId = args[1];
    if (!expId) {
      log.error('Experiment ID required');
      return true;
    }
    await postExperimentAction(apiBase, expId, 'start', 'Starting', 'started');
    return true;
  }

  if (subcommand === 'pause' || subcommand === 'stop') {
    const expId = args[1];
    if (!expId) {
      log.error('Experiment ID required');
      return true;
    }
    await postExperimentAction(apiBase, expId, 'pause', 'Pausing', 'paused', {
      reason: 'Paused via CLI',
    });
    return true;
  }

  if (subcommand === 'resume') {
    const expId = args[1];
    if (!expId) {
      log.error('Experiment ID required');
      return true;
    }
    await postExperimentAction(apiBase, expId, 'resume', 'Resuming', 'resumed');
    return true;
  }

  if (subcommand === 'complete' || subcommand === 'winner') {
    const expId = args[1];
    const winner = args[2];
    if (!expId) {
      log.error('Experiment ID required');
      return true;
    }
    await postExperimentAction(apiBase, expId, 'complete', 'Completing', 'completed', { winner });
    if (winner) {
      console.log(`  ${colors.green}Winner: ${winner}${colors.reset}`);
    }
    return true;
  }

  if (subcommand === 'promote') {
    const expId = args[1];
    if (!expId) {
      log.error('Experiment ID required');
      return true;
    }

    const spinner = new Spinner(`Checking promotion for ${expId}...`);
    spinner.start();
    const response = await fetch(`${apiBase}/${expId}/promote`, { method: 'POST' });
    spinner.stop(response.ok);

    if (!response.ok) {
      const error = (await response.json()) as { error?: string };
      log.error(error.error || response.statusText);
      return true;
    }

    const data = (await response.json()) as {
      success: boolean;
      promotion: { winner?: string; reason?: string; blockingIssues?: string[] };
    };
    if (data.success) {
      log.success(`Winner promoted: ${data.promotion.winner}`);
    } else {
      console.log(`${colors.yellow}Not ready to promote${colors.reset}`);
      if (data.promotion.reason) {
        console.log(`  ${colors.dim}Reason: ${data.promotion.reason}${colors.reset}`);
      }
      if (data.promotion.blockingIssues && data.promotion.blockingIssues.length > 0) {
        console.log(`  ${colors.dim}Blocking issues:${colors.reset}`);
        for (const issue of data.promotion.blockingIssues) {
          console.log(`    - ${issue}`);
        }
      }
    }
    return true;
  }

  if (subcommand === 'delete') {
    const expId = args[1];
    const force = args.includes('--force') || args.includes('-f');
    if (!expId) {
      log.error('Experiment ID required');
      return true;
    }

    if (!force) {
      console.log(
        `${colors.yellow}This will permanently delete experiment: ${expId}${colors.reset}`
      );
      console.log(`${colors.dim}Use --force to skip this confirmation.${colors.reset}`);
      return true;
    }

    const spinner = new Spinner(`Deleting ${expId}...`);
    spinner.start();
    const response = await fetch(`${apiBase}/${expId}`, { method: 'DELETE' });
    spinner.stop(response.ok);

    if (!response.ok) {
      const error = (await response.json()) as { error?: string };
      log.error(error.error || response.statusText);
      return true;
    }

    log.success(`Experiment ${expId} deleted`);
    return true;
  }

  return false;
}
