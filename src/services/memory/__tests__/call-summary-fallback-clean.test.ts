/**
 * CALL_SUMMARY_FALLBACK_CLEAN: the no-LLM summary quotes what the caller talked about,
 * never questions, sign-offs, lines to Ferni or "uh". Every line is made up.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fallbackCallSummary } from '../call-summary-fallback.js';

const user = (content: string) => ({ role: 'user', content });

/** One line as the clean fallback would quote it, or null when it isn't quoted. */
function quotableLine(line: string): string | null {
  vi.stubEnv('CALL_SUMMARY_FALLBACK_CLEAN', 'on');
  return fallbackCallSummary([user(line)], 200).replace(/^Discussed: /, '') || null;
}
const call = [
  'Who',
  'How is it going',
  'I figured you would ring',
  'Fine, all right, Robin. I should um, see you tomorrow',
  'I should um, see you tomorrow',
  'My sister gets married on Saturday',
  'My sister gets married on Saturday',
  'Our uh garage needs a new door',
].map(user);

afterEach(() => vi.unstubAllEnvs());

describe('CALL_SUMMARY_FALLBACK_CLEAN', () => {
  it('quotes only what the call was about, once each, without hesitations', () => {
    vi.stubEnv('CALL_SUMMARY_FALLBACK_CLEAN', 'on');
    expect(fallbackCallSummary(call)).toBe(
      'Discussed: My sister gets married on Saturday; Our garage needs a new door'
    );
  });

  it('gives no summary when nothing quotable was said', () => {
    vi.stubEnv('CALL_SUMMARY_FALLBACK_CLEAN', 'on');
    expect(fallbackCallSummary(call.slice(0, 5))).toBe('');
  });

  it('quotes the last three non-filler lines when off, as before', () => {
    vi.stubEnv('CALL_SUMMARY_FALLBACK_CLEAN', 'off');
    expect(fallbackCallSummary(call.slice(0, 5))).toBe(
      'Discussed: I figured you would ring; Fine, all right, Robin. I should um, see you tomorrow; I should um, see you tomorrow'
    );
  });
});

describe('quotableLine', () => {
  it.each([
    'Who',
    'How is it going',
    'Did you catch that?',
    'Talk to you soon',
    'Transfer me to Maya',
    "Uh, that's interesting",
    'Such a long day, Ferni',
    'Okay, play some jazz',
    "I don't know",
    'Doing pretty good',
  ])('drops %j', (l) => {
    expect(quotableLine(l)).toBeNull();
  });

  it.each([
    ["Sure, my um cousin's recital is Friday", "Sure, my cousin's recital is Friday"],
    ['I have a lot of guitars', 'I have a lot of guitars'],
    ["It's dropping my words. I I I think so", "It's dropping my words. I think"],
  ])('quotes %j as %j', (l, quoted) => {
    expect(quotableLine(l)).toBe(quoted);
  });

  it('quotes a long line up to a sentence end, and not at all when cut mid-sentence', () => {
    vi.stubEnv('CALL_SUMMARY_FALLBACK_CLEAN', 'on');
    const cut = 'And on top of that I do have a stack of quarterly budget reports to read';
    expect(fallbackCallSummary([user(cut)], 50)).toBe('');
    const ends = "It's been a long month. My landlord keeps moving the repair date back";
    expect(fallbackCallSummary([user(ends)], 50)).toBe("Discussed: It's been a long month");
  });

  it.each([
    ['We are painting the', null],
    ["I need to check in with Priya. They're a they're a", 'I need to check in with Priya'],
    ["It's been a long month", "It's been a long month"],
    ['Um, it still looks like a toaster', 'It still looks like a toaster'],
    ['My cat is great. My cat is great', 'My cat is great'],
    ['This is lovely. This is lovely', null],
    ['No, can I um, talk to Robin', null],
    [
      "Pretty good. I'm on this train, so I have to go",
      "Pretty good. I'm on this train, so I have to go",
    ],
  ])('reads %j as %j', (line, quoted) => {
    expect(quotableLine(line)).toBe(quoted);
  });
});
