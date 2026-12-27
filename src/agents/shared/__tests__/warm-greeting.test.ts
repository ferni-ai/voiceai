import { ReadableStream } from 'node:stream/web';
import type { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createContinuationTTS } from '../../../speech/tts-gateway/continuation-tts.js';
import type { ReplyStream } from '../../../speech/tts-gateway/providers/cartesia-reply-stream.js';
import { prosodyTags } from '../../../speech/tts-gateway/providers/cartesia.js';
import { getSSMLProcessor } from '../../../speech/tts-gateway/ssml/processor.js';
import { generateContextAwareGreeting, generateWarmGreeting } from '../warm-greeting.js';
import { buildProfiledPersonaGreeting } from '../warm-greeting-persona-profiles.js';

const ISOLATED_NAME = /<break[^>]*\/>\s*(?:<[^>]+>)*Seth[.!]/i;
const EMOTION_OR_SPEED_ON_STANDALONE_NAME = /<(?:speed|emotion)[^>]*\/>Seth\./i;

describe('warm-greeting name integration', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['ferni', 'alex-chen', 'maya-santos', 'jordan-taylor', 'peter-john', 'nayan-patel'])(
    '%s folds the caller name into the opener without standalone breaks or tag switches',
    (personaId) => {
      // Force full humanized mode (> 0.3 / 0.25) while hitting name inclusion on several draws.
      const samples: string[] = [];
      for (let i = 0; i < 40; i++) {
        samples.push(
          generateContextAwareGreeting(personaId, {
            userName: 'Seth',
            relationshipStage: 'trusted_advisor',
            hour: 9,
          })
        );
      }
      for (const greeting of samples) {
        expect(greeting).not.toMatch(ISOLATED_NAME);
        expect(greeting).not.toMatch(EMOTION_OR_SPEED_ON_STANDALONE_NAME);
      }
    }
  );

  it('normalizes ALL-CAPS userName when folded into the opener', () => {
    let sawName = false;
    for (let i = 0; i < 60; i++) {
      const greeting = generateContextAwareGreeting('ferni', {
        userName: 'SETH',
        relationshipStage: 'trusted_advisor',
        hour: 9,
      });
      expect(greeting).not.toContain('SETH');
      if (greeting.includes('Seth')) sawName = true;
    }
    expect(sawName).toBe(true);
  });

  it('does not trigger a mid-greeting Cartesia context reset on the caller name', async () => {
    const processor = getSSMLProcessor();
    let opened = 0;
    const makeReply = (): ReplyStream => ({
      push: () => undefined,
      end: () => undefined,
      cancel: () => undefined,
      async *[Symbol.asyncIterator]() {},
    });

    // Pick a Ferni greeting that includes Seth and feed it through createContinuationTTS.
    let greeting = '';
    for (let i = 0; i < 80 && !greeting.includes('Seth'); i++) {
      greeting = generateContextAwareGreeting('ferni', {
        userName: 'Seth',
        relationshipStage: 'trusted_advisor',
        hour: 9,
      });
    }
    expect(greeting).toContain('Seth');

    const textStream = new ReadableStream<string>({
      start(c) {
        c.enqueue(greeting);
        c.close();
      },
    });
    const stream = createContinuationTTS({
      textStream,
      reply: makeReply(),
      openReply: () => {
        opened++;
        return makeReply();
      },
      sanitize: (chunk) => {
        const r = processor.parse(chunk);
        return { text: r.cleanText.trim(), prosody: r.prosody };
      },
      openingTags: prosodyTags,
      toFrames: () => [] as AudioFrame[],
      onFirstAudio: () => undefined,
      onError: (e) => {
        throw e;
      },
    });
    for await (const _ of stream) {
      /* drain */
    }
    expect(opened).toBe(0);
  });
});

describe('warm-greeting prototype-name persona lookup', () => {
  it.each(['toString', 'constructor', '__proto__', 'hasOwnProperty'])(
    'ignores inherited Object.prototype key %s without throwing',
    (personaId) => {
      expect(buildProfiledPersonaGreeting(personaId, 9, { hour: 9 })).toBeNull();
      expect(() => generateWarmGreeting(personaId, { hour: 9 })).not.toThrow();
    }
  );
});
