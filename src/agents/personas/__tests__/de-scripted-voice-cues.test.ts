/**
 * Behavioral tests for DE_SCRIPTED_VOICE_CUES (#6065):
 * - pause-request: removes verbatim "Sure, take your time." while keeping withPauseReplyCap active
 * - correction-repair: activates script-free notes without "Ah, my mistake." or Denver sister quote
 * - turn-extras: removes verbatim "hm, let me think", "okay, so", "Wait, Biscuit's the dog?", "um"/"uh"
 * - silence in full mode: uses the one character silence note, and only where the template would speak
 */
import { describe, expect, it } from 'vitest';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { pauseRequestNote, withPauseReplyCap } from '../pause-request.js';
import { correctionNotesFor } from '../correction-repair.js';
import { extrasFor } from '../turn-extras.js';
import { silenceResponseInstructions } from '../../voice-agent/character-silence.js';
import type { PersonaConfig } from '../../../personas/types.js';

describe('DE_SCRIPTED_VOICE_CUES', () => {
  it('pause-request: removes stock quote when on and still caps reply to first sentence', async () => {
    const offNote = pauseRequestNote('Hold on, let me think.', {
      PAUSE_REQUEST_WAIT: 'on',
      DE_SCRIPTED_VOICE_CUES: 'off',
    });
    expect(offNote).toContain('Sure, take your time.');

    const onNote = pauseRequestNote('Hold on, let me think.', {
      PAUSE_REQUEST_WAIT: 'on',
      DE_SCRIPTED_VOICE_CUES: 'on',
    });
    expect(onNote).toContain('own voice');
    expect(onNote).not.toContain('Sure, take your time.');

    const stream = new ReadableStream<string>({
      start(c) {
        c.enqueue('Take all the time you need. ');
        c.enqueue('By the way, what did you decide about Tuesday?');
        c.close();
      },
    });
    const capped = await withPauseReplyCap(
      stream,
      { items: [{ type: 'message', role: 'user', content: ['Hold on.', onNote] }] },
      { PAUSE_REQUEST_WAIT: 'on', DE_SCRIPTED_VOICE_CUES: 'on' }
    );
    let out = '';
    for await (const chunk of capped as unknown as AsyncIterable<string>) {
      out += chunk;
    }
    expect(out).toBe('Take all the time you need.');
  });

  it('correction-repair: strips stock quotes when DE_SCRIPTED_VOICE_CUES=on', () => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'assistant', content: 'You mentioned your sister lives in Denver.' });
    ctx.addMessage({ role: 'user', content: 'My brother, not my sister.' });

    const offNote = correctionNotesFor(ctx, {}, { REPAIR_MODE: 'on', FRIEND_REPAIR: 'on' });
    expect(offNote).toContain('Denver');

    const onNote = correctionNotesFor(
      ctx,
      {},
      { REPAIR_MODE: 'on', FRIEND_REPAIR: 'on', DE_SCRIPTED_VOICE_CUES: 'on' }
    );
    expect(onNote).toContain('Own it in one short line');
    expect(onNote).not.toContain('Denver');
    expect(onNote).not.toContain('Ah, my mistake.');
  });

  it('turn-extras: removes verbatim stock examples for think-aloud, curious-one, and filler when on', () => {
    const offThink = extrasFor(
      'Can you help me plan this?',
      'request',
      'answer',
      false,
      () => 0.01,
      {
        DE_SCRIPTED_VOICE_CUES: 'off',
      }
    );
    expect(offThink.lines.join(' ')).toContain('hm, let me think');
    expect(offThink.lines.join(' ')).toContain('"um"');

    const onThink = extrasFor(
      'Can you help me plan this?',
      'request',
      'answer',
      false,
      () => 0.01,
      {
        DE_SCRIPTED_VOICE_CUES: 'on',
      }
    );
    expect(onThink.fired).toContain('think_aloud');
    expect(onThink.fired).toContain('filler');
    expect(onThink.lines.join(' ')).not.toContain('hm, let me think');
    expect(onThink.lines.join(' ')).not.toContain('"um"');

    const onCurious = extrasFor('I took my dog to the park.', 'share', 'one', false, () => 0.01, {
      DE_SCRIPTED_VOICE_CUES: 'on',
    });
    expect(onCurious.fired).toContain('curious_one');
    expect(onCurious.shapeLine).not.toContain('Biscuit');
  });

  describe('silence in full mode', () => {
    const maya = { id: 'maya-santos', name: 'Maya' } as PersonaConfig;
    const context = {
      silenceDurationSeconds: 18,
      lastUserMessage: 'Still thinking through the move.',
      recentEmotionalTone: 'neutral' as const,
      wasDiscussingTopic: 'moving',
      topicsDiscussed: ['moving'],
      turnCount: 6,
      isMusicPlaying: false,
    };
    const characterNote = silenceResponseInstructions(maya, context, true).instructions;

    it('off: keeps the template result, no note and a spoken fallback', () => {
      const off = silenceResponseInstructions(maya, context, false, {
        DE_SCRIPTED_VOICE_CUES: 'off',
      });
      expect(off.instructions).toBe('');
      expect(off.fallback).not.toBe('');
    });

    it('on: uses the one character silence note, bracketed, with no question and no canned line', () => {
      const on = silenceResponseInstructions(maya, context, false, {
        DE_SCRIPTED_VOICE_CUES: 'on',
      });
      expect(on.instructions).toBe(characterNote);
      expect(on.instructions.startsWith('[')).toBe(true);
      expect(on.instructions.endsWith(']')).toBe(true);
      expect(on.instructions).not.toContain('?');
      expect(on.fallback).toBe('');

      const heavy = silenceResponseInstructions(
        maya,
        { ...context, recentEmotionalTone: 'heavy' },
        false,
        { DE_SCRIPTED_VOICE_CUES: 'on' }
      );
      expect(heavy.instructions).toBe(characterNote);
      expect(heavy.instructions).not.toContain('?');
    });

    it('on: a silence the template blocks stays silent', () => {
      const blocked = silenceResponseInstructions(
        maya,
        { ...context, isMusicPlaying: true, silenceDurationSeconds: 10 },
        false,
        { DE_SCRIPTED_VOICE_CUES: 'on' }
      );
      expect(blocked.instructions).toBe('');
      expect(blocked.fallback).toBe('');
    });
  });
});
