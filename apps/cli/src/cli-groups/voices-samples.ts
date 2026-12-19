/**
 * Landing-page voice sample generation via Cartesia TTS and humanization pipeline.
 */

import { join } from 'path';
import { colors, execCommand, icons, log, PROJECT_ROOT } from './shared.js';

interface PersonaSampleConfig {
  canonicalId: string;
  displayName: string;
  role: string;
  emotion: string;
  agentIntent: string;
}

const PERSONA_CONFIG: Record<string, PersonaSampleConfig> = {
  ferni: {
    canonicalId: 'ferni',
    displayName: 'Ferni',
    role: 'Life Coach',
    emotion: 'warm',
    agentIntent: 'empathizing',
  },
  maya: {
    canonicalId: 'maya-santos',
    displayName: 'Maya',
    role: 'Habit Architect',
    emotion: 'encouraging',
    agentIntent: 'coaching',
  },
  peter: {
    canonicalId: 'peter-john',
    displayName: 'Peter',
    role: 'Research Guide',
    emotion: 'curious',
    agentIntent: 'exploring',
  },
  alex: {
    canonicalId: 'alex-chen',
    displayName: 'Alex',
    role: 'Communications Coach',
    emotion: 'supportive',
    agentIntent: 'guiding',
  },
  jordan: {
    canonicalId: 'jordan-taylor',
    displayName: 'Jordan',
    role: 'Celebration Catalyst',
    emotion: 'excited',
    agentIntent: 'celebrating',
  },
  nayan: {
    canonicalId: 'nayan-patel',
    displayName: 'Nayan',
    role: 'Wisdom Guide',
    emotion: 'contemplative',
    agentIntent: 'reflecting',
  },
};

const VOICE_SAMPLES: Record<string, { response: string; persona: string }> = {
  stress: {
    response:
      "I hear that. Overwhelm is heavy. Before we try to fix anything, what's weighing on you most right now? Sometimes just naming it helps.",
    persona: 'ferni',
  },
  habits: {
    response:
      "Here's the plan: make it embarrassingly small. Want to exercise? Start with putting on your shoes. That's it. Once that's automatic, we build. What habit are we working on?",
    persona: 'maya',
  },
  relationship: {
    response:
      "That takes courage. Let's find the right words. What's the core thing you need them to understand? We can practice it together until it feels right.",
    persona: 'alex',
  },
  decision: {
    response:
      "Interesting. Being stuck usually tells us something. Let's explore both paths—what do you gain and what do you risk with each? Sometimes the answer's already there.",
    persona: 'peter',
  },
  meaning: {
    response:
      "That's worth sitting with. Going through the motions often means something deeper is asking for attention. What would a day that felt meaningful actually look like?",
    persona: 'nayan',
  },
  celebration: {
    response:
      "Wait—you got the promotion? That's huge! Let's not skip past this. You worked for this. What would celebrating actually look like? You deserve to feel this.",
    persona: 'jordan',
  },
  'career-advice': {
    response:
      "That fear makes sense. Career changes are big. What is it specifically—the uncertainty, leaving something familiar, or something else? Let's sit with that together.",
    persona: 'ferni',
  },
  sleep: {
    response:
      "I'm here. 3am thoughts hit different. You don't have to figure anything out right now. Just tell me what's keeping you up. Sometimes that's enough.",
    persona: 'ferni',
  },
};

export async function generateVoiceSamples(): Promise<void> {
  console.log(`${colors.bold}Generating Landing Page Voice Samples${colors.reset}\n`);
  console.log(
    `${colors.dim}Using Ferni's full persona pipeline with humanization${colors.reset}\n`
  );

  const apiKey = process.env.CARTESIA_API_KEY;
  if (!apiKey) {
    log.error('CARTESIA_API_KEY environment variable not set');
    log.info('Add it to your .env file or run: export CARTESIA_API_KEY="your-key"');
    return;
  }

  const { getVoiceIdForPersona, CARTESIA_MODEL, CARTESIA_API_VERSION } =
    await import('../../../../src/config/voice-ids.js');
  const { addBreathGroupPauses } =
    await import('../../../../src/speech/advanced-humanization/index.js');

  const outputDir = join(PROJECT_ROOT, 'promo', 'ferni-website', 'src', 'audio', 'samples');
  execCommand(`mkdir -p "${outputDir}"`);

  console.log(`${colors.bold}Platform Features:${colors.reset}`);
  console.log(`  ${icons.bullet} Voice IDs from persona registry`);
  console.log(`  ${icons.bullet} Advanced humanization pipeline`);
  console.log(`  ${icons.bullet} Breath group pauses`);
  console.log(`  ${icons.bullet} Cartesia ${CARTESIA_MODEL}`);

  console.log(`\n${colors.bold}Personas:${colors.reset}`);
  for (const config of Object.values(PERSONA_CONFIG)) {
    const voiceId = getVoiceIdForPersona(config.canonicalId);
    console.log(
      `  ${colors.cyan}${config.displayName}${colors.reset} (${config.role}): ${voiceId.substring(0, 8)}...`
    );
  }

  const samples = Object.entries(VOICE_SAMPLES);
  let successCount = 0;
  let failCount = 0;

  console.log(
    `\n${colors.bold}Generating ${samples.length} humanized voice samples...${colors.reset}`
  );

  for (const [sampleId, sample] of samples) {
    const personaConfig = PERSONA_CONFIG[sample.persona] || PERSONA_CONFIG.ferni;
    const voiceId = getVoiceIdForPersona(personaConfig.canonicalId);
    console.log(`\n  ${colors.cyan}🎤 ${sampleId}${colors.reset} → ${personaConfig.displayName}`);

    try {
      const humanizedText = addBreathGroupPauses(sample.response, {
        enabled: true,
        shortPause: 120,
        mediumPause: 220,
        longPause: 350,
      });
      console.log(`    ${colors.dim}Humanized: +pauses at breath groups${colors.reset}`);

      const response = await fetch('https://api.cartesia.ai/tts/bytes', {
        method: 'POST',
        headers: {
          'X-API-Key': apiKey,
          'Cartesia-Version': CARTESIA_API_VERSION,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model_id: CARTESIA_MODEL,
          transcript: humanizedText,
          voice: { mode: 'id', id: voiceId },
          output_format: { container: 'mp3', sample_rate: 44100, bit_rate: 128000 },
          language: 'en',
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.log(`    ${colors.red}${icons.error}${colors.reset} API error: ${response.status}`);
        log.step(errorText.substring(0, 100));
        failCount++;
        continue;
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      const outputPath = join(outputDir, `${sampleId}.mp3`);
      const { writeFileSync } = await import('fs');
      writeFileSync(outputPath, buffer);

      const durationEstimate = Math.ceil(sample.response.split(' ').length / 2.5);
      console.log(
        `    ${colors.green}${icons.success}${colors.reset} Saved (${(buffer.length / 1024).toFixed(1)}KB, ~${durationEstimate}s)`
      );
      successCount++;
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (error) {
      console.log(`    ${colors.red}${icons.error}${colors.reset} Failed: ${error}`);
      failCount++;
    }
  }

  console.log('\n' + '═'.repeat(50));
  log.success(`Generated: ${successCount}/${samples.length} samples`);
  if (failCount > 0) log.warn(`Failed: ${failCount} samples`);
  console.log();
  log.info(`Output: ${outputDir}`);
  console.log();
  log.info('Next steps:');
  console.log(`  1. Review samples: ${colors.cyan}open ${outputDir}${colors.reset}`);
  console.log(`  2. Merge to main; deploy-firebase.yml deploys the landing page`);
}
