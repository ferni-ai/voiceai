#!/usr/bin/env npx tsx
/**
 * FERNI - Unified CLI
 *
 * One command to rule them all. Routes to all other CLIs.
 *
 * Usage:
 *   ferni                          # Interactive mode
 *   ferni test quick               # Run quick tests
 *   ferni setup local              # Setup local dev
 *   ferni agents list              # List AI agents
 *   ferni logs agent               # View agent logs
 *   ferni status                   # Deployment status
 *   ferni doctor                   # System diagnostics
 *   ferni db migrate               # Database operations
 *   ferni env diff                 # Compare environments
 *
 * Or via npm:
 *   npm run ferni status
 */

import { COMMANDS } from './cli-groups/command-registry.js';
import { printHelp } from './cli-groups/help.js';
import { interactiveMode } from './cli-groups/interactive.js';
import { handleSelfHeal } from './cli-groups/self-heal-commands.js';
import { colors, log, runCommand } from './cli-groups/shared.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  // No args = interactive mode
  if (args.length === 0) {
    await interactiveMode();
    return;
  }

  // Help
  if (args.includes('--help') || args.includes('-h') || args[0] === 'help') {
    printHelp();
    return;
  }

  // Version
  if (args.includes('--version') || args.includes('-v')) {
    console.log('ferni v2.0.0');
    return;
  }

  // Health check (alias for self-heal health)
  if (args[0] === 'health') {
    await handleSelfHeal(['health', ...args.slice(1)]);
    return;
  }

  // Find command
  const cmdKey = args[0];
  const cmd = COMMANDS[cmdKey];

  if (!cmd) {
    log.error(`Unknown command: ${cmdKey}`);
    console.log(`\nRun ${colors.cyan}ferni --help${colors.reset} to see available commands.\n`);
    process.exit(1);
  }

  // Run handler or script
  if (cmd.handler) {
    await cmd.handler(args.slice(1));
  } else if (cmd.script) {
    runCommand(cmd.script, args.slice(1));
  }
}

main().catch((error) => {
  log.error(`Failed: ${error.message}`);
  process.exit(1);
});
