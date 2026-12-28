/**
 * Runtime continuous watch loop and anomaly alerting.
 */

import { callGeminiRuntime } from './runtime-diagnostics.js';
import { sendAllNotifications } from './runtime-notifications.js';
import { colors, execCommandWithStatus, prompt } from './shared.js';

const FERNI_ALERT_PROMPTS = {
  warning: `You are Ferni, warm and friendly. Write a SHORT alert notification (2-3 sentences max) in your characteristic voice - caring, slightly playful, but professional. You're letting your human friend know about a potential issue. Don't be alarmist, just helpful. End with a gentle suggestion.`,
  critical: `You are Ferni, warm and caring. Write a SHORT urgent notification (2-3 sentences max) in your characteristic voice. Something needs attention NOW but you're still calm and supportive. Be direct but kind. End with what action to take.`,
  resolved: `You are Ferni. Write a very SHORT "all clear" message (1-2 sentences). Sound relieved and happy. Maybe a tiny celebration.`,
  checkIn: `You are Ferni, friendly and present. Write a very SHORT status update (1 sentence). Everything is fine, just letting them know you're keeping watch. Be brief and warm.`,
};

interface WatchState {
  lastCheck: Date;
  consecutiveIssues: number;
  lastIssueType: string | null;
  isHealthy: boolean;
  checkCount: number;
}

export async function handleRuntimeWatch(isContainer: boolean, args: string[]): Promise<void> {
  const intervalMinutes = parseInt(args[0] || '5', 10);
  const intervalMs = intervalMinutes * 60 * 1000;

  // Check which notification channels are configured
  const channels: string[] = ['Terminal'];
  if (process.env.SLACK_WEBHOOK_URL || process.env.FERNI_SLACK_WEBHOOK) channels.push('Slack');
  if (process.env.MAILGUN_API_KEY && (process.env.FERNI_ALERT_EMAIL || process.env.ALERT_EMAIL))
    channels.push('Email');
  if (
    process.env.TWILIO_ACCOUNT_SID &&
    (process.env.FERNI_ALERT_PHONE || process.env.ALERT_PHONE_NUMBER)
  )
    channels.push('SMS (critical only)');

  console.log(`${colors.bold}${colors.green}🌿 Ferni Runtime Watch${colors.reset}\n`);
  console.log(`  ${colors.dim}Watching every ${intervalMinutes} minutes...${colors.reset}`);
  console.log(`  ${colors.dim}Notifications: ${channels.join(' + ')}${colors.reset}`);
  console.log(`  ${colors.dim}Press Ctrl+C to stop${colors.reset}\n`);

  const state: WatchState = {
    lastCheck: new Date(),
    consecutiveIssues: 0,
    lastIssueType: null,
    isHealthy: true,
    checkCount: 0,
  };

  // Initial check
  await performWatchCheck(isContainer, state);

  // Start the watch loop
  const watchLoop = setInterval(async () => {
    await performWatchCheck(isContainer, state);
  }, intervalMs);

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    clearInterval(watchLoop);
    console.log(`\n${colors.green}🌿${colors.reset} Ferni signing off. Stay well! 💚\n`);
    process.exit(0);
  });

  // Keep process alive
  await new Promise(() => {}); // Never resolves - runs until Ctrl+C
}

async function performWatchCheck(isContainer: boolean, state: WatchState): Promise<void> {
  state.checkCount++;
  state.lastCheck = new Date();

  const timeStr = state.lastCheck.toLocaleTimeString();
  process.stdout.write(`${colors.dim}[${timeStr}]${colors.reset} Checking... `);

  // Collect metrics
  const metrics = await collectWatchMetrics(isContainer);

  // Analyze with Gemini
  const analysis = await analyzeForAnomalies(metrics, state);

  if (analysis.severity === 'ok') {
    state.consecutiveIssues = 0;
    state.isHealthy = true;
    console.log(`${colors.green}✓${colors.reset} All good`);

    // Occasional check-in (every 12 checks = ~1 hour at 5min intervals)
    if (state.checkCount % 12 === 0) {
      const checkInMsg = await generateFerniMessage(
        'checkIn',
        'Regular check-in, everything is running smoothly.'
      );
      console.log(
        `\n  ${colors.green}🌿${colors.reset} ${colors.dim}${checkInMsg}${colors.reset}\n`
      );
    }
  } else {
    state.consecutiveIssues++;

    const wasHealthy = state.isHealthy;
    state.isHealthy = false;
    state.lastIssueType = analysis.issue;

    // Generate Ferni-voiced alert
    const alertType = analysis.severity === 'critical' ? 'critical' : 'warning';
    const ferniMessage = await generateFerniMessage(alertType, analysis.issue);

    console.log(
      `${analysis.severity === 'critical' ? colors.red + '✗' : colors.yellow + '⚠'}${colors.reset} Issue detected`
    );
    console.log(`\n  ${colors.green}🌿 Ferni:${colors.reset} ${ferniMessage}\n`);
    console.log(`  ${colors.dim}Details: ${analysis.issue}${colors.reset}`);
    console.log(`  ${colors.dim}Consecutive issues: ${state.consecutiveIssues}${colors.reset}\n`);

    // Send notifications to all configured channels (Slack, Email, SMS)
    if (wasHealthy || state.consecutiveIssues === 3) {
      await sendAllNotifications(ferniMessage, analysis, isContainer);
    }
  }

  // Check if we recovered
  if (state.isHealthy && state.lastIssueType && state.consecutiveIssues === 0) {
    const resolvedMsg = await generateFerniMessage(
      'resolved',
      `Issue resolved: ${state.lastIssueType}`
    );
    console.log(`\n  ${colors.green}🌿 Ferni:${colors.reset} ${resolvedMsg}\n`);
    state.lastIssueType = null;

    await sendAllNotifications(
      resolvedMsg,
      { severity: 'resolved', issue: 'Recovered' },
      isContainer
    );
  }
}

