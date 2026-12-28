/**
 * Shared configuration, styling, logging, spinner, and subprocess utilities
 * for all Ferni CLI command groups.
 */

import { execSync, spawnSync } from 'child_process';
import { config as dotenvConfig } from 'dotenv';
import { join } from 'path';
import * as readline from 'readline';
import {
  AGENT_DEPLOY_MOVED,
  LIVEKIT_AGENTS,
  isLkInstalled,
  parseAgentStatus,
  runLkAgent,
} from '../utils/livekit-agent.js';
import { findProjectRoot } from '../utils/project-root.js';

const isSEABinary = import.meta.url.includes('ferni-sea-binary');

export const PROJECT_ROOT =
  process.env.FERNI_PROJECT_ROOT || (isSEABinary ? process.cwd() : findProjectRoot());

// Load .env file from project root
dotenvConfig({ path: join(PROJECT_ROOT, '.env'), quiet: true });

export const GCP_PROJECT = 'johnb-2025';
/** The Firestore database the console links open; the console spells (default) as -default-. */
export const FIRESTORE_CONSOLE_DB = (process.env.FIRESTORE_DATABASE || '(default)').replace(
  '(default)',
  '-default-'
);
export const GCP_REGION = 'us-central1';

// Cloud Run services. The voice agent is a LiveKit Cloud agent (LIVEKIT_AGENTS), not Cloud Run.
export const SERVICES = {
  ui: 'john-bogle-ui',
};

export const DEV_PORTS = {
  ui: 3002,
  frontend: 3004,
  agent: 8080,
  storybook: 6006,
};

export const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  underline: '\x1b[4m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  bgRed: '\x1b[41m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m',
  bgBlue: '\x1b[44m',
};

export const icons = {
  success: '✓',
  error: '✗',
  warning: '⚠',
  info: 'ℹ',
  rocket: '🚀',
  gear: '⚙',
  database: '🗄',
  cloud: '☁',
  doctor: '🩺',
  agent: '🤖',
  log: '📋',
  env: '🔐',
  check: '✔',
  cross: '✘',
  arrow: '→',
  bullet: '•',
  spinner: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
  leaf: '🌿',
  sparkles: '✨',
};

export const messages = {
  buildFailed: (hint?: string) =>
    `Hmm, the build didn't quite make it. ${hint || "Let's take a look at what went wrong."}`,
  deploySuccess: (service: string) => `${service} is live! Your changes are out in the world now.`,
  deployFailed: (service: string, hint?: string) =>
    `${service} couldn't be deployed right now. ${hint || 'Mind checking the logs?'}`,
  healthCheckPassed: () => `Everything looks healthy!`,
  healthCheckFailed: (hint?: string) =>
    `Something's not feeling right. ${hint || "Let's figure out what's going on."}`,
  validationPassed: () => `Looking good! All checks passed.`,
  validationFailed: (count: number, hint?: string) =>
    `Found ${count} thing${count > 1 ? 's' : ''} to look at. ${hint || "Nothing we can't handle together."}`,
  qualityCheckPassed: () => `Nice work! Code quality is on point.`,
  qualityCheckFailed: (hint?: string) =>
    `A few things need some love. ${hint || "Let's tidy these up."}`,
  missingEnvFile: () => `Couldn't find .env file. Run \`ferni setup\` to get started.`,
  missingEnvVar: (varName: string) =>
    `We need ${varName} to continue. Mind adding it to your .env file?`,
  missingTool: (tool: string, installHint?: string) =>
    `${tool} isn't installed yet. ${installHint || `Try installing it first.`}`,
  missingArg: (arg: string, example?: string) =>
    `Need a ${arg} to continue.${example ? ` For example: ${example}` : ''}`,
  notFound: (item: string, suggestion?: string) =>
    `Couldn't find ${item}.${suggestion ? ` ${suggestion}` : ''}`,
  unknownCommand: (cmd: string) =>
    `"${cmd}" doesn't ring a bell. Try \`ferni help\` to see what's available.`,
  unknownService: (service: string) =>
    `Don't recognize "${service}". Available: ui, agent, frontend`,
  uncommittedChanges: () =>
    `You have uncommitted changes. Let's commit or stash them first so nothing gets lost.`,
  tagExists: (tag: string) => `Tag ${tag} already exists. Maybe bump to a new version?`,
  noTagsFound: () => `No version tags found yet. This might be your first release!`,
  allDone: () => `All done! ${icons.sparkles}`,
  readyToGo: () => `You're all set!`,
  savedSuccessfully: () => `Saved!`,
  deletedSuccessfully: () => `Gone!`,
  createdSuccessfully: (item: string) => `${item} created! ${icons.leaf}`,
  workingOn: (task: string) => `Working on ${task}...`,
  almostThere: () => `Almost there...`,
  hangTight: () => `Hang tight, this might take a moment...`,
};

