/**
 * Categorized CLI help output.
 */

import { COMMANDS } from './command-registry.js';
import { colors } from './shared.js';

export function printHelp(): void {
  console.log(`
${colors.bold}${colors.green}FERNI${colors.reset} - Unified CLI for Ferni AI (v2.0)

${colors.bold}Usage:${colors.reset}
  ferni                            Interactive mode
  ferni <command> [subcommand]     Run a specific command
  ferni --help                     Show this help

${colors.bold}Commands:${colors.reset}
`);

  // Group by category - "Your Team" (CEO features) first, platform ops grouped
  const categories = {
    '👥 Your Team (Personal)': ['team'],
    '🏗️ Platform Operations': [
      'platform',
      'deploy',
      'status',
      'logs',
      'rollback',
      'metrics',
      'alerts',
      'traffic',
      'oncall',
      'experiments',
    ],
    Development: [
      'dev',
      'build',
      'test',
      'setup',
      'quality',
      'pr',
      'release',
      'migrate',
      'deps',
      'auth',
      'icons',
    ],
    'Agents & Quality': [
      'agents',
      'personas',
      'tools',
      'voices',
      'voice',
      'code',
      'validate',
      'generate',
      'rollout',
      'audit',
      'tokens',
      'design',
      'smoke',
    ],
    Infrastructure: [
      'doctor',
      'db',
      'env',
      'jobs',
      'costs',
      'debug',
      'integrations',
      'secrets',
      'ops',
      'users',
      'data',
      'waitlist',
      'sessions',
      'sla',
      'runbook',
      'backup',
      'runtime',
      'calls',
    ],
    'Self-Healing': ['self-heal', 'circuits', 'restart', 'diagnose', 'anomalies'],
    'AI Automation': ['ai', 'review', 'copy', 'test-gen', 'docs', 'perf', 'security', 'onboard'],
    'Chaos & Testing': ['chaos'],
    'Developer Experience': ['init', 'context', 'tunnel', 'replay', 'cache', 'notify'],
    'Advanced Automation': [
      'release-auto',
      'deps-ai',
      'incident',
      'refactor',
      'translate',
      'flags',
      'costs-ai',
      'api',
    ],
  };

  for (const [category, keys] of Object.entries(categories)) {
    console.log(`  ${colors.bold}${category}${colors.reset}`);
    for (const key of keys) {
      const cmd = COMMANDS[key];
      if (cmd) {
        console.log(
          `    ${colors.green}${key.padEnd(12)}${colors.reset} ${cmd.icon} ${cmd.description}`
        );
        if (cmd.subcommands) {
          console.log(
            `    ${colors.dim}             → ${cmd.subcommands.join(', ')}${colors.reset}`
          );
        }
      }
    }
    console.log();
  }

  console.log(`${colors.bold}Examples - Your Team (Personal):${colors.reset}
  ferni                          # Start interactive mode
  ferni team                     # Meet your AI leadership team
  ferni team maya                # Learn about Maya (Wellness Coach)

${colors.bold}Examples - Platform Operations:${colors.reset}
  ferni platform                 # Platform operations hub
  ferni platform logs agent      # Stream agent logs
  ferni platform status          # Check all services
  ferni status                   # Check status (also works directly)
  ferni doctor                   # Run diagnostics

${colors.bold}Tips:${colors.reset}
  ${colors.dim}•${colors.reset} Run ${colors.cyan}ferni${colors.reset} without arguments for interactive mode
  ${colors.dim}•${colors.reset} Use ${colors.cyan}ferni team${colors.reset} to see your AI leadership team
  ${colors.dim}•${colors.reset} Platform ops can use ${colors.cyan}ferni platform${colors.reset} hub or work directly
  ${colors.dim}•${colors.reset} Use ${colors.cyan}--tail${colors.reset} with logs for live streaming
`);
}
