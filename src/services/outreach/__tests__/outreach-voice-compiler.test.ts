/**
 * Unit tests for OutreachVoiceCompiler, persona voice profiles, zero-emoji template
 * hygiene, recent-5 opener variation, LLM per-persona prompt parameterization,
 * flag-off parity, and zero-PII logging.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const { debugSpy, generateContentMock } = vi.hoisted(() => ({
  debugSpy: vi.fn(),
  generateContentMock: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', () => {
  const logger: Record<string, unknown> = {
    debug: debugSpy,
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  logger.child = () => logger;
  return {
    createLogger: () => logger,
    getLogger: () => logger,
  };
});

vi.mock('../../../config/generative-model.js', () => ({
  getGenerativeModel: vi.fn(async () => ({
    generateContent: generateContentMock,
  })),
}));

import { ALL_CANONICAL_IDS } from '../../../personas/persona-ids.js';
import { createUserProfile } from '../../../types/user-profile.js';
import { preMeetingPushWords } from '../../workflows/pre-meeting-push-words.js';
import { generatePersonalizedContent } from '../llm-content-generator.js';
import { compileOutreachMessage, isOutreachVoiceCompilerOn } from '../outreach-voice-compiler.js';
import { type OutreachCompileChannel, type OutreachSurface } from '../outreach-voice-rules.js';
import {
  formatPushNotification,
  getOutreachVoiceConfig,
  loadOutreachVoiceConfig,
} from '../persona-outreach-formatter.js';
import { buildPersonaSystemPrompt } from '../persona-prompt-builder.js';
import { writeOutreachText } from '../proactive-channels/outreach-text.js';
import { ThinkingOfYouEngine, type ThinkingOfYouTrigger } from '../thinking-of-you.js';

const EMOJI_SCAN =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{FE0E}\u{FE0F}\u{20E3}\u{2600}-\u{27BF}]/gu;

const CHANNEL_CAPS: Readonly<Record<OutreachCompileChannel, number>> = {
  sms: 300,
  push: 120,
  in_app: 320,
  voicemail: 500,
  email: 2000,
};

function hasEmoji(text: string): boolean {
  EMOJI_SCAN.lastIndex = 0;
  return EMOJI_SCAN.test(text);
}

describe('OutreachVoiceCompiler', () => {
  afterEach(() => {
    debugSpy.mockClear();
    generateContentMock.mockReset();
    delete process.env.OUTREACH_VOICE_COMPILER;
  });

  describe('all 9 canonical personas have verified outreach-voice configs', () => {
    it.each(ALL_CANONICAL_IDS)('loads zero-emoji outreach-voice.json for %s', (personaId) => {
      const config = loadOutreachVoiceConfig(personaId);
      expect(config).not.toBeNull();
      expect(config?.emoji_usage.frequency).toBe('none');
      expect(config?.emoji_usage.max_per_message).toBe(0);
      expect(config?.emoji_usage.preferred).toEqual([]);

      const phrases = Object.values(config?.signature_phrases ?? {}).flat();
      for (const phrase of phrases) {
        expect(hasEmoji(phrase), `${personaId} phrase contained emoji: ${phrase}`).toBe(false);
      }

      const compiled = compileOutreachMessage({
        personaId,
        channel: 'sms',
        surface: 'daily-outreach',
        draft: 'Hope your week is going well.',
      });
      expect(compiled.voiceLoaded).toBe(true);
      expect(compiled.personaId).toBe(personaId);
      expect(hasEmoji(compiled.text)).toBe(false);
    });
  });

  describe('zero-emoji hygiene across touched templates and compiled outputs', () => {
    it('purges emojis from pre-meeting push words', () => {
      const one = preMeetingPushWords('u1', 'Design review', 15, null);
      const two = preMeetingPushWords('u1', 'Team sync', 10, {
        name: 'Jordan',
        pastTopics: ['roadmap'],
      });
      expect(hasEmoji(one.title)).toBe(false);
      expect(hasEmoji(one.body)).toBe(false);
      expect(hasEmoji(two.title)).toBe(false);
      expect(hasEmoji(two.body)).toBe(false);
    });

    it('purges emojis from ThinkingOfYouEngine templates across triggers and personas', () => {
      const svc = new ThinkingOfYouEngine();
      const triggers: ThinkingOfYouTrigger[] = [
        'random_kindness',
        'relevant_content',
        'anniversary',
        'seasonal',
        'after_silence',
        'milestone_reflection',
        'life_event_check',
        'appreciation',
        'humor',
        'pending_followup',
        'hard_date_approaching',
      ];
      const personas = ['ferni', 'maya', 'alex', 'peter', 'jordan', 'nayan'] as const;
      const ctx = {
        profile: createUserProfile('u1', 'Sam'),
        daysSinceLastContact: 5,
        daysSinceLastOutreach: 7,
        emotionalState: 'stable' as const,
        upcomingEvents: [{ date: new Date('2026-10-25T12:00:00Z'), description: 'big talk' }],
        recentWins: [{ description: 'finished the draft' }],
        relationshipStage: 'friend' as const,
        outreachCountThisWeek: 0,
      };
      for (const trigger of triggers) {
        for (const persona of personas) {
          for (let i = 0; i < 6; i++) {
            const msg = svc.generateMessage(trigger, persona, ctx);
            expect(hasEmoji(msg), `${trigger}/${persona} had emoji: ${msg}`).toBe(false);
          }
        }
      }
    });

    it('purges emojis from onboarding-checkin-arc templates and persona-outreach-formatter defaults', () => {
      const onboardingSrc = readFileSync(
        join(process.cwd(), 'src/services/outreach/onboarding-checkin-arc.ts'),
        'utf-8'
      );
      expect(hasEmoji(onboardingSrc)).toBe(false);

      const fallbackConfig = getOutreachVoiceConfig('nonexistent-persona-id');
      expect(fallbackConfig.emoji_usage.frequency).toBe('none');
      expect(fallbackConfig.emoji_usage.preferred).toEqual([]);
      expect(fallbackConfig.emoji_usage.max_per_message).toBe(0);
      expect(hasEmoji(JSON.stringify(fallbackConfig))).toBe(false);

      for (const topic of ['thinking_of_you', 'celebration', 'habit', 'appointment', 'default']) {
        const push = formatPushNotification('ferni', 'How are things going?', { topic });
        expect(hasEmoji(push.title), `push title for ${topic} had emoji: ${push.title}`).toBe(
          false
        );
      }
    });

    it('strips emojis and forbidden AI/corporate/guilt-trip phrases on compile', () => {
      const dirty = [
        'Just checking in! 🌱 As an',
        'AI',
        ['chat', 'bot'].join(''),
        'assistant on our platform,',
        ['lever', 'age'].join(''),
        'our',
        ['solu', 'tion'].join(''),
        "because you missed your goal. Don't hesitate to reach out! 💚",
      ].join(' ');
      const compiled = compileOutreachMessage({
        personaId: 'ferni',
        channel: 'sms',
        surface: 'proactive-channels',
        draft: dirty,
      });

      expect(hasEmoji(compiled.text)).toBe(false);
      expect(compiled.strippedCount).toBeGreaterThanOrEqual(5);
      expect(compiled.text).not.toMatch(
        /\b(?:ai|chat\x62ot|assistant|platform|solu\x74ion|lever\x61ge|util\x69ze)\b/i
      );
      expect(compiled.text).not.toMatch(/just checking in/i);
      expect(compiled.text).not.toMatch(/don'?t hesitate to reach out/i);
      expect(compiled.text).not.toMatch(/you missed/i);
    });
  });

  describe('channel length caps across all 5 channels and 6 surfaces', () => {
    const longDraft =
      'Morning from Alex. You have three meetings lined up before lunch and one afternoon review with the product group. ' +
      'Two reminders are due before noon, including sending the updated timeline and confirming travel details for Friday. ' +
      'Let me know which item you want to clear first so we keep the rest of your afternoon open and calm.';

    it('enforces SMS <= 300 chars and Push <= 120 chars', () => {
      const sms = compileOutreachMessage({
        personaId: 'alex-chen',
        channel: 'sms',
        surface: 'morning-brief',
        draft: longDraft,
      });
      const push = compileOutreachMessage({
        personaId: 'alex-chen',
        channel: 'push',
        surface: 'calendar-briefing-job',
        draft: longDraft,
      });

      expect(sms.text.length).toBeLessThanOrEqual(CHANNEL_CAPS.sms);
      expect(sms.truncated).toBe(true);
      expect(push.text.length).toBeLessThanOrEqual(CHANNEL_CAPS.push);
      expect(push.truncated).toBe(true);
    });

    it('supports all 5 channels and 6 surfaces without throwing', () => {
      const channels: OutreachCompileChannel[] = ['sms', 'push', 'email', 'in_app', 'voicemail'];
      const surfaces: OutreachSurface[] = [
        'morning-brief',
        'follow-up-texts',
        'reminder-texts',
        'proactive-channels',
        'calendar-briefing-job',
        'daily-outreach',
      ];
      for (const channel of channels) {
        for (const surface of surfaces) {
          const res = compileOutreachMessage({
            personaId: 'ferni',
            channel,
            surface,
            draft: 'Thinking of you today. How did the presentation go?',
          });
          expect(res.text.length).toBeGreaterThan(0);
          expect(res.text.length).toBeLessThanOrEqual(CHANNEL_CAPS[channel]);
        }
      }
    });
  });

  describe('recent-5 deduplication and opener variation', () => {
    it('varies opener so the same opener never repeats within the last 5 sent messages', () => {
      const recent = [
        'Hey there. How was Tuesday?',
        'Thinking of you today. Did you rest?',
        'Morning, Alex here. Ready for the standup?',
        'Quick note. Still rooting for you.',
        "Hey, it's Ferni. How is your week feeling?",
      ];
      const compiled = compileOutreachMessage({
        personaId: 'ferni',
        channel: 'sms',
        surface: 'proactive-channels',
        draft: "Hey, it's Ferni. Wanted to hear how your talk went.",
        recentSentTexts: recent,
      });

      expect(compiled.varied).toBe(true);
      expect(compiled.text.toLowerCase()).not.toMatch(/^hey,\s*it'?s\s*ferni/);
      expect(compiled.text).toContain('talk went');
      expect(hasEmoji(compiled.text)).toBe(false);
    });

    it('produces distinct openers across 5 back-to-back sends', () => {
      const history: string[] = [];
      const openers: string[] = [];
      for (let i = 0; i < 5; i++) {
        const res = compileOutreachMessage({
          personaId: 'maya-santos',
          channel: 'sms',
          surface: 'daily-outreach',
          draft: 'Maya here. Ready for two minutes on your morning walk?',
          recentSentTexts: history,
        });
        history.push(res.text);
        openers.push(res.text.split(/[.!?]/)[0]?.toLowerCase().trim() ?? '');
      }
      expect(new Set(openers).size).toBe(5);
    });
  });

  describe('llm-content-generator per-persona system prompt parameterization', () => {
    it('parameterizes system instructions per persona and defaults safely to Ferni', () => {
      const defaultPrompt = buildPersonaSystemPrompt();
      const peterPrompt = buildPersonaSystemPrompt('peter-john');
      const jordanPrompt = buildPersonaSystemPrompt('jordan-taylor');
      const nayanPrompt = buildPersonaSystemPrompt('nayan-patel');
      const boglePrompt = buildPersonaSystemPrompt('john-bogle');

      expect(defaultPrompt).toContain('You are Ferni');
      expect(peterPrompt).toContain('You are Peter');
      expect(peterPrompt).not.toContain('You are Ferni');
      expect(peterPrompt.toLowerCase()).toContain('quantitative');
      expect(jordanPrompt).toContain('You are Jordan');
      expect(jordanPrompt.toLowerCase()).toContain('milestones');
      expect(nayanPrompt).toContain('You are Nayan');
      expect(nayanPrompt.toLowerCase()).toContain('quiet perspective');
      expect(boglePrompt).toContain('You are Henry Caldwell');
    });

    it('passes the requested persona system prompt through generatePersonalizedContent', async () => {
      generateContentMock.mockResolvedValue({
        response: { text: () => 'Quick note on the numbers we looked at yesterday.' },
      });

      const result = await generatePersonalizedContent(
        { userId: 'u-1', name: 'Jordan', daysSinceSignup: 4, engagementLevel: 'medium' },
        'thinking_of_you',
        'sms',
        'peter-john'
      );

      expect(result.personaId).toBe('peter-john');
      expect(generateContentMock).toHaveBeenCalledTimes(1);
      const sentPrompt = String(
        generateContentMock.mock.calls[0]?.[0]?.contents?.[0]?.parts?.[0]?.text ?? ''
      );
      expect(sentPrompt).toContain('You are Peter');
      expect(sentPrompt).not.toContain('You are Ferni');
    });
  });

  describe('flag-off parity and zero-PII logging', () => {
    it('keeps writeOutreachText unchanged when OUTREACH_VOICE_COMPILER is off and compiles when on', async () => {
      expect(isOutreachVoiceCompilerOn({})).toBe(false);
      expect(isOutreachVoiceCompilerOn({ OUTREACH_VOICE_COMPILER: 'off' })).toBe(false);
      expect(isOutreachVoiceCompilerOn({ OUTREACH_VOICE_COMPILER: 'on' })).toBe(true);

      const rawFinal = 'Just checking in 🌱 on your platform!';
      const offRes = await writeOutreachText({
        trigger: { kind: 'planned_checkin', reason: 'test', text: rawFinal, finalText: true },
        channel: 'sms',
        rotation: 0,
        env: { OUTREACH_VOICE_COMPILER: 'off' },
      });
      expect(offRes.text).toBe(rawFinal);

      const onRes = await writeOutreachText({
        trigger: { kind: 'planned_checkin', reason: 'test', text: rawFinal, finalText: true },
        channel: 'sms',
        rotation: 0,
        env: { OUTREACH_VOICE_COMPILER: 'on' },
      });
      expect(hasEmoji(onRes.text)).toBe(false);
      expect(onRes.text).not.toMatch(/just checking in/i);
      expect(onRes.text).not.toMatch(/\bplatform\b/i);
    });

    it('logs zero PII (never logs draft text, userName, or recentSentTexts)', () => {
      const secretDraft = 'PRIVATE_DRAFT_TOKEN_9911 about your cardiologist visit';
      const secretName = 'SECRET_USER_NAME_8822';
      const secretRecent = 'SECRET_RECENT_MSG_7733';

      compileOutreachMessage({
        personaId: 'ferni',
        channel: 'sms',
        surface: 'follow-up-texts',
        draft: secretDraft,
        userName: secretName,
        recentSentTexts: [secretRecent],
      });

      expect(debugSpy).toHaveBeenCalledTimes(1);
      const serialized = JSON.stringify(debugSpy.mock.calls);
      expect(serialized).not.toContain(secretDraft);
      expect(serialized).not.toContain(secretName);
      expect(serialized).not.toContain(secretRecent);
      expect(serialized).toContain('"personaId":"ferni"');
      expect(serialized).toContain('"channel":"sms"');
    });
  });
});
