/**
 * A/B experiments listing, inspection, health checks, and subcommand dispatch.
 */

import { handleExperimentMutation } from './experiments-mutations.js';
import { colors, log } from './shared.js';

const API_BASE = 'http://localhost:3002/api/experiments';

function getStatusIcon(status: string): string {
  switch (status) {
    case 'running':
      return `${colors.green}●${colors.reset}`;
    case 'paused':
      return `${colors.yellow}●${colors.reset}`;
    case 'completed':
      return `${colors.dim}●${colors.reset}`;
    case 'promoted':
      return `${colors.green}✓${colors.reset}`;
    case 'rolled_back':
      return `${colors.red}✗${colors.reset}`;
    default:
      return `${colors.dim}○${colors.reset}`;
  }
}

function getTypeIcon(type: string): string {
  switch (type) {
    case 'ab':
      return `${colors.blue}[A/B]${colors.reset}`;
    case 'bandit':
      return `${colors.magenta}[MAB]${colors.reset}`;
    case 'rollout':
      return `${colors.cyan}[ROL]${colors.reset}`;
    default:
      return `${colors.dim}[???]${colors.reset}`;
  }
}

async function listExperiments(): Promise<void> {
  const response = await fetch(API_BASE);
  if (!response.ok) {
    log.error(`API error: ${response.statusText}`);
    return;
  }
  const data = (await response.json()) as {
    experiments: Array<{
      id: string;
      name: string;
      type: string;
      status: string;
      variants: number;
      winner?: string;
    }>;
    count: number;
  };

  if (data.experiments.length === 0) {
    console.log(`${colors.yellow}No experiments found.${colors.reset}`);
    console.log(
      `\n  Create one with: ${colors.cyan}ferni experiments create --help${colors.reset}`
    );
    return;
  }

  console.log(`${colors.bold}Active Experiments:${colors.reset}\n`);
  for (const exp of data.experiments) {
    console.log(
      `  ${getStatusIcon(exp.status)} ${colors.cyan}${exp.id}${colors.reset} ${getTypeIcon(exp.type)} ${exp.name}`
    );
    console.log(`    ${colors.dim}${exp.variants} variants${colors.reset}`);
    if (exp.winner) console.log(`    ${colors.green}Winner: ${exp.winner}${colors.reset}`);
  }
  console.log(`\n${colors.dim}Total: ${data.count} experiments${colors.reset}`);
}

async function showSummary(): Promise<void> {
  const response = await fetch(`${API_BASE}/summary`);
  if (!response.ok) {
    log.error(`API error: ${response.statusText}`);
    return;
  }
  const data = (await response.json()) as {
    total: number;
    running: number;
    paused: number;
    completed: number;
    byType: { ab: number; bandit: number; rollout: number };
  };

  console.log(`${colors.bold}Experiment Summary:${colors.reset}\n`);
  console.log(`  Total:     ${colors.cyan}${data.total}${colors.reset}`);
  console.log(`  Running:   ${colors.green}${data.running}${colors.reset}`);
  console.log(`  Paused:    ${colors.yellow}${data.paused}${colors.reset}`);
  console.log(`  Completed: ${colors.dim}${data.completed}${colors.reset}`);
  console.log();
  console.log(`  A/B Tests: ${data.byType.ab}`);
  console.log(`  Bandits:   ${data.byType.bandit}`);
  console.log(`  Rollouts:  ${data.byType.rollout}`);
}

async function showExperiment(expId: string | undefined): Promise<void> {
  if (!expId) {
    log.error('Experiment ID required');
    console.log(`\n  Usage: ${colors.cyan}ferni experiments show <experiment-id>${colors.reset}`);
    return;
  }

  const response = await fetch(`${API_BASE}/${expId}`);
  if (!response.ok) {
    log.error(`Experiment not found: ${expId}`);
    return;
  }
  const data = (await response.json()) as {
    experiment: {
      config: {
        id: string;
        name: string;
        type: string;
        primaryMetric: string;
        autoPromote: boolean;
        autoRollback: boolean;
        variants: Array<{ id: string; name: string; trafficPercent: number }>;
      };
      status: string;
      createdAt: string;
      startedAt?: string;
      winner?: string;
    };
  };

  const exp = data.experiment;
  console.log(`${colors.bold}${exp.config.name}${colors.reset}\n`);
  console.log(`  ID:          ${colors.cyan}${exp.config.id}${colors.reset}`);
  console.log(`  Type:        ${getTypeIcon(exp.config.type)} ${exp.config.type}`);
  console.log(`  Status:      ${getStatusIcon(exp.status)} ${exp.status}`);
  console.log(`  Created:     ${new Date(exp.createdAt).toLocaleString()}`);
  if (exp.startedAt) console.log(`  Started:     ${new Date(exp.startedAt).toLocaleString()}`);
  if (exp.winner) console.log(`  ${colors.green}Winner: ${exp.winner}${colors.reset}`);
  console.log(`\n${colors.bold}Variants:${colors.reset}`);
  for (const v of exp.config.variants) {
    console.log(`  - ${v.name} (${v.trafficPercent}%)`);
  }
  console.log(`\n  Primary Metric: ${exp.config.primaryMetric}`);
  console.log(`  Auto-Promote:   ${exp.config.autoPromote ? 'Yes' : 'No'}`);
  console.log(`  Auto-Rollback:  ${exp.config.autoRollback ? 'Yes' : 'No'}`);
}

async function showHealth(expId: string | undefined): Promise<void> {
  if (!expId) {
    log.error('Experiment ID required');
    return;
  }

  const response = await fetch(`${API_BASE}/${expId}/health`);
  if (!response.ok) {
    log.error(`Experiment not found: ${expId}`);
    return;
  }
  const data = (await response.json()) as {
    health: {
      status: string;
      lastCheck: string;
      recommendations: string[];
    };
  };

  const health = data.health;
  const statusColor =
    health.status === 'healthy'
      ? colors.green
      : health.status === 'warning'
        ? colors.yellow
        : colors.red;

  console.log(`${colors.bold}Health: ${expId}${colors.reset}\n`);
  console.log(`  Status:     ${statusColor}${health.status.toUpperCase()}${colors.reset}`);
  console.log(`  Last Check: ${new Date(health.lastCheck).toLocaleString()}`);

  if (health.recommendations.length > 0) {
    console.log(`\n${colors.bold}Recommendations:${colors.reset}`);
    for (const rec of health.recommendations) {
      console.log(`  • ${rec}`);
    }
  }
}

export async function handleExperiments(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';
  log.header('🧬 A/B Experiments');

  try {
    if (subcommand === 'list') return await listExperiments();
    if (subcommand === 'status' || subcommand === 'summary') return await showSummary();
    if (subcommand === 'show' || subcommand === 'results') return await showExperiment(args[1]);
    if (subcommand === 'health') return await showHealth(args[1]);

    const handled = await handleExperimentMutation(subcommand, args, API_BASE);
    if (handled) return;

    log.error(`Unknown experiments subcommand: ${subcommand}`);
    console.log(
      `\n  Available: list, status, show, health, create, start, pause, resume, complete, promote, delete`
    );
  } catch {
    log.error('Failed to connect to API. Is the UI server running?');
    console.log(`${colors.dim}Run: pnpm ui-server${colors.reset}`);
  }
}
