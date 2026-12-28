/**
 * Voice-assisted Claude Code session launcher and service checks.
 */

import { execSync, spawn } from 'child_process';
import { PROJECT_ROOT, colors, log, messages } from './shared.js';

interface ServiceStatus {
  running: boolean;
  pid?: number;
}

export async function checkUIServer(): Promise<ServiceStatus> {
  try {
    const response = await fetch('http://localhost:3002/health', {
      signal: AbortSignal.timeout(2000),
    });
    return { running: response.ok };
  } catch {
    return { running: false };
  }
}

export async function checkAgent(): Promise<ServiceStatus> {
  try {
    const response = await fetch('http://localhost:8081/health', {
      signal: AbortSignal.timeout(2000),
    });
    return { running: response.ok };
  } catch {
    return { running: false };
  }
}

export async function startUIServer(): Promise<void> {
  log.info('Starting UI server...');
  const uiServer = spawn('node', ['ui-server.js'], {
    cwd: PROJECT_ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  uiServer.unref();

  // Wait for it to be ready
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const status = await checkUIServer();
    if (status.running) {
      log.success('UI server started (port 3002)');
      return;
    }
  }
  throw new Error('UI server failed to start');
}

export async function startAgent(): Promise<void> {
  log.info('Starting voice agent...');
  // Use the unified worker (orchestrator pattern)
  const agent = spawn('npx', ['tsx', 'src/agents/worker.ts'], {
    cwd: PROJECT_ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '8081',
    },
  });
  agent.unref();

  // Wait for it to be ready
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const status = await checkAgent();
    if (status.running) {
      log.success('Voice agent started (port 8081)');
      return;
    }
  }
  throw new Error('Voice agent failed to start');
}

export async function handleCode(args: string[]): Promise<void> {
  log.header('💻 Voice-Driven Coding with Ferni + Claude');

  // Check for --help
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`
${colors.bold}Voice-Driven Coding${colors.reset}

Talk to Ferni, who helps you code with Claude Code.

${colors.bold}Usage:${colors.reset}
  ferni code                    # Start voice coding session
  ferni code --dir ./myproject  # Work in a specific directory
  ferni code --debug            # Show debug info
  ferni code --no-voice         # Text-only mode (no mic)
  ferni code --local            # Use local services (auto-start)
  ferni code --cloud            # Use cloud services (production)

${colors.bold}How it works:${colors.reset}
  1. You speak to Ferni
  2. Ferni transcribes and sends to Claude Code
  3. Claude executes with MCP tools for voice feedback
  4. Ferni narrates progress via TTS

${colors.bold}MCP Tools Available to Claude:${colors.reset}
  • mcp__ferni__narrate        - Speak to user
  • mcp__ferni__report_progress - Update on task status
  • mcp__ferni__task_complete  - Announce completion
  • mcp__ferni__request_voice_input - Ask user questions
`);
    return;
  }

  const useCloud = args.includes('--cloud');
  const skipVoice = args.includes('--no-voice');

  if (!useCloud) {
    // Check and start local services
    console.log(`${colors.dim}Checking services...${colors.reset}\n`);

    // 1. UI Server
    const tokenStatus = await checkUIServer();
    if (tokenStatus.running) {
      log.success('UI server running');
    } else {
      await startUIServer();
    }

    // 2. Voice Agent
    const agentStatus = await checkAgent();
    if (agentStatus.running) {
      log.success('Voice agent running');
    } else {
      await startAgent();
    }

    console.log('');
  }

  // 3. Check Claude Code is installed
  try {
    execSync('which claude', { stdio: 'pipe' });
    log.success('Claude Code CLI found');
  } catch {
    log.error(
      messages.missingTool('Claude Code', 'Install from: npm install -g @anthropic-ai/claude-code')
    );
    console.log(`\n${colors.yellow}Install it with:${colors.reset}`);
    console.log(`${colors.dim}  npm install -g @anthropic-ai/claude-code${colors.reset}\n`);
    return;
  }

  console.log('');

  // Start the voice-claude bridge
  const { handleVoiceClaude } = await import('../features/voice/voice-claude.js');
  await handleVoiceClaude(args);
}