export const log = {
  info: (msg: string) => console.log(`${colors.cyan}${icons.info}${colors.reset} ${msg}`),
  success: (msg: string) => console.log(`${colors.green}${icons.success}${colors.reset} ${msg}`),
  warn: (msg: string) => console.log(`${colors.yellow}${icons.warning}${colors.reset} ${msg}`),
  error: (msg: string) => console.log(`${colors.red}${icons.error}${colors.reset} ${msg}`),
  step: (msg: string) => console.log(`  ${colors.dim}${icons.arrow}${colors.reset} ${msg}`),
  header: (msg: string) => console.log(`\n${colors.bold}${colors.cyan}${msg}${colors.reset}\n`),
};

export class Spinner {
  private interval: NodeJS.Timeout | null = null;
  private frameIndex = 0;
  private message: string;

  constructor(message: string) {
    this.message = message;
  }

  start(): void {
    process.stdout.write('\x1B[?25l');
    this.interval = setInterval(() => {
      const frame = icons.spinner[this.frameIndex];
      process.stdout.write(`\r${colors.cyan}${frame}${colors.reset} ${this.message}`);
      this.frameIndex = (this.frameIndex + 1) % icons.spinner.length;
    }, 80);
  }

  stop(success = true): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    const icon = success ? `${colors.green}${icons.success}` : `${colors.red}${icons.error}`;
    process.stdout.write(`\r${icon}${colors.reset} ${this.message}\n`);
    process.stdout.write('\x1B[?25h');
  }

  update(message: string): void {
    this.message = message;
  }
}

export interface CliCommand {
  name: string;
  description: string;
  icon: string;
  script?: string;
  handler?: (args: string[]) => Promise<void>;
  subcommands?: string[];
  examples?: string[];
}

export function runCommand(script: string, args: string[]): void {
  const result = spawnSync('npx', ['tsx', script, ...args], {
    cwd: PROJECT_ROOT,
    stdio: 'inherit',
  });
  process.exit(result.status || 0);
}

export function execCommand(cmd: string): string {
  try {
    return execSync(cmd, {
      encoding: 'utf-8',
      cwd: PROJECT_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return '';
  }
}

export function execCommandWithStatus(cmd: string): { output: string; success: boolean } {
  try {
    const output = execSync(cmd, {
      encoding: 'utf-8',
      cwd: PROJECT_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
    return { output, success: true };
  } catch (error) {
    return { output: (error as Error).message, success: false };
  }
}

export async function prompt(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

export function printAgentStatus(): void {
  console.log(`${colors.bold}Voice agent (LiveKit Cloud):${colors.reset}\n`);
  if (!isLkInstalled()) {
    console.log(`    ${colors.dim}lk not installed (brew install livekit-cli)${colors.reset}\n`);
    return;
  }
  for (const target of Object.values(LIVEKIT_AGENTS)) {
    const result = runLkAgent(PROJECT_ROOT, 'status', target, { capture: true });
    const status = parseAgentStatus(result.output, target.agentId);
    const dot =
      status === 'Running' ? `${colors.green}●${colors.reset}` : `${colors.yellow}●${colors.reset}`;
    console.log(
      `  ${dot} ${target.env}: ${target.agentId} ${colors.dim}${status ?? 'unknown'}${colors.reset}`
    );
  }
  console.log();
}

/** The CLI no longer changes the voice agent; the deploy-agent skill does. */
export function refuseAgentMutation(): never {
  log.error(AGENT_DEPLOY_MOVED);
  process.exit(1);
}
