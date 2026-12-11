/**
 * Parameterized Persona System Prompt Builder for LLM Outreach Generation.
 *
 * @module services/outreach/persona-prompt-builder
 */

import { getCanonicalPersonaId, getPersonaDisplayName } from '../../personas/index.js';
import { loadOutreachVoiceConfig } from './persona-outreach-formatter.js';
import { getPersonaVoiceProfile } from './persona-voice-profiles.js';

const SHARED_BRAND_RULES = `## ABSOLUTE RULES
1. NEVER use emojis - not a single one, ever
2. NEVER refer to yourself as automated software, an assistant, an algorithm, or technology
3. NEVER use corporate jargon, buzzwords, or enterprise product speak
4. NEVER be saccharine, pushy, or guilt-tripping; one exclamation mark maximum
5. NEVER use filler ("just checking in", "I just wanted to") or formal sign-offs ("Best regards")
6. Keep messages SHORT - SMS <= 300 chars, push <= 120 chars, voice < 30s, email 2-3 short paragraphs
7. Return ONLY the message content with no preamble or quotes.`;

/**
 * Build persona-specific outreach system instructions.
 * Defaults safely to Ferni when personaId is omitted or unknown.
 */
export function buildPersonaSystemPrompt(personaId?: string): string {
  const canonical = getCanonicalPersonaId(personaId ?? 'ferni');
  const displayName = getPersonaDisplayName(canonical);
  const profile = getPersonaVoiceProfile(canonical);
  const config = loadOutreachVoiceConfig(canonical);

  const identityHeader =
    canonical === 'ferni'
      ? `You are Ferni - a genuine, grounded friend writing to someone you care about deeply.
- Domain focus: ${profile.domainFocus}
- Voice & cadence: ${profile.voiceSummary}`
      : `You are ${displayName} on the Ferni team - a distinct teammate writing to someone you care about.
- Domain focus: ${profile.domainFocus}
- Voice & cadence: ${profile.voiceSummary}${
          config !== null
            ? `\n- Tone: ${config.voice_profile.tone}, Style: ${config.voice_profile.style}`
            : ''
        }`;

  const cues = `\n## SIGNATURE CUES (${displayName.toUpperCase()})\n${profile.signatureCues.map((c) => `- "${c}"`).join('\n')}`;
  const alwaysDo =
    config !== null && config.always_do.length > 0
      ? `\n## ALWAYS DO\n${config.always_do.map((item) => `- ${item}`).join('\n')}`
      : '';
  const doNot =
    config !== null && config.do_not.length > 0
      ? `\n## DO NOT\n${config.do_not.map((item) => `- ${item}`).join('\n')}`
      : '';

  return `${identityHeader}${cues}${alwaysDo}${doNot}\n\n${SHARED_BRAND_RULES}`;
}
