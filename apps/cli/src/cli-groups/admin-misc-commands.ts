/**
 * Waitlist, users admin, calls, icons, smoke test, and data commands.
 */

import { spawnSync } from 'child_process';
import { join } from 'path';
import { argv, runArgv } from '../utils/argv.js';
import {
  handleUsers as handleUsersCommand,
  handleWaitlist as handleWaitlistCommand,
} from '../commands/users/users-admin.js';
import { PROJECT_ROOT, colors, icons, log, prompt } from './shared.js';

const usersAdminDeps = () => ({ scriptsDir: join(PROJECT_ROOT, 'scripts'), ask: prompt });

export async function handleWaitlist(args: string[]): Promise<void> {
  log.header(`📋 Waitlist Management`);
  await handleWaitlistCommand(args, usersAdminDeps());
}

export async function handleUsers(args: string[]): Promise<void> {
  log.header(`👤 User Management`);
  await handleUsersCommand(args, usersAdminDeps());
}

export async function handleCalls(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`📞 Phone Calls`);

  const scriptsDir = join(PROJECT_ROOT, 'scripts');

  if (!subcommand || subcommand === 'status') {
    console.log(`${colors.bold}Phone Call Commands:${colors.reset}\n`);
    console.log(`  ${colors.cyan}ferni calls test <phone>${colors.reset}     - Test outbound call`);
    console.log(`  ${colors.cyan}ferni calls status <id>${colors.reset}      - Check call status`);
    console.log(
      `  ${colors.cyan}ferni calls invite <email>${colors.reset}   - Send Ferni invite call`
    );
    console.log(
      `  ${colors.cyan}ferni calls goodnight${colors.reset}        - Goodnight call test`
    );
    return;
  }

  if (subcommand === 'test') {
    const phone = args[1];
    if (!phone) {
      log.error('Phone number required. Usage: ferni calls test +1234567890');
      return;
    }
    console.log(`${colors.cyan}Initiating test call to ${phone}...${colors.reset}\n`);
    runArgv(argv`npx tsx ${scriptsDir}/test-outbound-call.ts --phone=${phone}`);
  }

  if (subcommand === 'status') {
    const callId = args[1];
    if (!callId) {
      log.error('Call ID required. Usage: ferni calls status <callId>');
      return;
    }
    console.log(`${colors.cyan}Checking call status...${colors.reset}\n`);
    runArgv(argv`npx tsx ${scriptsDir}/check-call-status.ts --call=${callId}`);
  }

  if (subcommand === 'invite') {
    const email = args[1];
    if (!email) {
      log.error('Email required. Usage: ferni calls invite user@example.com');
      return;
    }
    console.log(`${colors.cyan}Sending Ferni invite call...${colors.reset}\n`);
    runArgv(argv`npx tsx ${scriptsDir}/ferni-invite-call.ts --email=${email}`);
  }

  if (subcommand === 'goodnight') {
    console.log(`${colors.cyan}Initiating goodnight call...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/call-goodnight.ts`], { stdio: 'inherit' });
  }
}

