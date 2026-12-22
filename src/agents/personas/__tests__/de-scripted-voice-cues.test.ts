/**
 * Behavioral tests for DE_SCRIPTED_VOICE_CUES (#6065):
 * - pause-request: removes verbatim "Sure, take your time." while keeping withPauseReplyCap active
 * - correction-repair: activates script-free notes without "Ah, my mistake." or Denver sister quote
 * - turn-extras: removes verbatim "hm, let me think", "okay, so", "Wait, Biscuit's the dog?", "um"/"uh"
 * - meaningful-silence/llm-instructions: restores example-free persona-aware LLM instructions
 * - model-base-instructions-ftis.md: removes contradictory stock clichés
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { pauseRequestNote, withPauseReplyCap } from '../pause-request.js';
import { correctionNotesFor } from '../correction-repair.js';
import { extrasFor } from '../turn-extras.js';
import { llmSilenceOps } from '../../../personas/meaningful-silence/llm-instructions.js';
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

  it('meaningful-silence: returns empty instructions when off, organic persona-aware instructions when on', () => {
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

    const off = llmSilenceOps.buildSync(maya, context, { DE_SCRIPTED_VOICE_CUES: 'off' });
    expect(off.instructions).toBe('');

    const on = llmSilenceOps.buildSync(maya, context, { DE_SCRIPTED_VOICE_CUES: 'on' });
    expect(on.instructions).toContain('Maya');
    expect(on.instructions).not.toContain('That landed.');
    expect(on.instructions).not.toContain('How did that feel?');
    expect(on.instructions).not.toMatch(/["“”]/);

    const heavyOn = llmSilenceOps.buildSync(
      maya,
      { ...context, recentEmotionalTone: 'heavy' },
      { DE_SCRIPTED_VOICE_CUES: 'on' }
    );
    expect(heavyOn.instructions).toContain('no question');
  });

  it('model-base-instructions-ftis.md has no contradictory stock phrases', () => {
    const prompt = readFileSync(
      'src/personas/bundles/shared/model-base-instructions-ftis.md',
      'utf8'
    );
    expect(prompt).not.toContain('- "Sure thing!"');
    expect(prompt).not.toContain('Ugh. That sounds exhausting.');
    expect(prompt).not.toContain('- "Does that land?"');
  });
});
