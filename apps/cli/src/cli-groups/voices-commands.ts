/**
 * Voice/TTS management and live voice conversation commands.
 */

import { spawnSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import { colors, execCommand, icons, log, PROJECT_ROOT, Spinner } from './shared.js';
import { generateVoiceSamples } from './voices-samples.js';

function listConfiguredVoices(): void {
  console.log(`${colors.bold}Configured Voices:${colors.reset}\n`);
  const personaDir = join(PROJECT_ROOT, 'src', 'personas', 'bundles');
  const personas = execCommand(`ls -d ${personaDir}/*/ 2>/dev/null | xargs -I{} basename {}`);

  if (personas) {
    for (const persona of personas.split('\n').filter(Boolean)) {
      const manifestPath = join(personaDir, persona, 'persona.manifest.json');
      try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
        if (manifest.voice) {
          console.log(`  ${colors.cyan}${persona}:${colors.reset}`);
          console.log(`    Provider: ${manifest.voice.provider || 'cartesia'}`);
          console.log(`    Voice ID: ${manifest.voice.id || 'default'}`);
          if (manifest.voice.name) console.log(`    Name: ${manifest.voice.name}`);
        }
      } catch {
        // Skip if no manifest
      }
    }
  }

  console.log();
  console.log(`  ${colors.bold}Available Providers:${colors.reset}`);
  console.log(`    ${icons.bullet} Cartesia (default)`);
  console.log(`    ${icons.bullet} ElevenLabs`);
  console.log(`    ${icons.bullet} OpenAI TTS`);
}

function validateVoiceConfigs(): void {
  console.log(`${colors.bold}Validating voice configurations...${colors.reset}\n`);
  const envVars = ['CARTESIA_API_KEY', 'ELEVENLABS_API_KEY'];
  let hasVoiceProvider = false;

  for (const envVar of envVars) {
    if (process.env[envVar]) {
      console.log(`  ${colors.green}${icons.success}${colors.reset} ${envVar} configured`);
      hasVoiceProvider = true;
    } else {
      console.log(`  ${colors.dim}${icons.bullet}${colors.reset} ${envVar} not set`);
    }
  }

  console.log();
  if (hasVoiceProvider) {
    log.success('Voice provider configured');
  } else {
    log.warn('No voice provider API key found');
    log.info('Set CARTESIA_API_KEY or ELEVENLABS_API_KEY in .env');
  }

  console.log();
  console.log(`${colors.bold}Persona Voice Configs:${colors.reset}\n`);

  const personaDir = join(PROJECT_ROOT, 'src', 'personas', 'bundles');
  const personas = execCommand(`ls -d ${personaDir}/*/ 2>/dev/null | xargs -I{} basename {}`);
  let allValid = true;

  for (const persona of personas.split('\n').filter(Boolean)) {
    const manifestPath = join(personaDir, persona, 'persona.manifest.json');
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      if (manifest.voice?.id) {
        console.log(
          `  ${colors.green}${icons.success}${colors.reset} ${persona}: ${manifest.voice.id}`
        );
      } else {
        console.log(
          `  ${colors.yellow}${icons.warning}${colors.reset} ${persona}: No voice configured`
        );
        allValid = false;
      }
    } catch {
      console.log(`  ${colors.dim}${icons.bullet}${colors.reset} ${persona}: No manifest`);
    }
  }

  console.log();
  if (allValid) log.success('All personas have voice configurations');
}

export async function handleVoices(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';
  log.header(`🎤 Voice/TTS Management`);

  if (subcommand === 'list') listConfiguredVoices();

  if (subcommand === 'preview') {
    const voiceId = args[1];
    if (!voiceId) {
      log.error('Please specify a voice ID to preview');
      log.info('Usage: ferni voices preview <voice-id>');
      return;
    }
    log.info(`Voice preview for: ${voiceId}`);
    log.info('Voice preview feature requires API integration');
    console.log();
    console.log(`  ${colors.cyan}To preview voices:${colors.reset}`);
    console.log(`    Cartesia: https://play.cartesia.ai/`);
    console.log(`    ElevenLabs: https://elevenlabs.io/voice-library`);
  }

  if (subcommand === 'test') {
    console.log(`${colors.bold}Testing voice synthesis...${colors.reset}\n`);
    const spinner = new Spinner('Running voice validation...');
    spinner.start();
    const result = spawnSync('npm', ['run', 'validate', 'voices'], {
      cwd: PROJECT_ROOT,
      stdio: 'pipe',
      shell: true,
    });
    spinner.stop(result.status === 0);
    if (result.status !== 0) {
      console.log(result.stdout?.toString() || result.stderr?.toString());
    } else {
      log.success('Voice validation passed');
    }
  }

  if (subcommand === 'compare') {
    const voice1 = args[1];
    const voice2 = args[2];
    if (!voice1 || !voice2) {
      log.info('Voice comparison tool');
      console.log();
      console.log(`  ${colors.cyan}Usage:${colors.reset} ferni voices compare <voice1> <voice2>`);
      console.log();
      console.log(`  This will generate audio samples from both voices`);
      console.log(`  for A/B comparison testing.`);
      return;
    }
    log.info(`Comparing voices: ${voice1} vs ${voice2}`);
    log.warn('Voice comparison requires API integration');
  }

  if (subcommand === 'validate') validateVoiceConfigs();
  if (subcommand === 'generate-samples') await generateVoiceSamples();
}

export async function handleVoice(args: string[]): Promise<void> {
  const { handleVoiceLive } = await import('../features/voice/voice-live.js');
  await handleVoiceLive(args);
}
