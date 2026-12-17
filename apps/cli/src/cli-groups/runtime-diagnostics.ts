/**
 * Runtime env, logs, health, Gemini helper, and AI analysis commands.
 */

import { existsSync } from 'fs';
import { formatUptime } from './runtime-commands.js';
import {
  Spinner,
  colors,
  execCommand,
  execCommandWithStatus,
  icons,
  log,
  prompt,
} from './shared.js';

export async function handleRuntimeEnv(): Promise<void> {
  console.log(`${colors.bold}Runtime Environment:${colors.reset}\n`);

  // Group environment variables by category
  const categories: Record<string, string[]> = {
    'Agent Config': ['PERSONA_ID', 'AGENT_ID', 'NODE_ENV'],
    LiveKit: ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
    'AI Services': [
      'GOOGLE_API_KEY',
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'DEEPGRAM_API_KEY',
      'CARTESIA_API_KEY',
    ],
    'Cloud Run': ['K_SERVICE', 'K_REVISION', 'K_CONFIGURATION', 'PORT', 'CLOUD_RUN_EXECUTION'],
    'Node.js': ['NODE_VERSION', 'NODE_OPTIONS', 'NODE_PATH'],
  };

  for (const [category, vars] of Object.entries(categories)) {
    const hasAny = vars.some((v) => process.env[v]);
    if (hasAny) {
      console.log(`  ${colors.bold}${category}:${colors.reset}`);
      for (const v of vars) {
        const val = process.env[v];
        if (val) {
          // Mask secrets
          const isSensitive = v.includes('KEY') || v.includes('SECRET') || v.includes('TOKEN');
          const displayVal = isSensitive ? '****' + val.slice(-4) : val;
          console.log(`    ${v}: ${colors.dim}${displayVal}${colors.reset}`);
        }
      }
      console.log();
    }
  }
}

export async function handleRuntimeLogs(): Promise<void> {
  console.log(`${colors.bold}Recent Logs:${colors.reset}\n`);

  // In container, check if we have access to logs
  const logPaths = ['/var/log/app.log', '/app/logs/agent.log', './logs/agent.log'];

  let foundLog = false;
  for (const logPath of logPaths) {
    if (existsSync(logPath)) {
      console.log(`  ${colors.dim}Reading from: ${logPath}${colors.reset}\n`);
      try {
        const result = execCommand(`tail -50 "${logPath}" 2>/dev/null`);
        console.log(result);
        foundLog = true;
        break;
      } catch {
        continue;
      }
    }
  }

  if (!foundLog) {
    console.log(`  ${colors.dim}No local log files found.${colors.reset}`);
    console.log(`\n  ${colors.bold}View logs via:${colors.reset}`);
    console.log(`    ${colors.cyan}ferni logs agent${colors.reset}        # From Cloud Logging`);
    console.log(`    ${colors.cyan}docker logs <container>${colors.reset} # From Docker`);
  }

  console.log();
}

export async function handleRuntimeHealth(isContainer: boolean): Promise<void> {
  console.log(`${colors.bold}Health Checks:${colors.reset}\n`);

  const endpoints = isContainer
    ? [
        { name: 'Main Health', url: 'http://localhost:8080/health' },
        { name: 'Ready Check', url: 'http://localhost:8080/health/ready' },
        { name: 'Live Check', url: 'http://localhost:8080/health/live' },
      ]
    : [
        { name: 'UI Server', url: 'http://localhost:3002/health' },
        { name: 'UI Server', url: 'http://localhost:3002/health' },
        { name: 'UI Server Ready', url: 'http://localhost:3002/health/ready' },
      ];

  for (const ep of endpoints) {
    const spinner = new Spinner(`Checking ${ep.name}...`);
    spinner.start();

    try {
      const result = execCommandWithStatus(
        `curl -s -o /dev/null -w "%{http_code}" "${ep.url}" 2>/dev/null`
      );
      const statusCode = parseInt(result.output.trim() || '0', 10);
      if (statusCode === 200) {
        spinner.stop(true);
        console.log(`    ${colors.dim}${ep.url} → ${statusCode}${colors.reset}`);
      } else if (statusCode > 0) {
        spinner.stop(false);
        console.log(`    ${colors.dim}${ep.url} → ${statusCode}${colors.reset}`);
      } else {
        spinner.stop(false);
        console.log(`    ${colors.dim}${ep.url} → unreachable${colors.reset}`);
      }
    } catch {
      spinner.stop(false);
      console.log(`    ${colors.dim}${ep.url} → error${colors.reset}`);
    }
  }

  console.log();
}

export async function callGeminiRuntime(prompt: string): Promise<string> {
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error('GOOGLE_API_KEY not set - AI analysis requires Gemini API access');
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || 'gemini-3.5-flash'}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 4096, temperature: 0.3 },
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API error: ${errorText}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text || 'No analysis available';
}

