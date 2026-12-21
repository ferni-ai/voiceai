/**
 * Interactive menu mode for the Ferni CLI.
 */

import { checkAgent, checkUIServer, startAgent, startUIServer } from './code-commands.js';
import { COMMANDS } from './command-registry.js';
import { colors, icons, log, prompt, runCommand } from './shared.js';

export async function interactiveMode(): Promise<void> {
  console.log(`
${colors.cyan}╔══════════════════════════════════════════════════════════════╗${colors.reset}
${colors.cyan}║${colors.reset}  ${colors.bold}${colors.green}FERNI${colors.reset} - Your AI Development Assistant                    ${colors.cyan}║${colors.reset}
${colors.cyan}╚══════════════════════════════════════════════════════════════╝${colors.reset}
`);

  // Auto-start essential services
  console.log(`${colors.dim}Checking services...${colors.reset}`);

  const tokenStatus = await checkUIServer();
  if (tokenStatus.running) {
    console.log(`  ${colors.green}${icons.success}${colors.reset} UI server (port 3002)`);
  } else {
    try {
      await startUIServer();
    } catch (err) {
      console.log(
        `  ${colors.yellow}${icons.warning}${colors.reset} UI server: ${colors.dim}not started${colors.reset}`
      );
    }
  }

  const agentStatus = await checkAgent();
  if (agentStatus.running) {
    console.log(`  ${colors.green}${icons.success}${colors.reset} Voice agent (port 8081)`);
  } else {
    try {
      await startAgent();
    } catch (err) {
      console.log(
        `  ${colors.yellow}${icons.warning}${colors.reset} Voice agent: ${colors.dim}not started${colors.reset}`
      );
    }
  }

  console.log(`
${colors.bold}What would you like to do?${colors.reset}

`);

  const commandList = Object.entries(COMMANDS);

  // Group commands by category - "Your Team" (personal/CEO) first, then platform ops
  const yourTeamCommands = ['team'];
  const platformOpsCommands = [
    'platform',
    'deploy',
    'status',
    'logs',
    'rollback',
    'metrics',
    'alerts',
    'traffic',
    'experiments',
  ];
  const devCommands = [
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
  ];
  const agentCommands = ['agents', 'personas', 'tools', 'voices', 'validate', 'audit', 'tokens'];
  const infraCommands = ['doctor', 'db', 'env', 'secrets', 'ops', 'oncall'];
  const selfHealCommands = ['self-heal', 'circuits', 'restart', 'diagnose'];

  // Display "Your Team" section first - the CEO experience
  console.log(`  ${colors.bold}${colors.green}👥 Your Team (Personal)${colors.reset}`);
  let index = 1;
  const indexMap: Record<number, string> = {};

  for (const key of yourTeamCommands) {
    const cmd = COMMANDS[key];
    if (cmd) {
      console.log(
        `    ${colors.green}${index.toString().padStart(2)}${colors.reset}) ${cmd.icon} ${colors.bold}${cmd.name}${colors.reset} - ${cmd.description}`
      );
      indexMap[index] = key;
      index++;
    }
  }

  console.log(`\n  ${colors.bold}${colors.cyan}🏗️ Platform Operations${colors.reset}`);
  for (const key of platformOpsCommands) {
    const cmd = COMMANDS[key];
    if (cmd) {
      console.log(
        `    ${colors.green}${index.toString().padStart(2)}${colors.reset}) ${cmd.icon} ${colors.bold}${cmd.name}${colors.reset} - ${cmd.description}`
      );
      indexMap[index] = key;
      index++;
    }
  }

  console.log(`\n  ${colors.bold}${colors.blue}Development${colors.reset}`);
  for (const key of devCommands) {
    const cmd = COMMANDS[key];
    if (cmd) {
      console.log(
        `    ${colors.green}${index.toString().padStart(2)}${colors.reset}) ${cmd.icon} ${colors.bold}${cmd.name}${colors.reset} - ${cmd.description}`
      );
      indexMap[index] = key;
      index++;
    }
  }

  console.log(`\n  ${colors.bold}${colors.magenta}Agents & Quality${colors.reset}`);
  for (const key of agentCommands) {
    const cmd = COMMANDS[key];
    if (cmd) {
      console.log(
        `    ${colors.green}${index.toString().padStart(2)}${colors.reset}) ${cmd.icon} ${colors.bold}${cmd.name}${colors.reset} - ${cmd.description}`
      );
      indexMap[index] = key;
      index++;
    }
  }

  console.log(`\n  ${colors.bold}${colors.yellow}Infrastructure${colors.reset}`);
  for (const key of infraCommands) {
    const cmd = COMMANDS[key];
    if (cmd) {
      console.log(
        `    ${colors.green}${index.toString().padStart(2)}${colors.reset}) ${cmd.icon} ${colors.bold}${cmd.name}${colors.reset} - ${cmd.description}`
      );
      indexMap[index] = key;
      index++;
    }
  }

  console.log(`\n  ${colors.bold}${colors.red}Self-Healing${colors.reset}`);
  for (const key of selfHealCommands) {
    const cmd = COMMANDS[key];
    if (cmd) {
      console.log(
        `    ${colors.green}${index.toString().padStart(2)}${colors.reset}) ${cmd.icon} ${colors.bold}${cmd.name}${colors.reset} - ${cmd.description}`
      );
      indexMap[index] = key;
      index++;
    }
  }

  console.log(`\n    ${colors.green} 0${colors.reset}) ${colors.dim}Exit${colors.reset}`);
  console.log();

  const choice = await prompt(`${colors.cyan}Enter choice [0-${index - 1}]:${colors.reset} `);
  const choiceNum = parseInt(choice, 10);

  if (choiceNum === 0 || choice.toLowerCase() === 'q' || choice.toLowerCase() === 'exit') {
    console.log('\n👋 Goodbye!\n');
    process.exit(0);
  }

  const cmdKey = indexMap[choiceNum];
  if (!cmdKey) {
    log.error('Invalid choice');
    process.exit(1);
  }

  const cmd = COMMANDS[cmdKey];

  // Show subcommands
  if (cmd.subcommands && cmd.subcommands.length > 0) {
    console.log(`\n${colors.bold}${cmd.icon} ${cmd.name} - Subcommands:${colors.reset}\n`);

    cmd.subcommands.forEach((sub, i) => {
      console.log(`  ${colors.green}${(i + 1).toString().padStart(2)}${colors.reset}) ${sub}`);
    });
    console.log(`  ${colors.green} 0${colors.reset}) ${colors.dim}Back${colors.reset}`);
    console.log();

    const subChoice = await prompt(
      `${colors.cyan}Enter choice [0-${cmd.subcommands.length}]:${colors.reset} `
    );
    const subNum = parseInt(subChoice, 10);

    if (subNum === 0) {
      await interactiveMode();
      return;
    }

    if (subNum < 1 || subNum > cmd.subcommands.length) {
      log.error('Invalid choice');
      process.exit(1);
    }

    const subcommand = cmd.subcommands[subNum - 1];
    console.log(`\n${colors.cyan}Running: ferni ${cmdKey} ${subcommand}${colors.reset}\n`);

    if (cmd.handler) {
      await cmd.handler([subcommand]);
    } else if (cmd.script) {
      runCommand(cmd.script, [subcommand]);
    }
  } else {
    if (cmd.handler) {
      await cmd.handler([]);
    } else if (cmd.script) {
      runCommand(cmd.script, []);
    }
  }
}
