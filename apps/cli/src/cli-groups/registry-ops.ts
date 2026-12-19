/**
 * Operations, admin, calls, data, migrate, secrets, deps, self-heal, and runtime commands.
 */

import {
  handleData,
  handleIcons,
  handleSmoke,
  handleUsers,
  handleWaitlist,
} from './admin-misc-commands.js';
import { handleAI } from './ai-feature-commands.js';
import { handleDeps } from './deps-commands.js';
import { handleMigrate } from './migrate-commands.js';
import { handleOps } from './ops-commands.js';
import { handleRuntime } from './runtime-commands.js';
import { handleSecrets } from './secrets-commands.js';
import { handleCircuits, handleSelfHeal } from './self-heal-commands.js';
import { handleDiagnose } from './self-heal-diagnose.js';
import { handleAnomalies, handleRestartService } from './self-heal-restart.js';
import { type CliCommand } from './shared.js';

export const OPS_COMMANDS: Record<string, CliCommand> = {
  ops: {
    name: 'Ops',
    description: 'Operational tasks (zombies, health, semantic, cleanup)',
    icon: '🔧',
    handler: handleOps,
    subcommands: [
      'zombies',
      'diagnose',
      'health',
      'memory',
      'ttl-cleanup',
      'semantic',
      'scheduler',
      'logs',
      'dashboard',
      'metrics',
    ],
    examples: [
      'ferni ops zombies',
      'ferni ops diagnose',
      'ferni ops health',
      'ferni ops memory:deploy-scheduler',
      'ferni ops memory:scheduler-status',
      'ferni ops dashboard',
      'ferni ops metrics',
    ],
  },
  waitlist: {
    name: 'Waitlist',
    description: 'Manage user waitlist',
    icon: '📋',
    handler: handleWaitlist,
    subcommands: ['list', 'approve', 'stats', 'export'],
    examples: [
      'ferni waitlist list',
      'ferni waitlist approve user@example.com',
      'ferni waitlist stats',
    ],
  },
  users: {
    name: 'Users',
    description: 'User data management & debugging',
    icon: '👤',
    handler: handleUsers,
    subcommands: ['list', 'show', 'dump', 'cleanup', 'grant', 'find-rich', 'delete-stale'],
    examples: [
      'ferni users list',
      'ferni users show user@example.com',
      'ferni users dump <userId>',
      'ferni users cleanup --dry-run',
    ],
  },
  call: {
    name: 'Call',
    description: 'Call someone (shorthand for quick calls)',
    icon: '📞',
    script: 'apps/cli/src/commands/calls/calls.ts',
    subcommands: [],
    examples: [
      'ferni call "Jordan"',
      'ferni call +14845551234 --reason "checking in"',
      'ferni call Sam --message "Hi Sam!"',
    ],
  },
  calls: {
    name: 'Calls',
    description: 'Manage outbound phone calls',
    icon: '📞',
    script: 'apps/cli/src/commands/calls/calls.ts',
    subcommands: ['status', 'list', 'help'],
    examples: [
      'ferni calls status <callId>',
      'ferni calls list',
      'ferni call "Jordan" --reason "snowstorm check-in"',
    ],
  },
  icons: {
    name: 'Icons',
    description: 'Generate favicons & app icons',
    icon: '🎨',
    handler: handleIcons,
    subcommands: ['favicons', 'smile-gif', 'app-icons', 'all'],
    examples: ['ferni icons favicons', 'ferni icons smile-gif', 'ferni icons all'],
  },
  smoke: {
    name: 'Smoke',
    description: 'Run smoke tests against APIs',
    icon: '💨',
    handler: handleSmoke,
    subcommands: ['api', 'livekit', 'gemini', 'tools', 'all'],
    examples: ['ferni smoke api', 'ferni smoke livekit', 'ferni smoke all'],
  },
  data: {
    name: 'Data',
    description: 'Data analysis & debugging',
    icon: '📊',
    handler: handleData,
    subcommands: ['profiles', 'behaviors', 'tools', 'contacts', 'firestore-check'],
    examples: ['ferni data profiles', 'ferni data behaviors', 'ferni data tools --usage'],
  },
  migrate: {
    name: 'Migrate',
    description: 'Database schema & data migrations',
    icon: '🔄',
    handler: handleMigrate,
    subcommands: ['status', 'run', 'rollback', 'create', 'history', 'pending'],
    examples: ['ferni migrate status', 'ferni migrate run', 'ferni migrate create add-users-table'],
  },
  secrets: {
    name: 'Secrets',
    description: 'Secret rotation & management',
    icon: '🔐',
    handler: handleSecrets,
    subcommands: ['list', 'check', 'rotate', 'sync', 'audit', 'diff'],
    examples: ['ferni secrets list', 'ferni secrets check', 'ferni secrets audit'],
  },
  deps: {
    name: 'Dependencies',
    description: 'Dependency management',
    icon: '📦',
    handler: handleDeps,
    subcommands: ['audit', 'outdated', 'update', 'cleanup', 'licenses', 'tree'],
    examples: ['ferni deps audit', 'ferni deps outdated', 'ferni deps update'],
  },
  'self-heal': {
    name: 'Self-Heal',
    description: 'Self-healing system health & diagnostics',
    icon: '🏥',
    handler: handleSelfHeal,
    subcommands: ['health', 'circuits', 'restart', 'diagnose', 'anomalies'],
    examples: ['ferni self-heal health', 'ferni self-heal circuits', 'ferni self-heal restart ui'],
  },
  circuits: {
    name: 'Circuits',
    description: 'Circuit breaker status',
    icon: '⚡',
    handler: handleCircuits,
    subcommands: ['status', 'open', 'reset', 'stats'],
    examples: ['ferni circuits', 'ferni circuits open', 'ferni circuits reset yahoo-finance'],
  },
  restart: {
    name: 'Restart',
    description: 'Restart Cloud Run services',
    icon: '🔄',
    handler: handleRestartService,
    subcommands: ['ui', 'status', 'history'],
    examples: ['ferni restart ui --force', 'ferni restart history'],
  },
  diagnose: {
    name: 'Diagnose',
    description: 'AI-powered error diagnosis',
    icon: '🔬',
    handler: handleDiagnose,
    subcommands: [],
    examples: ['ferni diagnose "connection timed out"', 'ferni diagnose --file error.log'],
  },
  anomalies: {
    name: 'Anomalies',
    description: 'View detected anomalies',
    icon: '📊',
    handler: handleAnomalies,
    subcommands: ['recent', 'service', 'stats'],
    examples: ['ferni anomalies', 'ferni anomalies recent', 'ferni anomalies service livekit'],
  },
  runtime: {
    name: 'Runtime',
    description: 'Container runtime diagnostics & AI-powered tech ops',
    icon: '📦',
    handler: handleRuntime,
    subcommands: ['status', 'memory', 'sessions', 'env', 'logs', 'health', 'analyze', 'watch'],
    examples: [
      'ferni runtime status',
      'ferni runtime analyze',
      'ferni runtime watch',
      'ferni runtime watch 2',
    ],
  },
  ai: {
    name: 'AI',
    description: 'AI-powered git workflow (commits, PRs, changelog)',
    icon: '🤖',
    handler: handleAI,
    subcommands: ['commit', 'pr', 'changelog'],
    examples: ['ferni ai commit', 'ferni ai pr', 'ferni ai changelog'],
  },
};
