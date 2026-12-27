/**
 * Platform operations hub, AI leadership team, and agents commands.
 */

import { spawnSync } from 'child_process';
import { join } from 'path';
import { handleIncidentCmd } from './ai-feature-commands.js';
import { handleAlerts, handleOnCall } from './alerts-oncall-commands.js';
import { handleCache, handleChaos } from './chaos-cache-commands.js';
import { handleCosts } from './costs-commands.js';
import { handleDb } from './db-tokens-commands.js';
import { handleExperiments } from './experiments-commands.js';
import { handleLogs } from './logs-commands.js';
import { handleMetrics, handleRollback, handleSessions } from './rollback-metrics-commands.js';
import { handleSecrets } from './secrets-commands.js';
import { PROJECT_ROOT, colors, icons, log, messages, runCommand } from './shared.js';
import { handleSLA, handleTraffic } from './sla-traffic-commands.js';
import { handleStatus } from './status-commands.js';
import { handleVoice } from './voices-commands.js';

export async function handlePlatform(args: string[]): Promise<void> {
  const subcommand = args[0];
  const subArgs = args.slice(1);

  // If no subcommand, show platform dashboard
  if (!subcommand) {
    log.header(`${icons.cloud} Platform Operations Hub`);
    console.log(`\n  ${colors.bold}Quick Status${colors.reset}`);
    console.log(`  Run ${colors.cyan}ferni platform status${colors.reset} for full status\n`);

    console.log(`  ${colors.bold}Available Operations:${colors.reset}`);
    console.log(
      `    ${colors.green}deploy${colors.reset}       Deploy services (agent, ui, frontend)`
    );
    console.log(`    ${colors.green}logs${colors.reset}         View & analyze logs`);
    console.log(`    ${colors.green}status${colors.reset}       Check deployment status`);
    console.log(`    ${colors.green}metrics${colors.reset}      Real-time platform metrics`);
    console.log(`    ${colors.green}alerts${colors.reset}       Alert management`);
    console.log(`    ${colors.green}traffic${colors.reset}      Traffic management & canary`);
    console.log(`    ${colors.green}rollback${colors.reset}     Rollback deployments`);
    console.log(`    ${colors.green}secrets${colors.reset}      Secret management`);
    console.log(`    ${colors.green}db${colors.reset}           Database operations`);
    console.log(`    ${colors.green}cache${colors.reset}        Cache management`);
    console.log(`    ${colors.green}sessions${colors.reset}     Active sessions & analytics`);
    console.log(`    ${colors.green}costs${colors.reset}        Cloud cost tracking`);
    console.log(`    ${colors.green}sla${colors.reset}          SLA tracking & uptime`);
    console.log(`    ${colors.green}oncall${colors.reset}       On-call rotation`);
    console.log(`    ${colors.green}incidents${colors.reset}    Incident response`);
    console.log(`    ${colors.green}chaos${colors.reset}        Chaos engineering tests`);
    console.log(`    ${colors.green}experiments${colors.reset}  A/B tests & rollouts`);
    console.log();
    console.log(`  ${colors.dim}Examples:${colors.reset}`);
    console.log(`    ferni platform logs agent --tail`);
    console.log(`    ferni platform metrics live`);
    return;
  }

  // Route to existing handlers
  const routeMap: Record<string, (args: string[]) => Promise<void>> = {
    deploy: async (a) => runCommand('apps/cli/src/commands/deploy/deploy.ts', a),
    logs: handleLogs,
    status: handleStatus,
    metrics: handleMetrics,
    alerts: handleAlerts,
    traffic: handleTraffic,
    rollback: handleRollback,
    secrets: handleSecrets,
    db: handleDb,
    cache: handleCache,
    sessions: handleSessions,
    costs: handleCosts,
    sla: handleSLA,
    oncall: handleOnCall,
    incidents: handleIncidentCmd,
    chaos: handleChaos,
    experiments: handleExperiments,
  };

  const handler = routeMap[subcommand];
  if (handler) {
    await handler(subArgs);
  } else {
    log.error(messages.unknownCommand(`platform ${subcommand}`));
    console.log(`\nRun ${colors.cyan}ferni platform${colors.reset} to see available operations.`);
  }
}

interface TeamMember {
  name: string;
  role: string;
  icon: string;
  color: string;
  specialty: string;
  expertise: string[];
  askAbout: string[];
}

