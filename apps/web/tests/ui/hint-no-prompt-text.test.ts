/**
 * A whisper pill on app.ferni.ai read "I remember: [MEMORY CONTEXT - Use
 * naturally if relevant] • (possible) I might..." (12-22): the agent's memory
 * hint carries the prompt block it gives the model. Its other hints carry a
 * detector's regex source and snake_case keys. None of that may reach the
 * screen; the avatar still reacts to every hint.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const whisperInfo = vi.fn();
vi.mock('../../src/ui/whisper.ui.js', () => ({ whisperInfo }));

const { showBthHint, resetBthHintRateLimits } = await import(
  '../../src/eq/bridge/bth-hint-listener.js'
);
const { isReadableHint } = await import('../../src/eq/bridge/hint-text.js');

// What turn-handler.ts sends today (memory block cut at 100 chars, the delight
// detector's pattern source, the relationship key).
const MEMORY_BLOCK =
  '[MEMORY CONTEXT - Use naturally if relevant]\n• (possible) I might: "go to the park with Jules this weeke';
const DELIGHT_PATTERN = String.raw`\b(got|landed)\s+(the|a)\s+(job|promotion)\b`;

describe('BTH hints never show text that was written for the model', () => {
  beforeEach(() => {
    whisperInfo.mockClear();
    resetBthHintRateLimits();
  });

  it('shows no pill for a memory hint carrying the prompt block', () => {
    showBthHint('memory', MEMORY_BLOCK);
    expect(whisperInfo).not.toHaveBeenCalled();
  });

  it('shows no pill for inside-joke, delight or relationship payloads', () => {
    showBthHint('inside_joke', MEMORY_BLOCK);
    showBthHint('delight', DELIGHT_PATTERN);
    showBthHint('delight', 'user_achievement');
    showBthHint('relationship', 'user_reflection');
    expect(whisperInfo).not.toHaveBeenCalled();
  });

  it('shows a time hint only as its label', () => {
    showBthHint('anticipatory', 'late_night', { intensity: 0.9 });
    expect(whisperInfo).toHaveBeenCalledWith("I'm here for you tonight", expect.any(Number));
    resetBthHintRateLimits();
    whisperInfo.mockClear();
    showBthHint('anticipatory', 'tuesday_afternoon');
    expect(whisperInfo).not.toHaveBeenCalled();
  });

  it('still shows an observation written in words', () => {
    showBthHint('observation', 'You sleep better on days you walk.');
    expect(whisperInfo).toHaveBeenCalledWith(
      'I noticed: You sleep better on days you walk.',
      expect.any(Number)
    );
  });

  it('drops an observation that is prompt markup', () => {
    showBthHint('observation', '[PROACTIVE MEMORY OPPORTUNITY] You might want to bring up');
    expect(whisperInfo).not.toHaveBeenCalled();
  });

  it('tells prompt text, patterns and keys from words', () => {
    expect(isReadableHint(MEMORY_BLOCK)).toBe(false);
    expect(isReadableHint('• (likely) Seth said: "x"')).toBe(false);
    expect(isReadableHint(DELIGHT_PATTERN)).toBe(false);
    expect(isReadableHint('user_reflection')).toBe(false);
    expect(isReadableHint('   ')).toBe(false);
    expect(isReadableHint('Good morning')).toBe(true);
    expect(isReadableHint("You've walked three days in a row (nice).")).toBe(true);
  });
});
