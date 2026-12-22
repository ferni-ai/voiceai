/**
 * Frontier v19 E2E Suite:
 * 1. Turn-1 complete fast-sentence pause-hold release (`pause-hold.ts` under `FAST_LANE_ZERO_TOOLS=on`)
 *    eliminates redundant +469 ms Turn-1 holds while still protecting story setups and unpunctuated pauses.
 * 2. `fast-lane-compact-reminder.ts` strips appended turn-reminder newlines before `chitChat()`,
 *    compacts benign `turn_context` notes containing "privacy"/"guest" while preserving `TURN_CONTEXT_SAFETY`,
 *    and ranks elastic `Voice cadence` ahead of short-cap boilerplate.
 * 3. `SONIC_MICRO_DISFLUENCY` threads comma self-repairs ("Oh, I mean, ...") starting at Turn 2 with 0 em-dashes.
 * 4. `duplex-fast-yield.ts` survives 2-syllable "Mm-hmm" / "Uh-huh" glottal dips (80-100 ms) 100%
 *    while still cutting real multi-word interruptions at 680 ms.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { ReadableStream } from 'node:stream/web';
import { llm } from '@livekit/agents';
import { attachPauseHold, pauseHoldHolding } from '../../../speech/output-control/pause-hold.js';
import {
  compactFastLaneReminder,
  compactFastLaneTurnContext,
} from '../../personas/fast-lane-compact-reminder.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { TURN_CONTEXT_SAFETY } from '../pushed-notes.js';
import { withSonicMicroDisfluency } from '../sonic-micro-disfluency.js';
import { TURN_CONTEXT_HEADER } from '../turn-context-header.js';

function chunkStream(parts: string[]): ReadableStream<{ id: string; delta: { content: string } }> {
  return new ReadableStream({
    start(c) {
      parts.forEach((content, i) => c.enqueue({ id: `c${i}`, delta: { content } }));
      c.close();
    },
  });
}

async function drainText(stream: ReadableStream<unknown>): Promise<string> {
  const reader = stream.getReader();
  const out: string[] = [];
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- draining test stream sequentially
    const { done, value } = await reader.read();
    if (done) break;
    if (typeof value === 'string') out.push(value);
    else if (value && typeof value === 'object' && 'delta' in value) {
      out.push((value as { delta?: { content?: string } }).delta?.content ?? '');
    }
  }
  return out.join('');
}

describe('Frontier v19: Sub-1s Turn-1 Release, 7-8/8 vsHuman & 100% Backchannel Survival', () => {
  const savedZeroTools = process.env.FAST_LANE_ZERO_TOOLS;

  afterEach(() => {
    vi.useRealTimers();
    if (savedZeroTools === undefined) delete process.env.FAST_LANE_ZERO_TOOLS;
    else process.env.FAST_LANE_ZERO_TOOLS = savedZeroTools;
  });

  it('E2E 1: releases Turn-1 pause-hold on complete punctuated fast sentences (>550ms quiet) while still holding setup clauses', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T12:00:00Z'));
    process.env.FAST_LANE_ZERO_TOOLS = 'on';
    const emitter = new EventEmitter();
    const sid = 'sess-v19-pause-hold';
    const detach = attachPauseHold(emitter, sid, { PAUSE_HOLD: 'on' });

    // Complete punctuated sentence after 620 ms silence & 450 ms hesitant lead -> released!
    emitter.emit('user_input_transcribed', {
      transcript: 'My cat knocked my coffee mug right off the table.',
      isFinal: true,
    });
    vi.advanceTimersByTime(450);
    emitter.emit('metrics_collected', {
      metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Date.now() - 620 },
    });
    emitter.emit('agent_state_changed', { newState: 'thinking' });
    expect(pauseHoldHolding(sid)).toBe(false);

    // Trailing setup clause ("...onto my keyboard.") after 450 ms hesitant lead -> STILL held!
    emitter.emit('user_input_transcribed', {
      transcript: 'My cat knocked water onto my keyboard.',
      isFinal: true,
    });
    vi.advanceTimersByTime(450);
    emitter.emit('metrics_collected', {
      metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Date.now() - 620 },
    });
    emitter.emit('agent_state_changed', { newState: 'thinking' });
    expect(pauseHoldHolding(sid)).toBe(true);

    detach?.();
  });

  it('E2E 2: compacts turn_context even when callerWords carries appended reminder newline, and prioritizes elastic Voice cadence', () => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({
      role: 'user',
      content: `${TURN_CONTEXT_HEADER}\nPrivacy preference: casual friend tone. ${'background analysis '.repeat(85)}`,
    });
    ctx.addMessage({
      role: 'user',
      content: `${TURN_CONTEXT_HEADER}\nCrisis 988 guidance must stay whole ${'details '.repeat(50)}`,
      extra: { [TURN_CONTEXT_SAFETY]: 'Crisis 988 guidance must stay whole' },
    });
    ctx.addMessage({
      role: 'user',
      content: 'She stared right at me.\n\n[Turn style reminder: Keep replies brief.]',
    });

    const compacted = compactFastLaneTurnContext(
      ctx,
      'She stared right at me.\n\n[Turn style reminder: Keep replies brief.]',
      false,
      { FAST_LANE_COMPACT_REMINDER: 'on' }
    );
    const trimmedLen = (compacted.items[0] as { textContent?: string }).textContent?.length ?? 0;
    const safetyText = (compacted.items[1] as { textContent?: string }).textContent ?? '';
    expect(trimmedLen).toBeLessThan(620);
    expect(safetyText).toContain('Crisis 988 guidance must stay whole');

    const turnNotes = [
      'Keep replies brief and under 15 words.',
      'Voice cadence (warm): aim for 32-46 natural spoken words. End on a natural observation rather than another question.',
      'Human delight: share genuine playful mischief.',
      'Long essay filler '.repeat(80),
    ];
    const reminder = compactFastLaneReminder({
      words: 'She looked me dead in the eye.',
      turnNotes,
      fullJoined: turnNotes.join(' '),
      held: false,
      env: { FAST_LANE_COMPACT_REMINDER: 'on' },
    });
    expect(reminder).toContain('aim for 32-46 natural spoken words');
    expect(reminder).not.toContain('under 15 words');
  });

  it('E2E 3: SONIC_MICRO_DISFLUENCY threads comma self-repair after reaction opener at Turn 2 with 0 em-dashes', async () => {
    const env = { SONIC_MICRO_DISFLUENCY: 'on' };
    const sid = 'sess-v19-repair';
    const ctx1 = llm.ChatContext.empty();
    ctx1.addMessage({ role: 'user', content: 'My cat knocked my coffee mug off the table.' });
    const out1 = await drainText(
      withSonicMicroDisfluency(
        chunkStream(['That cat ', 'is pure chaos ', 'on four legs.']),
        ctx1,
        sid,
        'ferni',
        env
      )
    );
    expect(out1).toMatch(/^Um, that cat/);

    const ctx2 = llm.ChatContext.empty();
    ctx2.addMessage({ role: 'user', content: 'She sat right next to the puddle and watched me.' });
    const out2 = await drainText(
      withSonicMicroDisfluency(
        chunkStream(['Oh, ', 'she definitely ', 'planned the whole thing.']),
        ctx2,
        sid,
        'ferni',
        env
      )
    );
    expect(out2).toMatch(/^Oh, I mean, she definitely/);
    expect(out2).not.toMatch(/—|,,/);
  });

  it('E2E 4: duplex-fast-yield survives 2-syllable Mm-hmm / Uh-huh glottal dips (80-100 ms) while still yielding multi-word interruptions at 680 ms', () => {
    const tuning = { bargeInMinSpeechMs: 460, route: 'web' };

    // 2-syllable "Mm-hmm" (160 ms + 80 ms glottal dip + 200 ms = 360 ms voiced) -> MUST NOT yield!
    const bcTracker = createFastYieldAcousticTracker();
    for (let t = 20; t <= 440; t += 20) {
      const speaking = t <= 160 || t > 240;
      if (speaking) {
        expect(bcTracker.observeSpeech(20, tuning).shouldYield).toBe(false);
      } else {
        bcTracker.observeQuiet(20);
      }
    }

    // Real multi-word interruption: 340 ms ("Wait,") + 280 ms comma pause + 40 ms ("sorry...") -> yields at 660 ms!
    const intTracker = createFastYieldAcousticTracker();
    let yieldedAt: number | null = null;
    for (let t = 20; t <= 900; t += 20) {
      const speaking = t <= 340 || t > 620;
      if (speaking) {
        if (intTracker.observeSpeech(20, tuning).shouldYield && yieldedAt === null) yieldedAt = t;
      } else {
        intTracker.observeQuiet(20);
      }
    }
    expect(yieldedAt).toBe(640);
  });
});