export async function handleRuntimeAnalyze(isContainer: boolean): Promise<void> {
  console.log(`${colors.bold}${colors.magenta}🤖 AI-Powered Runtime Analysis${colors.reset}\n`);

  const spinner = new Spinner('Collecting runtime data...');
  spinner.start();

  // Collect all runtime data
  const mem = process.memoryUsage();
  const uptime = process.uptime();

  // Health endpoint check
  let healthStatus: Record<string, string> = {};
  const healthUrl = isContainer ? 'http://localhost:8080/health' : 'http://localhost:3002/health';
  try {
    const healthResult = execCommandWithStatus(`curl -s "${healthUrl}" 2>/dev/null`);
    if (healthResult.success && healthResult.output) {
      try {
        healthStatus = JSON.parse(healthResult.output);
      } catch {
        healthStatus = { raw: healthResult.output };
      }
    }
  } catch {
    healthStatus = { error: 'Health endpoint unreachable' };
  }

  // Environment summary (no secrets)
  const envSummary = {
    nodeVersion: process.version,
    platform: `${process.platform} ${process.arch}`,
    nodeEnv: process.env.NODE_ENV || 'not set',
    personaId: process.env.PERSONA_ID || process.env.AGENT_ID || 'not set',
    livekitConfigured: !!process.env.LIVEKIT_URL,
    geminiConfigured: !!process.env.GOOGLE_API_KEY,
    cartesiaConfigured: !!process.env.CARTESIA_API_KEY,
    deepgramConfigured: !!process.env.DEEPGRAM_API_KEY,
    isContainer,
    containerService: process.env.K_SERVICE || process.env.CLOUD_RUN_SERVICE || 'not in cloud run',
    containerRevision:
      process.env.K_REVISION || process.env.CLOUD_RUN_REVISION || 'not in cloud run',
  };

  spinner.update('Analyzing with Gemini...');

  const runtimeData = {
    memory: {
      rssMB: (mem.rss / 1024 / 1024).toFixed(2),
      heapUsedMB: (mem.heapUsed / 1024 / 1024).toFixed(2),
      heapTotalMB: (mem.heapTotal / 1024 / 1024).toFixed(2),
      externalMB: (mem.external / 1024 / 1024).toFixed(2),
      heapUsagePercent: ((mem.heapUsed / mem.heapTotal) * 100).toFixed(1),
    },
    uptime: {
      seconds: uptime,
      formatted: formatUptime(uptime),
    },
    health: healthStatus,
    environment: envSummary,
  };

  const prompt = `You are a DevOps expert analyzing a Node.js voice AI agent runtime. Analyze this data and provide:

1. **Health Assessment** - Overall health status (Healthy/Warning/Critical)
2. **Memory Analysis** - Is memory usage normal? Any concerns?
3. **Configuration Check** - Are all required services configured?
4. **Recommendations** - Specific actionable suggestions (max 5)
5. **Potential Issues** - Any red flags or things to watch

Be concise and practical. Use bullet points. Focus on actionable insights.

Runtime Data:
\`\`\`json
${JSON.stringify(runtimeData, null, 2)}
\`\`\`

Context:
- This is a LiveKit voice agent using Gemini for LLM, Cartesia/Deepgram for TTS/STT
- Running in ${isContainer ? 'Docker container (Cloud Run or LiveKit Cloud)' : 'local development mode'}`;

  try {
    const analysis = await callGeminiRuntime(prompt);
    spinner.stop(true);

    console.log(`\n${analysis}\n`);

    // Quick stats summary
    console.log(`${colors.dim}─────────────────────────────────────────${colors.reset}`);
    console.log(
      `${colors.dim}Runtime: ${runtimeData.uptime.formatted} | Heap: ${runtimeData.memory.heapUsagePercent}% | RSS: ${runtimeData.memory.rssMB}MB${colors.reset}`
    );
    console.log();
  } catch (error) {
    spinner.stop(false);
    log.error(`AI analysis failed: ${(error as Error).message}`);
    console.log(`\n${colors.dim}Falling back to basic analysis...${colors.reset}\n`);

    // Basic analysis without AI
    console.log(`${colors.bold}Basic Health Check:${colors.reset}\n`);

    const heapPct = parseFloat(runtimeData.memory.heapUsagePercent);
    if (heapPct > 85) {
      console.log(
        `  ${colors.red}${icons.error}${colors.reset} High heap usage: ${heapPct}% - consider increasing memory or checking for leaks`
      );
    } else if (heapPct > 70) {
      console.log(
        `  ${colors.yellow}${icons.warning}${colors.reset} Elevated heap usage: ${heapPct}%`
      );
    } else {
      console.log(
        `  ${colors.green}${icons.success}${colors.reset} Heap usage normal: ${heapPct}%`
      );
    }

    if (!envSummary.livekitConfigured) {
      console.log(`  ${colors.red}${icons.error}${colors.reset} LiveKit not configured`);
    }
    if (!envSummary.geminiConfigured) {
      console.log(`  ${colors.yellow}${icons.warning}${colors.reset} Gemini API not configured`);
    }
    if (!envSummary.cartesiaConfigured) {
      console.log(`  ${colors.yellow}${icons.warning}${colors.reset} Cartesia TTS not configured`);
    }

    console.log();
  }
}
