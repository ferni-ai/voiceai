/**
 * External service integrations check command.
 */

import { Spinner, colors, execCommandWithStatus, log } from './shared.js';

export async function handleIntegrations(args: string[]): Promise<void> {
  const subcommand = args[0] || 'check';

  log.header(`🔗 Integration Health Checks`);

  interface IntegrationCheck {
    name: string;
    envVar: string;
    testCmd?: string;
    testUrl?: string;
  }

  const integrations: Record<string, IntegrationCheck> = {
    livekit: {
      name: 'LiveKit',
      envVar: 'LIVEKIT_API_KEY',
      testUrl: process.env.LIVEKIT_URL,
    },
    cartesia: {
      name: 'Cartesia TTS',
      envVar: 'CARTESIA_API_KEY',
      testUrl: 'https://api.cartesia.ai/voices',
    },
    gemini: {
      name: 'Google Gemini',
      envVar: 'GOOGLE_API_KEY',
      testUrl: 'https://generativelanguage.googleapis.com',
    },
    stripe: {
      name: 'Stripe',
      envVar: 'STRIPE_SECRET_KEY',
      testUrl: 'https://api.stripe.com/v1/balance',
    },
    firebase: {
      name: 'Firebase',
      envVar: 'GOOGLE_APPLICATION_CREDENTIALS',
    },
    elevenlabs: {
      name: 'ElevenLabs',
      envVar: 'ELEVENLABS_API_KEY',
      testUrl: 'https://api.elevenlabs.io/v1/voices',
    },
    openai: {
      name: 'OpenAI',
      envVar: 'OPENAI_API_KEY',
      testUrl: 'https://api.openai.com/v1/models',
    },
    anthropic: {
      name: 'Anthropic',
      envVar: 'ANTHROPIC_API_KEY',
    },
    spotify: {
      name: 'Spotify',
      envVar: 'SPOTIFY_CLIENT_ID',
    },
    twilio: {
      name: 'Twilio',
      envVar: 'TWILIO_ACCOUNT_SID',
    },
  };

  const checkIntegration = async (key: string, integration: IntegrationCheck): Promise<boolean> => {
    const hasKey = !!process.env[integration.envVar];

    if (!hasKey) {
      console.log(
        `  ${colors.dim}○${colors.reset} ${integration.name}: ${colors.dim}not configured${colors.reset}`
      );
      return false;
    }

    if (integration.testUrl) {
      const spinner = new Spinner(`Checking ${integration.name}...`);
      spinner.start();

      const result = execCommandWithStatus(
        `curl -s -o /dev/null -w "%{http_code}" "${integration.testUrl}" --max-time 5 2>/dev/null`
      );
      const success =
        result.output.startsWith('2') ||
        result.output.startsWith('3') ||
        result.output === '401' ||
        result.output === '403';

      spinner.stop(success);
      if (!success) {
        console.log(`    ${colors.dim}HTTP ${result.output || 'timeout'}${colors.reset}`);
      }
      return success;
    } else {
      console.log(
        `  ${colors.green}✓${colors.reset} ${integration.name}: ${colors.dim}API key configured${colors.reset}`
      );
      return true;
    }
  };

  if (subcommand === 'check' || subcommand === 'all') {
    console.log(`${colors.bold}Checking all integrations...${colors.reset}\n`);

    let configured = 0;
    let healthy = 0;

    for (const [key, integration] of Object.entries(integrations)) {
      if (process.env[integration.envVar]) {
        configured++;
        const success = await checkIntegration(key, integration);
        if (success) healthy++;
      } else {
        console.log(
          `  ${colors.dim}○${colors.reset} ${integration.name}: ${colors.dim}not configured${colors.reset}`
        );
      }
    }

    console.log();
    console.log(
      `  ${colors.bold}Summary:${colors.reset} ${healthy}/${configured} healthy, ${Object.keys(integrations).length - configured} not configured`
    );
  } else if (integrations[subcommand]) {
    const integration = integrations[subcommand];
    console.log(`${colors.bold}Checking ${integration.name}...${colors.reset}\n`);
    await checkIntegration(subcommand, integration);
  } else {
    log.error(`Unknown integration: ${subcommand}`);
    log.info(`Available: ${Object.keys(integrations).join(', ')}, check, all`);
  }
}