async function collectWatchMetrics(isContainer: boolean): Promise<Record<string, any>> {
  const mem = process.memoryUsage();

  // Health check
  let healthStatus: any = { status: 'unknown' };
  const healthUrl = isContainer ? 'http://localhost:8080/health' : 'http://localhost:3002/health';
  try {
    const result = execCommandWithStatus(`curl -s -m 5 "${healthUrl}" 2>/dev/null`);
    if (result.success && result.output) {
      try {
        healthStatus = JSON.parse(result.output);
      } catch {
        healthStatus = { status: 'parse_error', raw: result.output.slice(0, 100) };
      }
    } else {
      healthStatus = { status: 'unreachable' };
    }
  } catch {
    healthStatus = { status: 'error' };
  }

  return {
    timestamp: new Date().toISOString(),
    memory: {
      heapUsedMB: (mem.heapUsed / 1024 / 1024).toFixed(1),
      heapTotalMB: (mem.heapTotal / 1024 / 1024).toFixed(1),
      rssMB: (mem.rss / 1024 / 1024).toFixed(1),
      heapUsagePercent: ((mem.heapUsed / mem.heapTotal) * 100).toFixed(1),
    },
    health: healthStatus,
    uptime: process.uptime(),
    isContainer,
  };
}

async function analyzeForAnomalies(
  metrics: Record<string, any>,
  state: WatchState
): Promise<{ severity: 'ok' | 'warning' | 'critical'; issue: string }> {
  // Quick local checks first (no API call needed for obvious issues)
  const heapPct = parseFloat(metrics.memory.heapUsagePercent);

  if (metrics.health.status === 'unreachable' || metrics.health.status === 'error') {
    return { severity: 'critical', issue: 'Health endpoint is unreachable - service may be down' };
  }

  if (heapPct > 90) {
    return { severity: 'critical', issue: `Memory critical: ${heapPct}% heap usage - risk of OOM` };
  }

  if (heapPct > 80) {
    return { severity: 'warning', issue: `Memory elevated: ${heapPct}% heap usage` };
  }

  // For more nuanced analysis, use Gemini (but only every few checks to save API calls)
  if (state.checkCount % 3 === 0) {
    try {
      const prompt = `You are monitoring a voice AI agent. Analyze these metrics and respond with ONLY one of:
- "OK" if everything looks normal
- "WARNING: <brief issue>" if something needs attention soon
- "CRITICAL: <brief issue>" if something needs immediate attention

Metrics:
${JSON.stringify(metrics, null, 2)}

Context: Check ${state.checkCount}, consecutive issues: ${state.consecutiveIssues}`;

      const response = await callGeminiRuntime(prompt);
      const trimmed = response.trim().toUpperCase();

      if (trimmed.startsWith('CRITICAL:')) {
        return { severity: 'critical', issue: response.replace(/^CRITICAL:\s*/i, '') };
      }
      if (trimmed.startsWith('WARNING:')) {
        return { severity: 'warning', issue: response.replace(/^WARNING:\s*/i, '') };
      }
    } catch {
      // Gemini unavailable, fall back to local checks only
    }
  }

  return { severity: 'ok', issue: '' };
}

async function generateFerniMessage(
  type: keyof typeof FERNI_ALERT_PROMPTS,
  context: string
): Promise<string> {
  try {
    const prompt = `${FERNI_ALERT_PROMPTS[type]}

Context: ${context}

Write your message now (remember: SHORT, 1-3 sentences max):`;

    const response = await callGeminiRuntime(prompt);
    return response.trim().replace(/^["']|["']$/g, ''); // Remove quotes if present
  } catch {
    // Fallback messages if Gemini is unavailable
    const fallbacks: Record<string, string> = {
      warning: `Hey, I noticed something that might need a look: ${context}. Nothing urgent, but worth checking when you have a moment! 🌿`,
      critical: `Hey, this needs attention soon: ${context}. I'm here to help if you need me! 💚`,
      resolved: `All clear now! Things are back to normal. 🌿✨`,
      checkIn: `Still here, still watching. Everything's running smoothly! 🌿`,
    };
    return fallbacks[type] || context;
  }
}