export async function handleIcons(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`🎨 Icon Generation`);

  const scriptsDir = join(PROJECT_ROOT, 'scripts');

  if (!subcommand || subcommand === 'status') {
    console.log(`${colors.bold}Icon Commands:${colors.reset}\n`);
    console.log(
      `  ${colors.cyan}ferni icons favicons${colors.reset}     - Generate all favicon variants`
    );
    console.log(
      `  ${colors.cyan}ferni icons smile-gif${colors.reset}    - Generate animated smile GIF`
    );
    console.log(`  ${colors.cyan}ferni icons app-icons${colors.reset}    - Regenerate app icons`);
    console.log(`  ${colors.cyan}ferni icons all${colors.reset}          - Generate all icons`);
    return;
  }

  if (subcommand === 'favicons') {
    console.log(`${colors.cyan}Generating favicons...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/generate-favicons.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'smile-gif') {
    console.log(`${colors.cyan}Generating smile GIF...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/generate-smile-gif.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'app-icons') {
    console.log(`${colors.cyan}Regenerating app icons...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/regenerate-icons.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'all') {
    console.log(`${colors.cyan}Generating all icons...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/generate-favicons.ts`], { stdio: 'inherit' });
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/generate-smile-gif.ts`], { stdio: 'inherit' });
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/regenerate-icons.ts`], { stdio: 'inherit' });
    console.log(`\n${colors.green}${icons.success}${colors.reset} All icons generated!`);
  }
}

export async function handleSmoke(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`💨 Smoke Tests`);

  const scriptsDir = join(PROJECT_ROOT, 'scripts');

  if (!subcommand || subcommand === 'status') {
    console.log(`${colors.bold}Smoke Test Commands:${colors.reset}\n`);
    console.log(`  ${colors.cyan}ferni smoke api${colors.reset}       - Test API endpoints`);
    console.log(`  ${colors.cyan}ferni smoke livekit${colors.reset}   - Test LiveKit connection`);
    console.log(`  ${colors.cyan}ferni smoke gemini${colors.reset}    - Test Gemini API`);
    console.log(`  ${colors.cyan}ferni smoke tools${colors.reset}     - Test tool orchestrator`);
    console.log(`  ${colors.cyan}ferni smoke all${colors.reset}       - Run all smoke tests`);
    return;
  }

  if (subcommand === 'api') {
    console.log(`${colors.cyan}Testing API endpoints...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/smoke-test-api.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'livekit') {
    console.log(`${colors.cyan}Testing LiveKit connection...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/test-livekit-session.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'gemini') {
    console.log(`${colors.cyan}Testing Gemini API...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/diagnose-gemini.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'tools') {
    console.log(`${colors.cyan}Testing tool orchestrator...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/test-tool-orchestrator.ts`], {
      stdio: 'inherit',
    });
  }

  if (subcommand === 'all') {
    console.log(`${colors.cyan}Running all smoke tests...${colors.reset}\n`);

    const tests = [
      { name: 'API', cmd: `npx tsx ${scriptsDir}/smoke-test-api.ts` },
      { name: 'LiveKit', cmd: `npx tsx ${scriptsDir}/test-livekit-session.ts` },
      { name: 'Gemini', cmd: `npx tsx ${scriptsDir}/diagnose-gemini.ts` },
    ];

    for (const test of tests) {
      console.log(`\n${colors.bold}Running ${test.name} tests...${colors.reset}`);
      spawnSync('sh', ['-c', test.cmd], { stdio: 'inherit' });
    }
  }
}

export async function handleData(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`📊 Data Analysis`);

  const scriptsDir = join(PROJECT_ROOT, 'scripts');

  if (!subcommand || subcommand === 'status') {
    console.log(`${colors.bold}Data Analysis Commands:${colors.reset}\n`);
    console.log(
      `  ${colors.cyan}ferni data profiles${colors.reset}         - Analyze user profiles`
    );
    console.log(
      `  ${colors.cyan}ferni data behaviors${colors.reset}        - Run behavior inventory`
    );
    console.log(`  ${colors.cyan}ferni data tools${colors.reset}            - Analyze tool usage`);
    console.log(`  ${colors.cyan}ferni data contacts${colors.reset}         - Check contacts data`);
    console.log(
      `  ${colors.cyan}ferni data firestore-check${colors.reset}  - Check unsafe Firestore queries`
    );
    return;
  }

  if (subcommand === 'profiles') {
    console.log(`${colors.cyan}Analyzing profiles...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/analyze-profiles.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'behaviors') {
    console.log(`${colors.cyan}Running behavior inventory...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/behavior-inventory.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'tools') {
    const usage = args.includes('--usage');
    console.log(`${colors.cyan}Analyzing tool data...${colors.reset}\n`);
    const cmd = usage
      ? `npx tsx ${scriptsDir}/analyze-tool-usage.ts`
      : `npx tsx ${scriptsDir}/build-tool-manifest.ts`;
    spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
  }

  if (subcommand === 'contacts') {
    console.log(`${colors.cyan}Checking contacts...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/check-contacts.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'firestore-check') {
    console.log(`${colors.cyan}Checking for unsafe Firestore queries...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/check-unsafe-firestore.ts`], {
      stdio: 'inherit',
    });
  }
}