const AI_TEAM: Record<string, TeamMember> = {
  ferni: {
    name: 'Ferni',
    role: 'Your Chief of Staff',
    icon: '🌿',
    color: colors.green,
    specialty: 'Orchestrating your team and connecting the dots',
    expertise: ['Daily briefings', 'Team coordination', 'Quick answers', 'Life admin'],
    askAbout: ['What should I focus on today?', 'Summarize my week', 'Connect me with Maya'],
  },
  maya: {
    name: 'Maya Santos',
    role: 'Habit & Wellness Coach',
    icon: '🧘',
    color: colors.cyan,
    specialty: 'Building sustainable habits and holistic wellbeing',
    expertise: ['Habit formation', 'Mindfulness', 'Energy management', 'Work-life balance'],
    askAbout: ['Help me build a morning routine', 'I need to manage stress', 'Track my habits'],
  },
  alex: {
    name: 'Alex Chen',
    role: 'Communications Director',
    icon: '✉️',
    color: colors.blue,
    specialty: 'Managing relationships and communication strategy',
    expertise: ['Calendar management', 'Email drafting', 'Meeting prep', 'Relationship tracking'],
    askAbout: [
      'Draft this email',
      "Prep me for tomorrow's meetings",
      'Who should I follow up with?',
    ],
  },
  jordan: {
    name: 'Jordan Taylor',
    role: 'Life Planner & Accountability',
    icon: '📋',
    color: colors.yellow,
    specialty: 'Goal setting, planning, and keeping you accountable',
    expertise: ['Goal tracking', 'Project planning', 'Milestone celebrations', 'Accountability'],
    askAbout: ['Review my goals', 'Plan my next quarter', 'Celebrate my wins'],
  },
  peter: {
    name: 'Peter John',
    role: 'Research & Intelligence',
    icon: '🔍',
    color: colors.magenta,
    specialty: 'Deep research and data-driven insights',
    expertise: ['Market research', 'Financial analysis', 'Decision support', 'Data synthesis'],
    askAbout: ['Research this topic', 'Analyze this opportunity', 'What does the data say?'],
  },
  nayan: {
    name: 'Nayan Patel',
    role: 'Wisdom & Perspective',
    icon: '🌟',
    color: colors.white,
    specialty: 'Life philosophy, values alignment, and deeper meaning',
    expertise: ['Life narrative', 'Values alignment', 'Big picture thinking', 'Legacy planning'],
    askAbout: [
      'Am I living aligned with my values?',
      'What matters most?',
      'Help me reflect deeply',
    ],
  },
};

export async function handleTeam(args: string[]): Promise<void> {
  const subcommand = args[0];

  // Show team overview
  if (!subcommand || subcommand === 'list') {
    log.header('👥 Your AI Leadership Team');
    console.log(`  ${colors.dim}A team of specialists, always ready to help.${colors.reset}\n`);

    for (const [id, member] of Object.entries(AI_TEAM)) {
      console.log(`  ${member.icon} ${member.color}${colors.bold}${member.name}${colors.reset}`);
      console.log(`     ${colors.dim}${member.role}${colors.reset}`);
      console.log(`     ${member.specialty}\n`);
    }

    console.log(`  ${colors.bold}Connect with a team member:${colors.reset}`);
    console.log(`    ${colors.cyan}ferni team maya${colors.reset}     Learn about Maya`);
    console.log(`    ${colors.cyan}ferni voice --persona maya${colors.reset}  Talk to Maya`);
    console.log(`    ${colors.cyan}ferni coach${colors.reset}         Start a coaching session`);
    return;
  }

  // Show specific team member
  const member = AI_TEAM[subcommand.toLowerCase()];
  if (member) {
    log.header(`${member.icon} ${member.name}`);
    console.log(`  ${member.color}${colors.bold}${member.role}${colors.reset}\n`);
    console.log(`  ${colors.bold}Specialty:${colors.reset} ${member.specialty}\n`);

    console.log(`  ${colors.bold}Expertise:${colors.reset}`);
    member.expertise.forEach((e) => console.log(`    ${colors.dim}•${colors.reset} ${e}`));
    console.log();

    console.log(`  ${colors.bold}Ask ${member.name.split(' ')[0]} about:${colors.reset}`);
    member.askAbout.forEach((q) => console.log(`    ${colors.cyan}"${q}"${colors.reset}`));
    console.log();

    console.log(`  ${colors.bold}Connect:${colors.reset}`);
    console.log(
      `    ${colors.green}ferni voice --persona ${subcommand}${colors.reset}  Start a voice conversation`
    );
    console.log(`    ${colors.green}ferni ask "${member.askAbout[0]}"${colors.reset}`);
    return;
  }

  // Special command: --connect
  if (subcommand === '--connect' && args[1]) {
    const connectTo = args[1].toLowerCase();
    if (AI_TEAM[connectTo]) {
      console.log(
        `\n  ${colors.dim}Connecting you to ${AI_TEAM[connectTo].name}...${colors.reset}\n`
      );
      await handleVoice(['--persona', connectTo]);
      return;
    }
  }

  log.error(messages.notFound(`team member "${subcommand}"`));
  console.log(`\nAvailable: ${Object.keys(AI_TEAM).join(', ')}`);
}

export async function handleAgents(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';

  // Intercept "new" to run the interactive agent builder
  if (subcommand === 'new') {
    log.header(`${icons.agent} Create New Marketplace Agent`);
    log.info('Starting interactive agent builder wizard...\n');

    // Run the agent builder wizard
    const builderScript = join(
      PROJECT_ROOT,
      'apps',
      'cli',
      'src',
      'commands',
      'agents',
      'agent-builder.ts'
    );
    const result = spawnSync('npx', ['tsx', builderScript], {
      stdio: 'inherit',
      cwd: PROJECT_ROOT,
    });

    if (result.status !== 0) {
      log.error(messages.buildFailed('The agent wizard ran into trouble.'));
    }
    return;
  }

  // For all other subcommands, delegate to agent-manager.ts
  const agentManagerScript = join(PROJECT_ROOT, 'src', 'cli', 'agent-manager.ts');
  runCommand(agentManagerScript, args);
}
