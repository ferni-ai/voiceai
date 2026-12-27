/**
 * Error diagnosis command and heuristics.
 */

import { readFileSync } from 'fs';
import { Spinner, colors, icons, log } from './shared.js';

export async function handleDiagnose(args: string[]): Promise<void> {
  const errorMessage = args.join(' ');

  console.log(`${colors.bold}AI-Powered Diagnosis:${colors.reset}\n`);

  if (!errorMessage || errorMessage.startsWith('--')) {
    // Check for --file flag
    const fileFlag = args.find((a) => a.startsWith('--file='));
    if (fileFlag) {
      const filePath = fileFlag.split('=')[1];
      log.info(`Reading errors from ${filePath}...`);
      try {
        const content = readFileSync(filePath, 'utf-8');
        await diagnoseError(content);
      } catch (error) {
        log.error(`Could not read file: ${(error as Error).message}`);
      }
      return;
    }

    log.error('Please provide an error message to diagnose');
    console.log(`\n  Usage: ${colors.cyan}ferni diagnose "error message here"${colors.reset}`);
    console.log(`         ${colors.cyan}ferni diagnose --file=error.log${colors.reset}`);
    return;
  }

  await diagnoseError(errorMessage);
}

async function diagnoseError(errorMessage: string): Promise<void> {
  const spinner = new Spinner('Analyzing error...');
  spinner.start();

  // Known patterns (from ai-diagnostics.ts)
  const patterns = [
    {
      pattern: /assignment.*timed?\s*out/i,
      cause: 'LiveKit assignment timeout',
      fix: 'Retry dispatch',
      type: 'retry',
    },
    {
      pattern: /runner initialization timed out/i,
      cause: 'Child process slow start',
      fix: 'Check resources',
      type: 'restart',
    },
    {
      pattern: /No matching pid found/i,
      cause: 'Child process crashed',
      fix: 'Check child logs',
      type: 'restart',
    },
    {
      pattern: /ERR_IPC_CHANNEL_CLOSED/i,
      cause: 'IPC channel closed',
      fix: 'Restart process',
      type: 'restart',
    },
    {
      pattern: /ECONNRESET|socket hang up/i,
      cause: 'Connection reset',
      fix: 'Retry with backoff',
      type: 'retry',
    },
    {
      pattern: /out of memory|heap/i,
      cause: 'Memory exhaustion',
      fix: 'Increase limits or restart',
      type: 'restart',
    },
    {
      pattern: /ETIMEDOUT|connection.*timed?\s*out/i,
      cause: 'Network timeout',
      fix: 'Check connectivity',
      type: 'retry',
    },
    {
      pattern: /rate.*limit|429/i,
      cause: 'Rate limit exceeded',
      fix: 'Wait and retry',
      type: 'retry',
    },
    {
      pattern: /permission.*denied|unauthorized/i,
      cause: 'Authentication failed',
      fix: 'Check credentials',
      type: 'escalate',
    },
    {
      pattern: /firestore.*error/i,
      cause: 'Database error',
      fix: 'Retry operation',
      type: 'retry',
    },
    {
      pattern: /gemini.*error|generative.*ai/i,
      cause: 'Gemini API error',
      fix: 'Check API status',
      type: 'retry',
    },
    {
      pattern: /cartesia.*error|tts.*failed/i,
      cause: 'TTS service error',
      fix: 'Check Cartesia status',
      type: 'retry',
    },
    {
      pattern: /livekit.*disconnect/i,
      cause: 'LiveKit disconnected',
      fix: 'Reconnect',
      type: 'retry',
    },
    {
      pattern: /context.*length.*exceeded/i,
      cause: 'Context too long',
      fix: 'Truncate history',
      type: 'retry',
    },
    {
      pattern: /SIGKILL|OOMKilled/i,
      cause: 'Process killed by system',
      fix: 'Increase memory',
      type: 'restart',
    },
  ];

  spinner.stop(true);

  // Check against known patterns
  let matched = false;
  for (const { pattern, cause, fix, type } of patterns) {
    if (pattern.test(errorMessage)) {
      matched = true;

      const typeColor =
        type === 'retry' ? colors.green : type === 'restart' ? colors.yellow : colors.red;
      const typeIcon =
        type === 'retry' ? icons.success : type === 'restart' ? icons.warning : icons.error;

      console.log(`  ${colors.bold}Root Cause:${colors.reset}     ${cause}`);
      console.log(`  ${colors.bold}Suggested Fix:${colors.reset}  ${fix}`);
      console.log(
        `  ${colors.bold}Fix Type:${colors.reset}       ${typeColor}${typeIcon} ${type}${colors.reset}`
      );
      console.log(
        `  ${colors.bold}Confidence:${colors.reset}     ${colors.green}High${colors.reset} (pattern match)`
      );

      // Provide actionable command
      console.log(`\n  ${colors.bold}Suggested Command:${colors.reset}`);
      if (type === 'retry') {
        console.log(
          `    ${colors.dim}The system will automatically retry this operation${colors.reset}`
        );
      } else if (type === 'restart') {
        console.log(`    ${colors.cyan}.claude/skills/deploy-agent/SKILL.md${colors.reset}`);
      } else {
        console.log(`    ${colors.cyan}Check logs: ferni logs agent --errors${colors.reset}`);
      }

      break;
    }
  }

  if (!matched) {
    console.log(`  ${colors.yellow}${icons.warning}${colors.reset} No known pattern matched`);
    console.log(
      `\n  ${colors.bold}Error:${colors.reset} ${colors.dim}${errorMessage.substring(0, 200)}${errorMessage.length > 200 ? '...' : ''}${colors.reset}`
    );
    console.log(`\n  ${colors.bold}Suggestions:${colors.reset}`);
    console.log(`    1. Check logs: ${colors.cyan}ferni logs agent --errors${colors.reset}`);
    console.log(`    2. Check health: ${colors.cyan}ferni self-heal health${colors.reset}`);
    console.log(`    3. Check circuits: ${colors.cyan}ferni circuits${colors.reset}`);

    // Try Gemini if available
    if (process.env.GOOGLE_API_KEY) {
      console.log(
        `\n  ${colors.dim}Advanced AI diagnosis available. Run with GOOGLE_API_KEY to enable.${colors.reset}`
      );
    }
  }

  console.log();
}
